// track.js — Sunset Ridge circuit: a closed loop sampled from a Catmull-Rom
// spline through hand-placed control points. Owns the centerline, curvature,
// checkpoints (lap gates) and nearest-point queries the physics and AI use.

export const TRACK_HALF_WIDTH = 46;
export const WORLD_WIDTH = 2600;
export const WORLD_HEIGHT = 1800;

// Control points of the Sunset Ridge loop (world pixels). The shape is the
// game's own: a long start straight, a fast right sweeper, a tight hairpin
// at the far left, and an S-curve back onto the straight.
export const CONTROL_POINTS = [
  [420, 1420], [1050, 1440], [1680, 1380], [2080, 1220], [2320, 940],
  [2300, 620], [2040, 360], [1620, 300], [1300, 420], [1080, 660],
  [1180, 960], [900, 1180], [560, 1120], [380, 1240],
];

export const LAPS_TO_WIN = 3;
// Fractions of a lap a car must cross, in order, before the next lap counts.
// Stops a car cutting across the infield from banking a lap.
export const LAP_GATES = [0.25, 0.5, 0.75];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

// Sample the closed spline into evenly spaced points with headings.
export function buildTrack() {
  const pts = CONTROL_POINTS;
  const n = pts.length;
  const raw = [];
  const STEPS = 28;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let s = 0; s < STEPS; s++) {
      const t = s / STEPS;
      raw.push([catmullRom(p0[0], p1[0], p2[0], p3[0], t), catmullRom(p0[1], p1[1], p2[1], p3[1], t)]);
    }
  }
  // Resample to near-uniform spacing so distance along the track is linear.
  const samples = [];
  let total = 0;
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    const b = raw[(i + 1) % raw.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const targetStep = total / 720;
  let acc = 0;
  let prev = raw[0];
  samples.push({ x: raw[0][0], y: raw[0][1], angle: 0, dist: 0 });
  for (let i = 1; i <= raw.length; i++) {
    const p = raw[i % raw.length];
    let seg = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    while (acc + seg >= targetStep && samples.length < 720) {
      const need = targetStep - acc;
      const ratio = need / seg;
      const x = prev[0] + (p[0] - prev[0]) * ratio;
      const y = prev[1] + (p[1] - prev[1]) * ratio;
      samples.push({ x, y, angle: 0, dist: samples.length * targetStep });
      prev = [x, y];
      seg = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      acc = 0;
    }
    acc += seg;
    prev = p;
  }
  const count = samples.length;
  for (let i = 0; i < count; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % count];
    a.angle = Math.atan2(b.y - a.y, b.x - a.x);
  }
  // Curvature: heading change per metre ahead, smoothed over a window.
  const length = count * targetStep;
  for (let i = 0; i < count; i++) {
    let turn = 0;
    for (let k = 1; k <= 6; k++) {
      const a1 = samples[(i + k - 1) % count].angle;
      const a2 = samples[(i + k) % count].angle;
      let d = a2 - a1;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      turn += Math.abs(d);
    }
    samples[i].curve = turn / (6 * targetStep);
  }
  return { samples, count, length, step: targetStep };
}

// Point on the centerline a distance `d` along the track (wraps).
export function pointAt(track, d) {
  const { samples, count, length } = track;
  let dd = ((d % length) + length) % length;
  const idx = Math.floor(dd / track.step) % count;
  const frac = (dd - idx * track.step) / track.step;
  const a = samples[idx];
  const b = samples[(idx + 1) % count];
  return {
    x: a.x + (b.x - a.x) * frac,
    y: a.y + (b.y - a.y) * frac,
    angle: a.angle,
    index: idx,
    curve: a.curve,
  };
}

// Nearest centerline sample to (x, y). Searches a window around `hintIndex`
// first (cars move continuously), falling back to a full scan.
export function nearestOnTrack(track, x, y, hintIndex) {
  const { samples, count } = track;
  let best = hintIndex ?? 0;
  let bestD2 = Infinity;
  const scan = (from, to) => {
    for (let i = from; i < to; i++) {
      const s = samples[((i % count) + count) % count];
      const dx = s.x - x;
      const dy = s.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = ((i % count) + count) % count;
      }
    }
  };
  if (hintIndex !== undefined && hintIndex !== null) {
    scan(hintIndex - 80, hintIndex + 80);
    // If the window's best is still far away, the car left the road: rescan all.
    if (bestD2 > 220 * 220) {
      bestD2 = Infinity;
      scan(0, count);
    }
  } else {
    scan(0, count);
  }
  const s = samples[best];
  return { index: best, dist: Math.sqrt(bestD2), x: s.x, y: s.y, angle: s.angle, curve: s.curve };
}

// Signed lateral offset from the centerline: positive = left of travel.
export function lateralOffset(track, x, y, near) {
  const dx = x - near.x;
  const dy = y - near.y;
  const nx = -Math.sin(near.angle);
  const ny = Math.cos(near.angle);
  return dx * nx + dy * ny;
}
