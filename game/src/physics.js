// physics.js — Arcade car physics for Sunset Ridge: throttle, brake, steering
// that bites harder the slower you go, grass that drags, and simple
// circle-vs-circle bumps between cars. No external assets, no randomness.

import { TRACK_HALF_WIDTH, nearestOnTrack, lateralOffset, pointAt } from './track.js';

export const CAR_RADIUS = 12;
const MAX_SPEED = 545; // px/s on tarmac (~250 km/h on the HUD scale)
const MAX_REVERSE = 150;
const ACCEL = 470;
const BRAKE = 900;
const OFFROAD_MAX = 205;
const GRIP = 3.4; // steering authority at low speed
const DRAG = 0.22; // per-second rolling drag on tarmac

export function createCar(opts) {
  return {
    name: opts.name,
    color: opts.color,
    accent: opts.accent,
    number: opts.number,
    isPlayer: !!opts.isPlayer,
    topSpeed: opts.topSpeed ?? 1,
    accelFactor: opts.accelFactor ?? 1,
    x: opts.x,
    y: opts.y,
    angle: opts.angle,
    speed: 0,
    steer: 0,
    throttle: 0,
    braking: false,
    offroad: false,
    sliding: false,
    dist: opts.dist ?? 0, // unwrapped distance along the track
    lap: 1,
    gates: 0, // bitmask of LAP_GATES passed this lap
    finished: false,
    finishTime: null,
    trackIndex: opts.trackIndex ?? 0,
    bestLap: null,
    lapStart: 0,
    lastLapTime: null,
    progress: 0, // lap-aware ranking key, updated by the race
  };
}

// Advance one car by dt seconds. `input` is {up, down, left, right} booleans.
export function stepCar(track, car, input, dt) {
  const near = nearestOnTrack(track, car.x, car.y, car.trackIndex);
  car.trackIndex = near.index;
  const lat = lateralOffset(track, car.x, car.y, near);
  car.offroad = Math.abs(lat) > TRACK_HALF_WIDTH - 4;

  const maxSpeed = (car.offroad ? OFFROAD_MAX : MAX_SPEED) * car.topSpeed;
  if (input.up) {
    car.speed += ACCEL * car.accelFactor * dt;
  } else if (input.down) {
    if (car.speed > 30) car.speed -= BRAKE * dt;
    else car.speed -= ACCEL * 0.55 * dt; // reverse
  } else {
    car.speed -= car.speed * 0.35 * dt; // coast
  }
  // Drag, heavier on the grass.
  car.speed -= car.speed * (car.offroad ? 0.9 : DRAG) * dt;
  if (car.speed > maxSpeed) car.speed = maxSpeed;
  if (car.speed < -MAX_REVERSE) car.speed = -MAX_REVERSE;

  // Steering: full lock at crawling speed, gentler at full chat.
  const speedFactor = Math.min(1, Math.abs(car.speed) / 130);
  const steerAuthority = (GRIP - 1.1 * Math.min(1, Math.abs(car.speed) / MAX_SPEED)) * speedFactor;
  let steer = 0;
  if (input.left) steer -= 1;
  if (input.right) steer += 1;
  car.steer = steer;
  const dir = car.speed >= 0 ? 1 : -1;
  car.angle += steer * steerAuthority * dir * dt;
  car.sliding = steer !== 0 && Math.abs(car.speed) > 340;

  car.x += Math.cos(car.angle) * car.speed * dt;
  car.y += Math.sin(car.angle) * car.speed * dt;

  // Keep the car inside the world.
  car.x = Math.max(20, Math.min(2580, car.x));
  car.y = Math.max(20, Math.min(1780, car.y));

  // Unwrap the distance along the track from the nearest sample index.
  const idx = near.index;
  const prev = car._prevIndex ?? idx;
  let delta = idx - prev;
  const n = track.count;
  if (delta > n / 2) delta -= n;
  if (delta < -n / 2) delta += n;
  car._prevIndex = idx;
  // Only trust small steps; a teleport (respawn) resets the chain instead.
  if (Math.abs(delta) < 40) car.dist += delta * track.step;
  return near;
}

// Push two overlapping cars apart and bleed a little speed off both.
export function resolveCarCollisions(cars) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = CAR_RADIUS * 2 - 2;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        a.speed *= 0.985;
        b.speed *= 0.985;
      }
    }
  }
}

// Put a car back on the centerline at its last good sample, facing forward.
export function respawnCar(track, car) {
  const p = pointAt(track, car.dist);
  car.x = p.x;
  car.y = p.y;
  car.angle = p.angle;
  car.speed = 0;
  car.trackIndex = p.index;
  car._prevIndex = p.index;
}
