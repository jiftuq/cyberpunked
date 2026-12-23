/**
 * Where every vehicle is at any moment, as arithmetic. The same sums run in the vertex shader
 * (thousands of them) and here (only the ones near enough to hit).
 */
import { avenue, blockIndex, expressway, ROADS, RAIL } from './plan.js';
import { makeRng } from './rng.js';

/** A lane's pattern of vehicles repeats after this many metres. Must divide PERIOD. */
export const LOOP = 1024;
const mod = (a, n) => ((a % n) + n) % n;

/** On avenues: axis 0 runs along z, axis 1 along x. `o` is metres right of centre for traffic going "forward" (-z or +x). */
export const LANES = [];
for (const axis of [0, 1]) {
  for (const o of [5.5, 9.5, 13.5]) for (const dir of [1, -1]) LANES.push({ axis, o: o * dir, y: 1.3, dir, n: 20, lo: 13, hi: 21, sky: false });
  // Four storeys of flying lanes. Those that cross never share a height.
  const levels = axis ? [58, 122, 196] : [46, 108, 172];
  levels.forEach((y, k) => { for (const dir of [1, -1]) LANES.push({ axis, o: (10 + k * 1.5) * dir, y, dir, n: 10 - k * 2, lo: 26 + k * 8, hi: 40 + k * 12, sky: true }); });
  // One getaway per kilometre, and the patrol cars that are after it.
  LANES.push({ axis, o: 2, y: axis ? 160 : 142, dir: axis ? -1 : 1, n: 4, lo: 84, hi: 92, sky: true, chase: true });
}
export const ROAD_LANES = [];
for (const axis of [0, 1]) for (const o of [2.8, 6.4, 10, 13.4]) for (const dir of [1, -1]) ROAD_LANES.push({ axis, o: o * dir, dir, n: 18, lo: 24, hi: 42 });

export const PAINTS = [[0.62, 0.10, 0.06], [0.70, 0.62, 0.48], [0.08, 0.20, 0.22], [0.78, 0.42, 0.06], [0.05, 0.05, 0.06], [0.34, 0.36, 0.38], [0.50, 0.08, 0.26]];

/** One loop's worth of vehicles for a set of lanes: phase, speed, size, paint. Speeds are per lane, so nobody overlaps. */
function fill(lanes, salt) {
  const rng = makeRng(salt);
  return lanes.flatMap((lane, l) => {
    const v = rng.range(lane.lo, lane.hi) * lane.dir;
    return Array.from({ length: lane.n }, (_, k) => ({
      lane, l, v, phase: lane.chase ? [0, -46, -70, -98][k] * lane.dir : ((k + rng.range(0.1, 0.9)) / lane.n) * LOOP,
      size: lane.sky ? rng.range(0.85, 1.3) : rng.chance(0.14) ? 1.35 : rng.range(0.66, 0.86), paint: rng.pick(PAINTS), wob: rng.next(),
      police: lane.chase ? k > 0 : lane.sky && rng.chance(0.05),
    }));
  });
}
export const CARS = fill(LANES, 808);
export const ROAD_CARS = fill(ROAD_LANES, 809);

/** Position along a lane, on the copy of the loop nearest to `near`. */
export const along = (car, time, near) => {
  const s = car.phase + car.v * time;
  return near + mod(s - near + LOOP / 2, LOOP) - LOOP / 2;
};

/** Maglev trains: one each way on every main x avenue per loop of this length. */
export const TRAIN = { loop: 2048, cars: 8, car: 19, speed: 64, y: RAIL + 1.9, half: 1.7 };
export const trainAt = (row, time, near) => {
  const s = row * 733 + TRAIN.speed * time;
  return near + mod(s - near + TRAIN.loop / 2, TRAIN.loop) - TRAIN.loop / 2;
};

/** Airships: one per tile of sky, going round in a slow circle with a screen on each flank. */
export const SHIP = { tile: 2048, long: 150, fat: 34 };
export function airship(seed, a, b, time, out = {}) {
  const h = (k) => { const v = Math.sin((mod(a, 4) * 127.1 + mod(b, 4) * 311.7 + k * 74.7 + (seed % 997)) * 1.37) * 43758.5453; return v - Math.floor(v); };
  const r = 260 + h(1) * 420;
  const w = (h(2) < 0.5 ? -1 : 1) * (9 + h(3) * 6) / r;
  const t = h(4) * 6.2832 + w * time;
  out.x = (a + 0.5) * SHIP.tile + Math.cos(t) * r;
  out.z = (b + 0.5) * SHIP.tile + Math.sin(t) * r;
  out.y = 290 + h(5) * 190 + Math.sin(time * 0.21 + h(6) * 6) * 5;
  // Nose along the direction of travel; yaw 0 looks along -z.
  out.yaw = Math.atan2(Math.sin(t) * Math.sign(w), -Math.cos(t) * Math.sign(w));
  out.seed = h(7);
  return out;
}

/** Calls back for each flying or expressway vehicle within reach of a point. */
export function vehiclesNear(seed, time, x, y, z, reach, visit) {
  const out = { x: 0, y: 0, z: 0, yaw: 0, size: 1, id: 0, long: 5.3, wide: 2.6, tall: 1.4 };
  if (y > 220 && y < 560) {
    const a = Math.floor(x / SHIP.tile);
    const b = Math.floor(z / SHIP.tile);
    for (let i = a - 1; i <= a + 1; i++) {
      for (let j = b - 1; j <= b + 1; j++) {
        airship(seed, i, j, time, out);
        if (Math.hypot(out.x - x, out.z - z) < SHIP.long / 2 + reach) visit(Object.assign(out, { id: 1e6 + i * 64 + j, size: 1, long: SHIP.long / 2 - 9, wide: SHIP.fat / 2 - 3, tall: SHIP.fat / 2 - 3 }));
      }
    }
    Object.assign(out, { long: 5.3, wide: 2.6, tall: 1.4 });
  }
  for (const axis of [0, 1]) {
    const [side, s] = axis ? [z, x] : [x, z];
    const k = blockIndex(seed, axis, side);
    for (const i of [k, k + 1]) {
      const road = avenue(seed, axis, i);
      if (Math.abs(road.c - side) > 24 + reach) continue;
      CARS.forEach((c, id) => {
        const lane = c.lane;
        if (lane.axis !== axis || Math.abs(lane.y - y) > reach) return;
        // Axis 0 goes forward along -z.
        const u = along(axis ? c : { phase: -c.phase, v: -c.v }, time, s);
        if (Math.abs(u - s) > reach) return;
        out.id = id + i * 1000; out.police = c.police; out.y = lane.y + bob(c, time); out.size = c.size;
        if (axis) { out.x = u; out.z = road.c + lane.o; out.yaw = lane.dir > 0 ? -Math.PI / 2 : Math.PI / 2; }
        else { out.x = road.c + lane.o; out.z = u; out.yaw = lane.dir > 0 ? 0 : Math.PI; }
        visit(out);
      });
      if (axis && road.major && Math.abs(TRAIN.y - y) < reach) {
        const u = trainAt(i, time, s);
        const long = TRAIN.cars * TRAIN.car / 2;
        const near = Math.min(u + long, Math.max(u - long, s));
        if (Math.abs(near - s) < reach) {
          visit(Object.assign(out, { id: -1 - i, x: near, y: TRAIN.y, z: road.c, yaw: -Math.PI / 2, size: 1, long: 1, wide: TRAIN.half, tall: 1.9 }));
          Object.assign(out, { long: 5.3, wide: 2.6, tall: 1.4 });
        }
      }
    }
    const m = Math.round((side - (axis ? 1180 : -4)) / ROADS.gap);
    const road = expressway(seed, axis, m);
    if (Math.abs(road.across(s) - side) > 20 + reach || Math.abs(road.height(s) - y) > reach) continue;
    ROAD_CARS.forEach((c, id) => {
      if (c.lane.axis !== axis) return;
      const u = along(axis ? c : { phase: -c.phase, v: -c.v }, time, s);
      if (Math.abs(u - s) > reach) return;
      Object.assign(out, { id: 500 + id, y: road.height(u) + 1.4, size: c.size, x: axis ? u : road.across(u) + c.lane.o, z: axis ? road.across(u) + c.lane.o : u, yaw: 0 });
      visit(out);
    });
  }
}
export const bob = (car, time) => (car.lane.sky ? Math.sin(time * 0.9 + car.wob * 40) * 1.1 : 0);
