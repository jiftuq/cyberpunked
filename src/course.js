/**
 * Lays obstacles and pickups along the corridor. No rendering in here: the game
 * draws what this returns, and the tests fly through it.
 *
 * Every obstacle carries `gap`, a point the ship can fly through, chosen so that
 * it can be reached from the previous one at the speed the player will be doing.
 */
import { halfWidth } from './path.js';
import { makeRng, clamp, lerp } from './rng.js';
import { SHIP, FLY, LATERAL, VERTICAL, cruiseSpeed, sideLimit } from './flight.js';

export const difficultyAt = (d) => 1 - Math.exp(-Math.max(d, 0) / 9000);

const MARGIN = 1.6;
const FULL_Y = 90;

/** Smallest distance between the ship at (x, y) and a box; negative when they overlap. */
export function clearance(box, x, y) {
  const dx = Math.abs(x - box.x) - box.hx - SHIP.hx;
  const dy = Math.abs(y - box.y) - box.hy - SHIP.hy;
  return Math.max(dx, dy);
}

/** Where the obstacle is when the player is at `playerD`. Traffic moves with the player's progress. */
export const obstacleD = (o, playerD) => o.d + (o.d - playerD) * o.drift;

/** Player distances at which the obstacle is first and last alongside. */
export function span(o) {
  const dz = o.boxes.map((b) => (b.dz ?? 0) / (1 + (o.drift ?? 0)));
  const pad = o.hz + SHIP.hz;
  return [o.d + Math.min(...dz) - pad, o.d + Math.max(...dz) + pad];
}

function bridge(r, at, prev, hw) {
  const y = r.range(-13, 15);
  const hy = r.range(3, 4.5);
  const above = [y + hy + SHIP.hy + MARGIN, FLY.yMax];
  const below = [FLY.yMin, y - hy - SHIP.hy - MARGIN];
  const room = (b) => b[1] - b[0];
  const options = [above, below].filter((b) => room(b) > 6);
  const [lo, hi] = r.pick(options);
  return {
    kind: 'bridge', hz: r.range(5, 8),
    boxes: [{ x: 0, y, hx: hw + 20, hy }],
    gap: { x: clamp(prev.x + r.range(-12, 12), -at.lim, at.lim), y: clamp(prev.y, lo + 2, Math.max(lo + 2, hi - 2)) },
  };
}

function slot(r, at, prev, hw) {
  const y = r.range(-9, 13);
  const open = lerp(12, 8.5, at.hard);
  return {
    kind: 'slot', hz: 6,
    boxes: [
      { x: 0, y: y + open + 4, hx: hw + 20, hy: 4 },
      { x: 0, y: y - open - 4, hx: hw + 20, hy: 4 },
    ],
    gap: { x: clamp(prev.x + r.range(-10, 10), -at.lim, at.lim), y },
  };
}

function pylon(r, at, prev) {
  const hx = r.range(5, 7.5);
  const x = r.range(-0.35, 0.35) * at.lim;
  const pad = hx + SHIP.hx + MARGIN;
  const sides = [[-at.lim, x - pad], [x + pad, at.lim]].filter(([a, b]) => b - a > 3);
  const [lo, hi] = r.pick(sides);
  return {
    kind: 'pylon', hz: hx,
    boxes: [{ x, y: 0, hx, hy: FULL_Y }],
    gap: { x: clamp(prev.x, lo + 1, hi - 1), y: clamp(prev.y + r.range(-8, 8), FLY.yMin, FLY.yMax) },
  };
}

function blade(r, at, prev, hw) {
  const side = r.sign();
  const reach = hw * r.range(0.8, 1.25);
  const edge = side * (hw - reach);
  const hx = (reach + 10) / 2;
  const box = { x: side * (hw + 10 - hx), y: r.range(-6, 10), hx, hy: r.range(12, 22) };
  const free = [edge - side * (SHIP.hx + MARGIN), -side * at.lim].sort((a, b) => a - b);
  return {
    kind: 'blade', side, hz: 1.6, boxes: [box],
    gap: { x: clamp(prev.x, free[0] + 1, Math.max(free[0] + 1, free[1] - 1)), y: clamp(prev.y + r.range(-8, 8), FLY.yMin, FLY.yMax) },
  };
}

function traffic(r, at, prev) {
  const oncoming = r.chance(0.6);
  const gap = {
    x: clamp(prev.x + r.range(-18, 18), -at.lim, at.lim),
    y: clamp(prev.y + r.range(-12, 12), FLY.yMin, FLY.yMax),
  };
  const boxes = [];
  const want = Math.round(lerp(3, 8, at.hard));
  for (let i = 0; i < want * 4 && boxes.length < want; i++) {
    const b = {
      x: r.range(-at.lim, at.lim), y: r.range(FLY.yMin, FLY.yMax),
      hx: 2.7, hy: 1.5, dz: r.range(-18, 18), look: r.int(0, 3),
    };
    if (clearance(b, gap.x, gap.y) < 3) continue;
    if (boxes.some((o) => Math.abs(o.x - b.x) < 9 && Math.abs(o.y - b.y) < 6)) continue;
    boxes.push(b);
  }
  return { kind: 'traffic', hz: 6, oncoming, drift: oncoming ? 0.55 : -0.45, boxes, gap };
}

function laser(r, at, prev, hw) {
  const vertical = r.chance(0.45);
  const pair = r.chance(at.hard * 0.7);
  if (vertical) {
    const c = clamp(prev.x + r.range(-16, 16), -at.lim + 9, at.lim - 9);
    const open = lerp(12, 9.5, at.hard);
    const xs = pair ? [c - open, c + open] : [c + r.sign() * open];
    return {
      kind: 'laser', vertical, hz: 0.5,
      boxes: xs.map((x) => ({ x, y: 0, hx: 0.35, hy: 46 })),
      gap: { x: c, y: prev.y },
    };
  }
  const y = clamp(prev.y + r.range(-14, 14), FLY.yMin + 5, FLY.yMax - 5);
  const open = lerp(9, 6.5, at.hard);
  const ys = pair ? [y - open, y + open] : [y + r.sign() * open];
  return {
    kind: 'laser', vertical, hz: 0.5,
    boxes: ys.map((v) => ({ x: 0, y: v, hx: hw + 4, hy: 0.35 })),
    gap: { x: clamp(prev.x + r.range(-8, 8), -at.lim, at.lim), y },
  };
}

const KINDS = [
  { make: traffic, from: 0, weight: 4 },
  { make: bridge, from: 0, weight: 3 },
  { make: blade, from: 0, weight: 2.4 },
  { make: pylon, from: 900, weight: 2.4 },
  { make: laser, from: 2200, weight: 2.2 },
  { make: slot, from: 3600, weight: 2 },
];

/** Can the ship get from one gap to the next with time to see it coming? */
function reachable(a, b, seconds) {
  const t = Math.max(0, seconds - 0.4);
  return Math.abs(b.x - a.x) <= LATERAL * 0.72 * t && Math.abs(b.y - a.y) <= VERTICAL * 0.72 * t;
}

export class Course {
  constructor(seed, start = 520) {
    this.rng = makeRng(seed);
    this.next = start;
    this.prev = { x: 0, y: 0, d: start - 260, end: start - 260 };
    this.nextRepair = start + 1900;
    this.lastKind = null;
    this.id = 0;
    this.obstacles = [];
    this.pickups = [];
  }

  /** Makes sure everything up to `d` exists. Returns true if anything was added. */
  extend(d) {
    let added = false;
    while (this.next < d) {
      this.#place(this.next);
      added = true;
    }
    return added;
  }

  /** Forgets everything the player has already passed. */
  trim(d) {
    const before = this.obstacles.length + this.pickups.length;
    this.obstacles = this.obstacles.filter((o) => o.d > d);
    this.pickups = this.pickups.filter((p) => p.d > d && !p.taken);
    return this.obstacles.length + this.pickups.length !== before;
  }

  #place(d) {
    const r = this.rng;
    const hard = difficultyAt(d);
    const hw = halfWidth(d);
    const speed = cruiseSpeed(d);
    const at = { d, hard, lim: sideLimit(d) - 1 };

    const pool = KINDS.filter((k) => d >= k.from && k.make !== this.lastKind);
    const total = pool.reduce((s, k) => s + k.weight, 0);
    let made = null;
    for (let i = 0; i < 24 && !made; i++) {
      let t = r.next() * total;
      const kind = pool.find((k) => (t -= k.weight) <= 0) ?? pool[0];
      const o = kind.make(r, at, this.prev, hw);
      const [first, last] = span({ ...o, d });
      const seconds = (first - this.prev.end) / speed;
      const open = o.boxes.every((b) => clearance(b, o.gap.x, o.gap.y) > 0.8);
      const inside = Math.abs(o.gap.x) <= at.lim && o.gap.y >= FLY.yMin && o.gap.y <= FLY.yMax;
      if (open && inside && reachable(this.prev, o.gap, seconds)) {
        made = { ...o, end: last };
        this.lastKind = kind.make;
      }
    }
    // Nothing fitted: leave a breather rather than something unfair.
    if (made) {
      this.obstacles.push({ drift: 0, ...made, id: this.id++, d, passed: false, hit: false });
      this.#pickups(r, made.gap, d);
      this.prev = { ...made.gap, d, end: made.end };
    }
    const beat = lerp(2.5, 1.25, hard) * r.range(0.9, 1.25);
    this.next = d + speed * beat;
  }

  #pickups(r, gap, d) {
    const from = this.prev;
    const length = d - from.d;
    const at = (t) => {
      const e = t * t * (3 - 2 * t);
      const q = from.d + length * t;
      const lim = sideLimit(q) - 1;
      return { d: q, x: clamp(lerp(from.x, gap.x, e), -lim, lim), y: lerp(from.y, gap.y, e) };
    };
    if (d > this.nextRepair) {
      this.pickups.push({ kind: 'repair', ...at(0.62), taken: false });
      this.nextRepair = d + r.range(2300, 3200);
      return;
    }
    if (!r.chance(0.72)) return;
    const n = r.int(4, 6);
    for (let i = 0; i < n; i++) {
      this.pickups.push({ kind: 'cell', ...at(0.32 + (0.56 * i) / (n - 1)), taken: false });
    }
  }
}

/** The obstacle a pilot should be steering for next. */
export const nextObstacle = (course, d) => course.obstacles.find((o) => o.end > d);

/** Steers for the next gap. Flies the title screen, and proves the course in the tests. */
export function autopilot(flight, course) {
  const o = nextObstacle(course, flight.d);
  const goal = o ? o.gap : { x: 0, y: 0 };
  const lim = sideLimit(flight.d) - 1;
  const gx = clamp(goal.x, -lim, lim);
  return {
    x: clamp((gx - flight.x) * 0.14 - flight.vx * 0.006, -1, 1),
    y: clamp((goal.y - flight.y) * 0.16 - flight.vy * 0.006, -1, 1),
    boost: false,
  };
}
