// drivers.js — The AI field for Sunset Ridge: each driver chases a point
// ahead on the racing line with their own lateral offset, brakes for the
// corners the track's curvature warns about, and runs a touch quicker when
// they fall behind the player. The same brain drives the player's car in
// autopilot (demo) mode.

import { pointAt } from './track.js';

// Five rivals, each with a personality the race can show: a top speed, a
// cornering nerve (how late they brake), and a favourite line across the road.
export const RIVALS = [
  { name: 'Mira', color: '#e5484d', accent: '#ffd166', number: 7, topSpeed: 1.0, accelFactor: 1.0, nerve: 1.0, offset: -20 },
  { name: 'Kaito', color: '#f76b15', accent: '#1c1c1c', number: 23, topSpeed: 0.99, accelFactor: 1.01, nerve: 0.97, offset: 14 },
  { name: 'Sana', color: '#8e6fd8', accent: '#ffffff', number: 44, topSpeed: 0.985, accelFactor: 0.99, nerve: 1.03, offset: 22 },
  { name: 'Dario', color: '#3e9b4f', accent: '#ffe45e', number: 12, topSpeed: 0.975, accelFactor: 1.0, nerve: 0.94, offset: -8 },
  { name: 'Petra', color: '#e8a2c0', accent: '#2b2b2b', number: 31, topSpeed: 0.965, accelFactor: 0.98, nerve: 0.9, offset: 6 },
];

export const PLAYER_DEF = {
  name: 'You', color: '#12a5a5', accent: '#ffffff', number: 5,
  topSpeed: 1.0, accelFactor: 1.0, nerve: 1.0, offset: 0,
};

// How far ahead of the car the driver aims, in px, growing with speed —
// short enough that the car follows the road's bends instead of cutting
// them, and shorter still where the road twists (S-curves), so the car
// tracks the centerline through each bend instead of straight-lining it.
function lookahead(track, car) {
  let worst = 0;
  for (let d = car.dist + 40; d < car.dist + 340; d += 25) {
    const p = pointAt(track, d);
    if (p.curve > worst) worst = p.curve;
  }
  if (worst > 0.0045) return 70 + Math.abs(car.speed) * 0.15;
  return 90 + Math.abs(car.speed) * 0.3;
}

// The fastest the car should be going `ahead` px up the road, from the worst
// curvature in that window. Tighter corner, lower target. The window reaches
// far enough ahead that the car is already braking before the corner.
function cornerSpeed(track, car, ahead) {
  const from = car.dist + 40;
  let worst = 0;
  for (let d = from; d < from + ahead; d += 25) {
    const p = pointAt(track, d);
    if (p.curve > worst) worst = p.curve;
  }
  // curve is |heading change| per px; a hairpin reads ~0.012, a sweeper ~0.002.
  const target = 545 * (1 - Math.min(1, worst * 62));
  return Math.max(165, target);
}

function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

// One AI decision tick: returns {up, down, left, right} for this car.
export function aiControl(track, car, driver, dt, time, playerDist) {
  const look = lookahead(track, car);
  const target = pointAt(track, car.dist + look);
  // Aim at the racing line, offset to this driver's side of the road.
  const nx = -Math.sin(target.angle);
  const ny = Math.cos(target.angle);
  const aimX = target.x + nx * driver.offset;
  const aimY = target.y + ny * driver.offset;
  const wantAngle = Math.atan2(aimY - car.y, aimX - car.x);
  const diff = angleDiff(car.angle, wantAngle);
  // A small sinusoidal wobble so no two drivers ever trace the same line.
  const wobble = Math.sin(time * 0.7 + driver.number * 1.7) * 0.05;

  // Rubber-band: a rival adrift behind the player finds a little extra pace,
  // one disappearing up the road eases off, so the field stays close.
  let pace = 1;
  if (playerDist !== undefined && !car.isPlayer) {
    const gap = playerDist - car.dist;
    if (gap > 500) pace = 1.05;
    else if (gap < -500) pace = 0.95;
  }
  const wantSpeed = Math.min(cornerSpeed(track, car, 650) * driver.nerve, 545 * car.topSpeed) * pace;

  const input = { up: false, down: false, left: false, right: false };
  if (car.speed < wantSpeed) input.up = true;
  else if (car.speed > wantSpeed + 5) input.down = true;
  const steer = diff + wobble;
  if (steer > 0.06) input.right = true;
  else if (steer < -0.06) input.left = true;
  return input;
}
