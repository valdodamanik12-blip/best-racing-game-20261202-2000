// render.js — Everything Sunset Ridge shows: a pre-rendered world layer
// (grass, trees, grandstands, asphalt, kerbs, the chequered start line), the
// cars and skid marks drawn live on top, and the HUD (lap, position, speed,
// times, minimap, standings). All art is drawn in code; no image files.

import { TRACK_HALF_WIDTH, WORLD_WIDTH, WORLD_HEIGHT, pointAt } from './track.js';

// Deterministic decoration: a tiny seeded RNG so the world looks the same
// every load without shipping any assets.
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GRASS_A = '#3d6b34';
const GRASS_B = '#35602e';
const ASPHALT = '#3a3f47';
const ASPHALT_EDGE = '#e8e8e8';

export function makeWorldLayer(track) {
  const cv = document.createElement('canvas');
  cv.width = WORLD_WIDTH;
  cv.height = WORLD_HEIGHT;
  const g = cv.getContext('2d');
  const rng = mulberry32(20261202);

  // Sunset-tinted grass with soft patches.
  g.fillStyle = GRASS_A;
  g.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = rng() > 0.5 ? GRASS_B : '#43763a';
    g.globalAlpha = 0.25 + rng() * 0.3;
    const r = 30 + rng() * 90;
    g.beginPath();
    g.arc(rng() * WORLD_WIDTH, rng() * WORLD_HEIGHT, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  // Trees: dark canopies with a lighter rim, kept off the asphalt.
  const trees = [];
  for (let i = 0; i < 150; i++) {
    const x = 40 + rng() * (WORLD_WIDTH - 80);
    const y = 40 + rng() * (WORLD_HEIGHT - 80);
    trees.push([x, y, 14 + rng() * 16]);
  }

  // Grandstands along the start straight (south side) and the top straight.
  const stands = [
    { x: 700, y: 1560, w: 420, h: 46 },
    { x: 1250, y: 1560, w: 420, h: 46 },
    { x: 1500, y: 190, w: 380, h: 40 },
  ];

  // The road: wide asphalt stroke along the centerline, then a thinner
  // lighter stroke for the racing surface, then edge lines.
  const trace = (width, style) => {
    g.beginPath();
    g.strokeStyle = style;
    g.lineWidth = width;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    const s = track.samples;
    g.moveTo(s[0].x, s[0].y);
    for (let i = 1; i < s.length; i++) g.lineTo(s[i].x, s[i].y);
    g.closePath();
    g.stroke();
  };
  trace(TRACK_HALF_WIDTH * 2 + 14, '#c9c9c9'); // gravel shoulder
  trace(TRACK_HALF_WIDTH * 2 + 6, ASPHALT_EDGE); // white edge band
  trace(TRACK_HALF_WIDTH * 2, ASPHALT);
  // Centre dashes.
  g.beginPath();
  g.strokeStyle = 'rgba(232, 232, 232, 0.55)';
  g.lineWidth = 3;
  g.setLineDash([26, 34]);
  const s = track.samples;
  g.moveTo(s[0].x, s[0].y);
  for (let i = 1; i < s.length; i++) g.lineTo(s[i].x, s[i].y);
  g.closePath();
  g.stroke();
  g.setLineDash([]);

  // Red/white kerbs where the road bends hardest.
  for (let i = 0; i < track.count; i += 2) {
    const p = track.samples[i];
    if (p.curve < 0.0045) continue;
    const nx = -Math.sin(p.angle);
    const ny = Math.cos(p.angle);
    for (const side of [-1, 1]) {
      const cx = p.x + nx * side * (TRACK_HALF_WIDTH + 2);
      const cy = p.y + ny * side * (TRACK_HALF_WIDTH + 2);
      g.fillStyle = (Math.floor(i / 2) % 2 === 0) ? '#d33' : '#f2f2f2';
      g.beginPath();
      g.arc(cx, cy, 5, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Chequered start/finish line across the road at distance 0.
  const start = pointAt(track, 0);
  const nx = -Math.sin(start.angle);
  const ny = Math.cos(start.angle);
  const cell = 9;
  for (let row = -2; row < 2; row++) {
    for (let col = 0; col < 10; col++) {
      const off = -TRACK_HALF_WIDTH + col * (TRACK_HALF_WIDTH * 2 / 10);
      const x = start.x + nx * off + Math.cos(start.angle) * row * cell;
      const y = start.y + ny * off + Math.sin(start.angle) * row * cell;
      g.fillStyle = (row + col) % 2 === 0 ? '#111' : '#fff';
      g.fillRect(x - cell / 2, y - cell / 2, cell, cell);
    }
  }

  // Trees over the grass (never on the road: skip any within the asphalt).
  for (const [x, y, r] of trees) {
    let onRoad = false;
    for (let i = 0; i < track.count; i += 6) {
      const p = track.samples[i];
      if (Math.hypot(p.x - x, p.y - y) < TRACK_HALF_WIDTH + 26) { onRoad = true; break; }
    }
    if (onRoad) continue;
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath(); g.arc(x + 4, y + 5, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#245c26';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2f7a30';
    g.beginPath(); g.arc(x - r * 0.25, y - r * 0.25, r * 0.6, 0, Math.PI * 2); g.fill();
  }

  // Grandstands: stepped rows in sunset orange and cream.
  for (const st of stands) {
    g.fillStyle = '#20242c';
    g.fillRect(st.x - 6, st.y - 6, st.w + 12, st.h + 12);
    for (let row = 0; row < 4; row++) {
      g.fillStyle = row % 2 === 0 ? '#e8722a' : '#f5e6c8';
      g.fillRect(st.x, st.y + row * (st.h / 4), st.w, st.h / 4 - 2);
    }
  }
  return cv;
}

// ---- live layer ----

function drawCar(g, car) {
  g.save();
  g.translate(car.x, car.y);
  g.rotate(car.angle);
  // Shadow.
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath();
  g.ellipse(2, 3, 15, 9, 0, 0, Math.PI * 2);
  g.fill();
  // Body: a rounded wedge with a nose, in the driver's colour.
  g.fillStyle = car.color;
  g.beginPath();
  g.moveTo(16, 0);
  g.lineTo(10, -8);
  g.lineTo(-12, -9);
  g.quadraticCurveTo(-16, 0, -12, 9);
  g.lineTo(10, 8);
  g.closePath();
  g.fill();
  // Cockpit + windshield.
  g.fillStyle = '#1b2430';
  g.beginPath();
  g.ellipse(-1, 0, 7, 6, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = car.accent;
  g.fillRect(4, -6, 3, 12); // nose stripe
  // Number roundel on the roof.
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(-2, 0, 4.5, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#111';
  g.font = 'bold 7px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(car.number), -2, 0.5);
  g.restore();
}

function formatTime(ms) {
  if (ms === null || ms === undefined) return '--:--.---';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rem = Math.floor(ms % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(rem).padStart(3, '0')}`;
}

export function drawScene(g, view, world, state) {
  const { camX, camY, zoom, width, height } = view;
  g.clearRect(0, 0, width, height);
  // Sky-tinted backdrop beyond the world edge.
  g.fillStyle = '#2c4a2e';
  g.fillRect(0, 0, width, height);
  g.save();
  g.translate(width / 2, height / 2);
  g.scale(zoom, zoom);
  g.translate(-camX, -camY);
  g.drawImage(world, 0, 0);
  // Skid marks.
  for (const m of state.skids) {
    g.strokeStyle = `rgba(15,15,15,${m.alpha})`;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(m.x1, m.y1);
    g.lineTo(m.x2, m.y2);
    g.stroke();
  }
  // Dust puffs.
  for (const p of state.particles) {
    g.fillStyle = `rgba(210, 190, 150, ${p.alpha})`;
    g.beginPath();
    g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    g.fill();
  }
  // Cars, slowest first so the leaders draw on top.
  const ordered = [...state.cars].sort((a, b) => a.progress - b.progress);
  for (const car of ordered) drawCar(g, car);
  g.restore();
}

function panel(g, x, y, w, h) {
  g.fillStyle = 'rgba(10, 14, 20, 0.72)';
  g.beginPath();
  g.roundRect(x, y, w, h, 10);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.18)';
  g.lineWidth = 1;
  g.stroke();
}

export function drawHud(g, state, view) {
  const { width, height } = view;
  const player = state.cars.find((c) => c.isPlayer);
  const race = state.race;
  g.textBaseline = 'alphabetic';

  // Top-left: lap, position, race time.
  panel(g, 14, 14, 250, 92);
  g.fillStyle = '#ffd166';
  g.font = 'bold 26px sans-serif';
  g.textAlign = 'left';
  g.fillText(`LAP ${Math.min(player.lap, 3)}/3`, 28, 46);
  g.fillStyle = '#fff';
  g.font = 'bold 26px sans-serif';
  g.fillText(`P${race.position} / ${state.cars.length}`, 150, 46);
  g.fillStyle = '#cfe3ff';
  g.font = '16px sans-serif';
  g.fillText(`TIME ${formatTime(race.timeMs)}`, 28, 74);
  g.fillText(`BEST ${formatTime(player.bestLap)}`, 28, 94);

  // Top-right: position tower.
  const tower = [...state.cars].sort((a, b) => b.progress - a.progress);
  panel(g, width - 190, 14, 176, 30 + tower.length * 22);
  g.font = 'bold 14px sans-serif';
  tower.forEach((car, i) => {
    const y = 40 + i * 22;
    g.fillStyle = car.color;
    g.fillRect(width - 178, y - 11, 12, 12);
    g.fillStyle = car.isPlayer ? '#ffd166' : '#fff';
    g.textAlign = 'left';
    g.fillText(`${i + 1}  ${car.name}`, width - 160, y);
    g.textAlign = 'right';
    g.fillText(car.isPlayer ? 'YOU' : '', width - 28, y);
  });

  // Bottom-right: speedometer.
  const kmh = Math.round(Math.abs(player.speed) * 0.46);
  panel(g, width - 196, height - 96, 182, 82);
  g.textAlign = 'right';
  g.fillStyle = '#fff';
  g.font = 'bold 44px sans-serif';
  g.fillText(String(kmh), width - 66, height - 36);
  g.font = '16px sans-serif';
  g.fillStyle = '#cfe3ff';
  g.fillText('km/h', width - 28, height - 36);
  g.textAlign = 'left';
  g.font = '13px sans-serif';
  g.fillStyle = player.offroad ? '#ff9a5c' : '#9fe870';
  g.fillText(player.offroad ? 'OFF TRACK — SLOW' : (player.sliding ? 'DRIFT!' : 'ON THE ROAD'), width - 182, height - 66);
  if (state.autopilot) {
    g.fillStyle = '#ffd166';
    g.font = 'bold 13px sans-serif';
    g.fillText('AUTO — press a key', width - 182, height - 20);
  }

  // Bottom-left: minimap with the whole circuit and every car on it.
  const mw = 220;
  const mh = 150;
  const mx = 14;
  const my = height - mh - 14;
  panel(g, mx, my, mw, mh);
  const sx = mw / WORLD_WIDTH;
  const sy = mh / WORLD_HEIGHT;
  g.save();
  g.beginPath();
  g.rect(mx, my, mw, mh);
  g.clip();
  g.translate(mx, my);
  g.strokeStyle = '#8a93a3';
  g.lineWidth = 5;
  g.lineJoin = 'round';
  g.beginPath();
  const s = state.track.samples;
  g.moveTo(s[0].x * sx, s[0].y * sy);
  for (let i = 1; i < s.length; i++) g.lineTo(s[i].x * sx, s[i].y * sy);
  g.closePath();
  g.stroke();
  g.strokeStyle = '#e8e8e8';
  g.lineWidth = 1;
  g.stroke();
  for (const car of state.cars) {
    g.fillStyle = car.isPlayer ? '#ffd166' : car.color;
    g.beginPath();
    g.arc(car.x * sx, car.y * sy, car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
    g.fill();
    if (car.isPlayer) {
      g.strokeStyle = '#fff';
      g.lineWidth = 1.5;
      g.stroke();
    }
  }
  g.restore();
  g.fillStyle = '#cfe3ff';
  g.font = '12px sans-serif';
  g.textAlign = 'left';
  g.fillText('SUNSET RIDGE', mx + 8, my + 16);
}

export function drawCountdown(g, state, view) {
  const { width, height } = view;
  const lights = state.countdownLights; // 0..3 lit, 4 = GO
  const cx = width / 2;
  const cy = height / 2 - 40;
  panel(g, cx - 190, cy - 70, 380, 140);
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  g.font = 'bold 22px sans-serif';
  g.fillText(lights >= 4 ? 'GO!' : 'GET READY', cx, cy - 34);
  for (let i = 0; i < 3; i++) {
    const on = i < lights;
    g.fillStyle = on ? '#ff3b30' : '#333';
    g.beginPath();
    g.arc(cx - 70 + i * 70, cy + 12, 26, 0, Math.PI * 2);
    g.fill();
    if (on) {
      g.strokeStyle = '#ff8a80';
      g.lineWidth = 3;
      g.stroke();
    }
  }
  g.fillStyle = '#cfe3ff';
  g.font = '15px sans-serif';
  g.fillText('Arrow keys / WASD to drive  ·  R restart  ·  P pause  ·  M mute', cx, cy + 56);
}

export function drawTitle(g, state, view) {
  const { width, height } = view;
  g.fillStyle = 'rgba(8, 10, 16, 0.82)';
  g.fillRect(0, 0, width, height);
  // Big track map behind the title.
  const s = state.track.samples;
  const cx = width / 2;
  const cy = height / 2 + 30;
  const scale = Math.min((width - 420) / WORLD_WIDTH, (height - 330) / WORLD_HEIGHT);
  g.save();
  g.translate(cx, cy);
  g.scale(scale, scale);
  g.translate(-WORLD_WIDTH / 2, -WORLD_HEIGHT / 2);
  g.strokeStyle = '#5a6270';
  g.lineWidth = 90;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(s[0].x, s[0].y);
  for (let i = 1; i < s.length; i++) g.lineTo(s[i].x, s[i].y);
  g.closePath();
  g.stroke();
  g.strokeStyle = '#ff8c42';
  g.lineWidth = 14;
  g.stroke();
  g.restore();

  g.textAlign = 'center';
  g.fillStyle = '#ff8c42';
  g.font = 'bold 64px sans-serif';
  g.fillText('SUNSET RIDGE', width / 2, 120);
  g.fillStyle = '#ffd166';
  g.font = 'bold 34px sans-serif';
  g.fillText('GRAND PRIX', width / 2, 162);
  g.fillStyle = '#fff';
  g.font = '19px sans-serif';
  g.fillText('Six cars. Three laps. One sunset. Beat the field around the ridge.', width / 2, 200);
  g.fillStyle = '#ffd166';
  g.font = 'bold 22px sans-serif';
  g.fillText('Press ENTER or click to race', width / 2, height - 96);
  g.fillStyle = '#cfe3ff';
  g.font = '16px sans-serif';
  g.fillText('Drive: Arrow keys or WASD  ·  Brake: Down / S  ·  R: restart  ·  P: pause  ·  M: mute', width / 2, height - 64);
  g.fillText('Finish all 3 laps — the chequered line decides. No fuel, no pit stops, just pace.', width / 2, height - 38);
}

export function drawResults(g, state, view) {
  const { width, height } = view;
  g.fillStyle = 'rgba(8, 10, 16, 0.78)';
  g.fillRect(0, 0, width, height);
  const standings = [...state.cars].sort((a, b) => {
    if (a.finishTime === null && b.finishTime === null) return b.progress - a.progress;
    if (a.finishTime === null) return 1;
    if (b.finishTime === null) return -1;
    return a.finishTime - b.finishTime;
  });
  const pw = 520;
  const ph = 130 + standings.length * 34;
  const px = (width - pw) / 2;
  const py = (height - ph) / 2;
  panel(g, px, py, pw, ph);
  g.textAlign = 'center';
  g.fillStyle = '#ffd166';
  g.font = 'bold 30px sans-serif';
  g.fillText('RACE COMPLETE', width / 2, py + 44);
  g.fillStyle = '#fff';
  g.font = '17px sans-serif';
  const player = state.cars.find((c) => c.isPlayer);
  const place = standings.indexOf(player) + 1;
  g.fillText(`You finished P${place} — ${formatTime(player.finishTime)}  ·  Best lap ${formatTime(player.bestLap)}`, width / 2, py + 74);
  g.textAlign = 'left';
  standings.forEach((car, i) => {
    const y = py + 108 + i * 34;
    g.fillStyle = car.color;
    g.fillRect(px + 28, y - 13, 14, 14);
    g.fillStyle = car.isPlayer ? '#ffd166' : '#fff';
    g.font = 'bold 17px sans-serif';
    g.fillText(`${i + 1}. ${car.name}`, px + 54, y);
    g.textAlign = 'right';
    g.font = '16px sans-serif';
    g.fillText(car.finishTime === null ? 'DNF' : formatTime(car.finishTime), px + pw - 28, y);
    g.textAlign = 'left';
  });
  g.textAlign = 'center';
  g.fillStyle = '#cfe3ff';
  g.font = '16px sans-serif';
  g.fillText('Press R or click to race again', width / 2, py + ph - 18);
}

export function drawPaused(g, view) {
  const { width, height } = view;
  g.fillStyle = 'rgba(8, 10, 16, 0.6)';
  g.fillRect(0, 0, width, height);
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  g.font = 'bold 40px sans-serif';
  g.fillText('PAUSED', width / 2, height / 2);
  g.font = '17px sans-serif';
  g.fillStyle = '#cfe3ff';
  g.fillText('Press P to resume', width / 2, height / 2 + 34);
}
