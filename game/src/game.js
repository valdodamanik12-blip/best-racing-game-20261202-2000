// game.js — Sunset Ridge Grand Prix: the race itself. A state machine
// (title → countdown → racing → finished), keyboard + mouse input, lap and
// position tracking, the camera, skid marks and dust, and the autopilot that
// takes the wheel when the player goes quiet (demo mode, and how the
// screenshots were taken). ?quick=1 skips the title screen.

import { buildTrack, pointAt, LAP_GATES, LAPS_TO_WIN, WORLD_WIDTH, WORLD_HEIGHT } from './track.js';
import { createCar, stepCar, resolveCarCollisions, respawnCar } from './physics.js';
import { RIVALS, PLAYER_DEF, aiControl } from './drivers.js';
import { makeWorldLayer, drawScene, drawHud, drawCountdown, drawTitle, drawResults, drawPaused } from './render.js';
import { createAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const QUICK = params.get('quick') === '1';

const track = buildTrack();
const world = makeWorldLayer(track);
const audio = createAudio();

const state = {
  mode: 'title', // title | countdown | racing | finished
  paused: false,
  track,
  cars: [],
  skids: [],
  particles: [],
  race: { timeMs: 0, position: 6 },
  countdownLights: 0,
  countdownT: 0,
  autopilot: false,
  idleTime: 0,
  time: 0,
};

function gridSlots() {
  // Six grid slots, two abreast, behind the start line. The player starts
  // last, so the race is a fight forward from the first corner.
  const slots = [];
  for (let row = 0; row < 3; row++) {
    for (const side of [-1, 1]) {
      slots.push({ dist: -46 - row * 52, offset: side * 20 });
    }
  }
  return slots;
}

function setupRace() {
  const slots = gridSlots();
  // The rivals take the front rows; the player starts last, so the race is
  // a fight forward from the first corner.
  const defs = [...RIVALS, PLAYER_DEF];
  state.cars = defs.map((def, i) => {
    const slot = slots[i];
    const p = pointAt(track, slot.dist);
    const nx = -Math.sin(p.angle);
    const ny = Math.cos(p.angle);
    const car = createCar({
      ...def,
      isPlayer: def === PLAYER_DEF,
      x: p.x + nx * slot.offset,
      y: p.y + ny * slot.offset,
      angle: p.angle,
      dist: slot.dist,
      trackIndex: p.index,
    });
    car._prevIndex = p.index;
    car.lapStart = 0;
    car.progress = slot.dist; // behind the line on lap 1: ranking by grid slot
    return car;
  });
  state.skids = [];
  state.particles = [];
  state.race = { timeMs: 0, position: 6 };
  state.countdownLights = 0;
  state.countdownT = 0;
  state.autopilot = QUICK;
  state.idleTime = 0;
  state.mode = QUICK ? 'countdown' : 'title';
}

function startCountdown() {
  state.mode = 'countdown';
  state.countdownT = 0;
  state.countdownLights = 0;
  audio.ensure();
  audio.resume();
}

const keys = {};
let mouseDown = false;

function anyKey() {
  state.idleTime = 0;
  if (state.autopilot) state.autopilot = false;
  audio.ensure();
  audio.resume();
}

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  if (e.repeat) return;
  anyKey();
  keys[e.key.toLowerCase()] = true;
  if (e.key === 'Enter' && state.mode === 'title') startCountdown();
  if ((e.key === 'r' || e.key === 'R') && (state.mode === 'racing' || state.mode === 'finished' || state.mode === 'countdown')) {
    setupRace();
    startCountdown();
  }
  if (e.key === 'p' || e.key === 'P') state.paused = !state.paused;
  if (e.key === 'm' || e.key === 'M') audio.toggleMute();
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('mousedown', () => {
  mouseDown = true;
  anyKey();
  if (state.mode === 'title') startCountdown();
  else if (state.mode === 'finished') { setupRace(); startCountdown(); }
});
window.addEventListener('mouseup', () => { mouseDown = false; });
window.addEventListener('blur', () => { for (const k of Object.keys(keys)) keys[k] = false; });

function playerInput() {
  return {
    up: !!(keys['arrowup'] || keys['w']),
    down: !!(keys['arrowdown'] || keys['s']),
    left: !!(keys['arrowleft'] || keys['a']),
    right: !!(keys['arrowright'] || keys['d']),
  };
}

function updateRace(dt) {
  const player = state.cars.find((c) => c.isPlayer);
  state.idleTime += dt;
  if (!state.autopilot && state.idleTime > 4 && state.mode === 'racing') state.autopilot = true;

  for (const car of state.cars) {
    if (car.finished) continue;
    let input;
    if (car.isPlayer && !state.autopilot) input = playerInput();
    else input = aiControl(track, car, car.isPlayer ? PLAYER_DEF : RIVALS.find((r) => r.name === car.name), dt, state.time, player.dist);
    const before = { x: car.x, y: car.y };
    stepCar(track, car, input, dt);
    // Lap tracking: the car starts behind the line (dist < 0, lapIndex -1).
    // A lap completes only when the car crosses the line forward having
    // passed each LAP_GATES fraction of the lap in order — cutting across
    // the infield banks no lap. Gates are measured from the line, so they
    // are only marked once the car is past the line in its current lap.
    const lapIndex = Math.floor(car.dist / track.length);
    const frac = (((car.dist % track.length) + track.length) % track.length) / track.length;
    if (car._lapIndex === undefined) car._lapIndex = lapIndex;
    if (lapIndex !== car._lapIndex) {
      if (lapIndex > car._lapIndex && car._lapIndex >= 0 && car.gates === 0b111) {
        const now = state.race.timeMs;
        car.lastLapTime = now - car.lapStart;
        if (car.bestLap === null || car.lastLapTime < car.bestLap) car.bestLap = car.lastLapTime;
        car.lapStart = now;
        car.lap = car.lap + 1;
        if (car.lap > LAPS_TO_WIN) {
          car.finished = true;
          car.finishTime = now;
        }
      }
      car._lapIndex = lapIndex;
      car.gates = 0;
    } else if (lapIndex >= 0) {
      LAP_GATES.forEach((gate, gi) => {
        if (frac >= gate) car.gates |= (1 << gi);
      });
    }
    // Ranking progress: distance from the line while still behind it on lap
    // 1, then (laps completed * length + distance into the current lap).
    car.progress = (car.lap - 1) * track.length + (car.dist < 0 && car.lap === 1 ? car.dist : frac * track.length);
    // Skid marks where the tyres let go; dust where the grass grabs.
    if (car.sliding && Math.abs(car.speed) > 300) {
      const bx = car.x - Math.cos(car.angle) * 12;
      const by = car.y - Math.sin(car.angle) * 12;
      state.skids.push({ x1: before.x, y1: before.y, x2: bx, y2: by, alpha: 0.5 });
      if (state.skids.length > 500) state.skids.splice(0, state.skids.length - 500);
    }
    if (car.offroad && Math.abs(car.speed) > 120 && Math.random() < 0.5) {
      state.particles.push({ x: car.x, y: car.y, r: 3 + Math.random() * 5, alpha: 0.6, life: 0.6 });
    }
  }
  resolveCarCollisions(state.cars);

  // Fade old marks and dust.
  for (const m of state.skids) m.alpha -= dt * 0.03;
  state.skids = state.skids.filter((m) => m.alpha > 0.05);
  for (const p of state.particles) { p.life -= dt; p.alpha = Math.max(0, p.life); p.r += dt * 14; }
  state.particles = state.particles.filter((p) => p.life > 0);

  // Positions: a finished car ranks by its finish time, the rest by progress.
  const ranked = [...state.cars].sort((a, b) => {
    if (a.finished && b.finished) {
      if (a.finishTime === null && b.finishTime === null) return b.progress - a.progress;
      if (a.finishTime === null) return 1;
      if (b.finishTime === null) return -1;
      return a.finishTime - b.finishTime;
    }
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  state.race.position = ranked.indexOf(player) + 1;
  state.race.timeMs += dt * 1000;

  // The race ends when the player is home: the rest of the field is scored
  // as DNF (no invented finish times), and the results screen goes up.
  if (player.finished) {
    for (const car of state.cars) {
      if (!car.finished) { car.finished = true; car.finishTime = null; }
    }
    state.mode = 'finished';
    audio.update(0, false, false);
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  state.time += dt;

  if (!state.paused) {
    if (state.mode === 'countdown') {
      state.countdownT += dt;
      const lit = Math.min(3, Math.floor(state.countdownT / 0.7));
      if (lit !== state.countdownLights) {
        state.countdownLights = lit;
        audio.countdownLights(lit);
      }
      if (state.countdownT >= 2.1) {
        state.countdownLights = 4;
        audio.countdownLights(3);
        state.mode = 'racing';
        state.race.timeMs = 0;
        for (const car of state.cars) car.lapStart = 0;
      }
    } else if (state.mode === 'racing') {
      updateRace(dt);
    }
  }

  const player = state.cars.find((c) => c.isPlayer) || { x: 420, y: 1420, speed: 0 };
  // Camera follows the player, clamped so it never shows past the world edge.
  const camX = Math.max(640, Math.min(WORLD_WIDTH - 640, player.x));
  const camY = Math.max(360, Math.min(WORLD_HEIGHT - 360, player.y));
  const view = { camX, camY, zoom: 1, width: canvas.width, height: canvas.height };
  drawScene(ctx, view, world, state);
  if (state.mode === 'title') drawTitle(ctx, state, view);
  else if (state.mode === 'countdown') { drawHud(ctx, state, view); drawCountdown(ctx, state, view); }
  else if (state.mode === 'racing') drawHud(ctx, state, view);
  else if (state.mode === 'finished') { drawHud(ctx, state, view); drawResults(ctx, state, view); }
  if (state.paused && state.mode !== 'title') drawPaused(ctx, view);

  const p = state.cars.find((c) => c.isPlayer);
  if (p) audio.update(p.speed, p.sliding, state.mode === 'racing' && !state.paused);
  requestAnimationFrame(frame);
}

// Probe for the screenshot driver and for debugging: live race state.
window.__game = {
  get state() { return state; },
  get mode() { return state.mode; },
  get lap() { const p = state.cars.find((c) => c.isPlayer); return p ? p.lap : 0; },
  get position() { return state.race.position; },
  get speedKmh() { const p = state.cars.find((c) => c.isPlayer); return p ? Math.round(Math.abs(p.speed) * 0.46) : 0; },
  get timeMs() { return state.race.timeMs; },
  get finished() { return state.mode === 'finished'; },
};

setupRace();
requestAnimationFrame(frame);
