/**
 * The city's plan: an endless grid of blocks worked out from a seed. No rendering here, so the
 * same buildings can be drawn, flown into and tested. Distances are metres; the street is y = 0.
 */
import { makeRng, hashSeed, clamp, lerp, smoothstep } from './rng.js';

export const PITCH = 320;
export const FLOOR = 3.2;
/** Every world-space pattern repeats on this length, so the drawing origin can jump by it unseen. */
export const PERIOD = 8192;
/** Top of a tapered tower, as a share of its base. */
export const TAPER = 0.5;
/** Blocks between landmarks. */
const LAND = 10;
export const BOX = 0;
export const DRUM = 1;
export const WEDGE = 2;
/** Facade families; PLAIN is bare metal and concrete. */
export const STYLE = { flats: 0, warren: 1, ribbon: 2, fins: 3, plant: 4, mega: 5, plain: 8 };

const TAU = Math.PI * 2;
const unit = (...parts) => makeRng(hashSeed(...parts)).next();
const mod = (a, n) => ((a % n) + n) % n;

/** Smooth noise, 0 to 1. */
function noise(seed, salt, x, z) {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const u = smoothstep(0, 1, x - i);
  const v = smoothstep(0, 1, z - j);
  const at = (a, b) => unit(seed, salt, a, b);
  return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
}

/** Centre line and half width of an avenue. axis 0 runs along z at a fixed x; axis 1 the other way. */
export function avenue(seed, axis, i) {
  const major = mod(i, 4) === 0;
  return {
    c: i === 0 ? 0 : i * PITCH + (unit(seed, 11 + axis, i) - 0.5) * 56,
    half: major ? 34 : 23 + unit(seed, 13 + axis, i) * 6,
    major,
  };
}

/** Index of the block that holds a coordinate. */
export function blockIndex(seed, axis, v) {
  let i = Math.floor(v / PITCH);
  if (v < avenue(seed, axis, i).c) i--;
  else if (v >= avenue(seed, axis, i + 1).c) i++;
  return i;
}

const wave = (n, s, p) => Math.sin((TAU * n * s) / PERIOD + p);

/** Elevated expressways: two families that wander along z (axis 0) and along x (axis 1). */
export const ROADS = { gap: 2560, half: 15.5 };
export function expressway(seed, axis, m) {
  const p = [0, 1, 2].map((k) => unit(seed, 31 + axis, m, k) * TAU);
  const base = m * ROADS.gap + (axis ? 1180 : -4);
  const first = axis === 0 && m === 0;
  return {
    axis, m, base, phase: first ? [0, 0, 0] : p, sway: first ? [46, 12] : [78, 24], y: axis ? 62 : 36,
    across(s) { return this.base + this.sway[0] * wave(7, s, this.phase[0]) + this.sway[1] * wave(19, s, this.phase[1]); },
    height(s) { return this.y + 5 * wave(11, s, this.phase[2]); },
  };
}
const roadsNear = (seed, axis, v, reach) => {
  const list = [];
  for (let m = Math.floor((v - reach - 1400) / ROADS.gap); m <= Math.ceil((v + reach + 1400) / ROADS.gap); m++) list.push(expressway(seed, axis, m));
  return list;
};

/** One wide river per period. Avenues cross it on causeways; the blocks between are water. */
export const RIVER = { z: -2650, half: 120 };
export const riverZ = (x) => RIVER.z + 210 * wave(2, x, 0.6) + 80 * wave(5, x, 2.1);
export function riverDistance(x, z) {
  return Math.abs(mod(z - riverZ(x) + PERIOD / 2, PERIOD) - PERIOD / 2) - RIVER.half;
}

/** What kind of town this is. Shares from 0 to 1. */
export function district(seed, x, z) {
  const n = noise(seed, 51, x / 2300, z / 2300) * 0.72 + noise(seed, 52, x / 800, z / 800) * 0.28;
  // The first thing anyone sees is downtown.
  const home = Math.exp(-((x * x) / 1.5e6 + (z + 1000) ** 2 / 1.6e6));
  const core = Math.max(smoothstep(0.48, 0.74, n), home * 0.92);
  const works = smoothstep(0.60, 0.72, noise(seed, 53, x / 1700, z / 1700)) * (1 - core);
  const old = smoothstep(0.46, 0.60, noise(seed, 54, x / 1300, z / 1300)) * (1 - core) * (1 - works);
  return { core, works, old };
}

/** The landmark of the 10 x 10 block tract that holds block (i, j). */
const KINDS = ['disc', 'pyramid', 'spire', 'arch'];
export function landmark(seed, i, j) {
  const a = Math.floor(i / LAND);
  const b = Math.floor((j + 5) / LAND);
  const home = a === 0 && b === 0;
  const li = home ? 0 : a * LAND + 2 + Math.floor(unit(seed, 61, a, b) * 6);
  const lj = home ? -5 : b * LAND - 5 + 2 + Math.floor(unit(seed, 62, a, b) * 6);
  const x0 = avenue(seed, 0, li);
  const x1 = avenue(seed, 0, li + 1);
  const z0 = avenue(seed, 1, lj);
  const z1 = avenue(seed, 1, lj + 1);
  return {
    i: li, j: lj, kind: home ? 'disc' : KINDS[Math.floor(unit(seed, 63, a, b) * KINDS.length)],
    x: (x0.c + x1.c) / 2, z: (z0.c + z1.c) / 2, w: x1.c - x0.c - x0.half - x1.half - 16, l: z1.c - z0.c - z0.half - z1.half - 16,
  };
}
function landmarksNear(seed, i, j) {
  const seen = new Map();
  for (const [di, dj] of [[0, 0], [-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, 2], [-2, 2], [2, -2]]) {
    const l = landmark(seed, i + di, j + dj);
    seen.set(`${l.i},${l.j}`, l);
  }
  return [...seen.values()];
}

/** Tallest thing allowed on a plot: roads pass over some, and the disc hangs over others. */
function ceilingOver(seed, x, z, w, l, marks) {
  let cap = Infinity;
  for (const axis of [0, 1]) {
    const [s, side, half, along] = axis ? [x, z, l / 2, w / 2] : [z, x, w / 2, l / 2];
    for (const road of roadsNear(seed, axis, side, 200)) {
      for (const t of [-1, 0, 1]) {
        if (Math.abs(side - road.across(s + t * along)) < ROADS.half + half + 5) cap = Math.min(cap, road.height(s + t * along) - 9);
      }
    }
  }
  for (const m of marks) if (m.kind === 'disc' && Math.hypot(x - m.x, z - m.z) < 350 + Math.max(w, l) / 2) cap = Math.min(cap, 225);
  return cap;
}

const snap = (v, s) => Math.max(s, Math.round(v / s) * s);

/** Collects the solid parts of one building. */
class Builder {
  constructor(r, x, z, yaw = 0) {
    this.r = r;
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.c = Math.cos(yaw);
    this.s = Math.sin(yaw);
    this.masses = [];
  }

  /** (ox, oz) from the plot's centre; y is the base. */
  put(s, ox, y, oz, w, h, l, look, extra) {
    const m = {
      s, x: this.x + ox * this.c + oz * this.s, y, z: this.z - ox * this.s + oz * this.c,
      w, h, l, yaw: this.yaw, style: look.style, lit: look.lit, warm: look.warm, seed: look.seed, ...extra,
    };
    this.masses.push(m);
    return m;
  }
}

const look = (r, style, lit = r.range(0.16, 0.44)) => ({ style, lit, warm: r.next(), seed: r.next() });

const make = {
  /** Offset setbacks with a spine up one side: the workhorse tower. */
  slab(b, w, l, h) {
    const { r } = b;
    const k = look(r, r.pick([STYLE.flats, STYLE.warren, STYLE.ribbon, STYLE.fins, STYLE.mega]));
    const tiers = h > 60 ? r.int(2, 4) : r.int(1, 2);
    let y = 0;
    let tw = w;
    let tl = l;
    let ox = 0;
    let oz = 0;
    for (let i = 0; i < tiers; i++) {
      const th = i === tiers - 1 ? h - y : snap((h - y) * r.range(0.35, 0.7), FLOOR);
      if (th < FLOOR) break;
      b.put(BOX, ox, y, oz, tw, th, tl, k, { top: i === tiers - 1, step: i < tiers - 1 });
      y += th;
      const cw = snap(tw * r.range(0.62, 0.92), 2);
      const cl = snap(tl * r.range(0.62, 0.92), 2);
      ox += r.pick([-1, 0, 1]) * (tw - cw) / 2;
      oz += r.pick([-1, 0, 1]) * (tl - cl) / 2;
      tw = Math.max(10, cw);
      tl = Math.max(10, cl);
    }
    if (h > 70 && r.chance(0.65)) {
      const side = r.sign();
      const sw = snap(r.range(6, 11), 2);
      const alongX = r.chance(0.5);
      const spine = look(r, r.pick([STYLE.mega, STYLE.plant]), 0.12);
      b.put(BOX, alongX ? r.range(-0.3, 0.3) * w : side * (w / 2 - 1), 0, alongX ? side * (l / 2 - 1) : r.range(-0.3, 0.3) * l, sw, snap(h * r.range(0.82, 1.12), FLOOR), sw, spine, { top: true });
    }
    if (h > 40 && r.chance(0.5)) b.put(BOX, r.range(-0.2, 0.2) * w, 0, r.sign() * l * 0.36, snap(w * 0.7, 2), snap(h * r.range(0.2, 0.45), FLOOR), snap(l * 0.4, 2), look(r, STYLE.warren, 0.5), { top: true });
  },

  /** Symmetrical setbacks, a crown and a mast. */
  deco(b, w, l, h) {
    const { r } = b;
    const k = look(r, r.pick([STYLE.fins, STYLE.fins, STYLE.ribbon]), r.range(0.22, 0.5));
    const n = r.int(4, 6);
    let y = 0;
    let tw = w;
    let tl = l;
    for (let i = 0; i < n; i++) {
      const th = snap(h * [0.36, 0.24, 0.16, 0.12, 0.08, 0.06][i] * r.range(0.9, 1.15), FLOOR);
      b.put(BOX, 0, y, 0, tw, th, tl, k, { step: i < n - 1, top: false });
      // Buttresses soften each step.
      if (i < 2) for (const s of [-1, 1]) b.put(BOX, s * tw * 0.42, y, 0, snap(tw * 0.14, 2), snap(th * 1.18, FLOOR), snap(tl * 0.5, 2) + 3, k);
      y += th;
      tw = Math.max(8, snap(tw * r.range(0.74, 0.86), 2));
      tl = Math.max(8, snap(tl * r.range(0.74, 0.86), 2));
    }
    const crown = snap(h * 0.10, FLOOR);
    b.put(WEDGE, 0, y, 0, tw, crown, tl, k);
    b.put(WEDGE, 0, y + crown, 0, 3.4, snap(h * r.range(0.10, 0.24), FLOOR), 3.4, look(r, STYLE.plain, 0), { mast: true });
  },

  /** A leaning-in monolith on a podium. */
  wedge(b, w, l, h) {
    const { r } = b;
    const k = look(r, r.pick([STYLE.mega, STYLE.fins, STYLE.ribbon]), r.range(0.14, 0.34));
    const pod = snap(clamp(h * 0.12, 9, 36), FLOOR);
    b.put(BOX, 0, 0, 0, w, pod, l, look(r, STYLE.warren, 0.55), { step: true });
    b.put(WEDGE, 0, pod, 0, snap(w * 0.86, 2), h - pod, snap(l * 0.86, 2), k, { top: true });
    const spine = look(r, STYLE.plant, 0.1);
    if (r.chance(0.7)) b.put(BOX, 0, pod, 0, snap(w * 0.2, 2), snap((h - pod) * r.range(1.02, 1.12), FLOOR), snap(l * 0.62, 2), spine, { top: true });
  },

  /** Stacked decks with wide lit rims, like the round tower on the right of the clip. */
  round(b, w, l, h) {
    const { r } = b;
    let d = snap(Math.min(w, l) * 0.86, 2);
    const k = look(r, r.pick([STYLE.flats, STYLE.ribbon, STYLE.warren]), r.range(0.3, 0.5));
    const deck = look(r, STYLE.plant, 0.2);
    const body = snap(h * 0.62, FLOOR);
    b.put(BOX, 0, 0, 0, w, snap(r.range(8, 18), FLOOR), l, look(r, STYLE.warren, 0.6), { step: true });
    b.put(DRUM, 0, 0, 0, d, body, d, k);
    let y = body;
    while (y < h) {
      const th = snap(r.range(9, 19), FLOOR);
      const eave = Math.min(d * r.range(1.16, 1.5), Math.min(w, l) + 10);
      b.put(DRUM, 0, y, 0, eave, 2.6, eave, deck, { rim: true });
      b.put(DRUM, 0, y + 2.6, 0, d * 0.88, th, d * 0.88, k);
      y += th + 2.6;
      d *= r.range(0.86, 0.99);
    }
    d = Math.min(d * 1.35, Math.min(w, l) + 10);
    b.put(DRUM, 0, y, 0, d, 3, d, deck, { rim: true, top: true });
  },

  /** Two slabs and the bridges between them. */
  twin(b, w, l, h) {
    const { r } = b;
    const k = look(r, r.pick([STYLE.ribbon, STYLE.flats, STYLE.mega]));
    const alongX = w > l;
    const [a, c] = alongX ? [w, l] : [l, w];
    const t = snap(a * r.range(0.30, 0.36), 2);
    const o = (a - t) / 2;
    const h2 = snap(h * r.range(0.72, 0.95), FLOOR);
    const at = (u, y, v, du, dh, dv, kk, e) => (alongX ? b.put(BOX, u, y, v, du, dh, dv, kk, e) : b.put(BOX, v, y, u, dv, dh, du, kk, e));
    at(-o, 0, 0, t, h, c, k, { top: true });
    at(o, 0, 0, t, h2, c, k, { top: true });
    const g = look(r, STYLE.ribbon, 0.8);
    for (let n = r.int(1, 3), y = snap(r.range(26, 50), FLOOR); n > 0 && y < h2 - 12; n--, y += snap(r.range(30, 70), FLOOR)) {
      at(0, y, r.range(-0.3, 0.3) * c, a - 2 * t + 4, FLOOR * r.int(1, 3), snap(r.range(6, 14), 2), g);
    }
  },

  /** Two legs and a heavy block across the top. The gap is wide enough to fly. */
  arch(b, w, l, h) {
    const { r } = b;
    const k = look(r, STYLE.mega, 0.22);
    const alongX = w > l;
    const [a, c] = alongX ? [w, l] : [l, w];
    const leg = snap(clamp(a * 0.2, 10, 60), 2);
    const gap = snap(h * r.range(0.45, 0.62), FLOOR);
    const at = (u, y, du, dh, dv, kk, e) => (alongX ? b.put(BOX, u, y, 0, du, dh, dv, kk, e) : b.put(BOX, 0, y, u, dv, dh, du, kk, e));
    for (const s of [-1, 1]) at(s * (a - leg) / 2, 0, leg, gap, c, k);
    at(0, gap, a, h - gap, c, look(r, r.pick([STYLE.flats, STYLE.mega]), 0.34), { top: true });
  },

  /** Old town: whatever fitted, on top of whatever was there. */
  warren(b, w, l, h) {
    const { r } = b;
    const main = look(r, r.pick([STYLE.warren, STYLE.flats]), r.range(0.4, 0.7));
    b.put(BOX, 0, 0, 0, w, snap(h * 0.7, FLOOR), l, main, { top: true });
    for (let n = r.int(1, 3); n > 0; n--) {
      const pw = snap(w * r.range(0.3, 0.62), 2);
      const pl = snap(l * r.range(0.3, 0.62), 2);
      b.put(BOX, r.range(-0.5, 0.5) * (w - pw), 0, r.range(-0.5, 0.5) * (l - pl), pw, snap(h * r.range(0.8, 1.2), FLOOR), pl, look(r, r.pick([STYLE.warren, STYLE.flats, STYLE.plant]), 0.5), { top: true });
    }
  },

  /** Tanks, stacks and sheds. */
  works(b, w, l, h) {
    const { r } = b;
    const metal = () => look(r, STYLE.plant, 0.10);
    const kind = r.int(0, 2);
    if (kind === 0) {
      const d = snap(Math.min(w, l) * 0.44, 2);
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        if (u + v === 2 || r.chance(0.8)) b.put(DRUM, u * w * 0.25, 0, v * l * 0.25, d, snap(r.range(10, 26), FLOOR), d, metal(), { top: true });
      }
    } else if (kind === 1) {
      b.put(BOX, 0, 0, 0, w, snap(r.range(10, 20), FLOOR), l * 0.6, metal(), { top: true });
      for (let n = r.int(2, 3), i = 0; i < n; i++) b.put(DRUM, (i - (n - 1) / 2) * w * 0.3, 0, l * 0.36, 7, snap(h * r.range(1.6, 3.2), FLOOR), 7, metal(), { stack: true });
    } else {
      b.put(BOX, 0, 0, 0, w, snap(h * 0.6, FLOOR), l, metal(), { top: true });
      b.put(BOX, w * 0.18, 0, -l * 0.12, snap(w * 0.4, 2), snap(h * 1.3, FLOOR), snap(l * 0.5, 2), metal(), { top: true });
    }
  },
};

const giants = {
  disc(b) {
    const { r } = b;
    const k = look(r, STYLE.mega, 0.5);
    const deck = look(r, STYLE.ribbon, 0.75);
    b.put(BOX, 0, 0, 0, 170, 38.4, 170, look(r, STYLE.mega, 0.3), { step: true });
    b.put(DRUM, 0, 38.4, 0, 128, 60.8, 128, k);
    b.put(DRUM, 0, 99.2, 0, 84, 211.2, 84, k);
    for (const [y, d, h] of [[300, 180, 14], [314, 330, 16], [330, 520, 18], [348, 604, 13], [361, 560, 10], [371, 400, 14], [385, 236, 16], [401, 140, 14], [415, 60, 22]]) {
      b.put(DRUM, 0, y, 0, d, h, d, deck, { rim: d > 300, giant: true, top: y === 415 });
    }
  },
  pyramid(b, w, l) {
    const { r } = b;
    const k = look(r, STYLE.mega, 0.5);
    b.put(BOX, 0, 0, 0, w, 22.4, l, look(r, STYLE.mega, 0.4), { step: true });
    let s = 0.94;
    let y = 22.4;
    for (const h of [112, 83.2, 60.8, 41.6]) {
      b.put(WEDGE, 0, y, 0, w * s, h * 1.35, l * s, k, { giant: true });
      s *= 0.70;
      y += h;
    }
    b.put(BOX, 0, y - 20, 0, 40, 44.8, 40, look(r, STYLE.ribbon, 0.9), { top: true });
  },
  spire(b, w, l) {
    const { r } = b;
    make.deco(b, snap(Math.min(w, 150), 2), snap(Math.min(l, 150), 2), 620);
    for (const [u, v] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) b.put(BOX, u * 78, 0, v * 78, 34, snap(r.range(120, 210), FLOOR), 34, look(r, STYLE.fins, 0.4), { top: true });
  },
  arch(b, w, l) { make.arch(b, snap(w * 0.94, 2), snap(Math.min(l, 90), 2), 262.4); },
};

/** Splits a block into plots with streets between, wide ones first. */
function plots(r, x0, z0, x1, z1, size, depth, out) {
  const w = x1 - x0;
  const l = z1 - z0;
  if (Math.max(w, l) < size * r.range(0.95, 1.6) || depth > 6) {
    if (Math.min(w, l) >= 9) out.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.floor(w / 2) * 2, l: Math.floor(l / 2) * 2 });
    return;
  }
  const street = [r.range(22, 28), r.range(15, 22), r.range(8, 14)][depth] ?? r.range(3, 6);
  const t = r.range(0.36, 0.64);
  if (w > l) {
    const c = x0 + w * t;
    plots(r, x0, z0, c - street / 2, z1, size, depth + 1, out);
    plots(r, c + street / 2, z0, x1, z1, size, depth + 1, out);
  } else {
    const c = z0 + l * t;
    plots(r, x0, z0, x1, c - street / 2, size, depth + 1, out);
    plots(r, x0, c + street / 2, x1, z1, size, depth + 1, out);
  }
}

/**
 * One block between four avenues.
 * @returns lots, each with its solid `masses`; and `extras`, solids that belong to the street
 */
export function planBlock(seed, i, j) {
  const [a0, a1, b0, b1] = [avenue(seed, 0, i), avenue(seed, 0, i + 1), avenue(seed, 1, j), avenue(seed, 1, j + 1)];
  const r = makeRng(hashSeed(seed, 71, i, j));
  const block = {
    i, j, x0: a0.c, x1: a1.c, z0: b0.c, z1: b1.c, halves: [a0.half, a1.half, b0.half, b1.half],
    ...district(seed, (a0.c + a1.c) / 2, (b0.c + b1.c) / 2), lots: [], extras: [],
  };
  const marks = landmarksNear(seed, i, j);
  const mark = marks.find((m) => m.i === i && m.j === j);
  if (mark) {
    const b = new Builder(r, mark.x, mark.z);
    giants[mark.kind](b, snap(mark.w, 2), snap(mark.l, 2));
    block.lots.push({ x: mark.x, z: mark.z, w: mark.w, l: mark.l, kind: mark.kind, giant: true, masses: b.masses });
  } else {
    const pad = 7;
    const size = lerp(lerp(48, 30, block.old), 66, block.core);
    const list = [];
    plots(r, a0.c + a0.half + pad, b0.c + b0.half + pad, a1.c - a1.half - pad, b1.c - b1.half - pad, size, 0, list);
    for (const p of list) {
      if (riverDistance(p.x, p.z) < Math.max(p.w, p.l) * 0.5) continue;
      const cap = ceilingOver(seed, p.x, p.z, p.w, p.l, marks);
      const roll = r.next();
      let h;
      let kind;
      if (r.chance(block.core)) {
        h = roll > 0.82 ? r.range(230, 520) : lerp(64, 210, roll ** 1.3);
        kind = r.pick(h > 220 ? ['deco', 'wedge', 'slab', 'deco'] : ['slab', 'slab', 'twin', 'round', 'deco', 'wedge', 'arch']);
      } else if (r.chance(block.works)) {
        h = r.range(14, 46);
        kind = 'works';
      } else if (r.chance(block.old)) {
        h = r.range(10, 40);
        kind = 'warren';
      } else {
        h = roll > 0.93 ? r.range(130, 250) : lerp(24, 118, roll ** 1.7);
        kind = r.pick(h > 60 ? ['slab', 'slab', 'twin', 'round', 'wedge'] : ['slab', 'warren', 'warren', 'round']);
      }
      if (cap < 9) continue;
      if (cap < Infinity) {
        // Leave room for what each kind adds on top.
        h = Math.min(h, cap / 1.3);
        if (cap < 90) kind = 'warren';
      }
      if (kind === 'arch' && Math.max(p.w, p.l) < 58) kind = 'slab';
      h = snap(h, FLOOR);
      // Now and then a tower ignores the grid.
      const turn = kind !== 'works' && p.w > 40 && p.l > 40 && Math.max(p.w, p.l) < Math.min(p.w, p.l) * 1.35 && h > 50 && r.chance(0.16);
      const b = new Builder(r, p.x, p.z, turn ? r.pick([0.785, 0.4, -0.4, 0.2]) : 0);
      const fit = turn ? 0.68 : 1;
      make[kind](b, snap(p.w * fit, 2), snap(p.l * fit, 2), h);
      block.lots.push({ ...p, kind, h, masses: b.masses });
    }
    bridges(r, block);
    billboards(r, block);
  }
  gantries(seed, r, block, [a0, b0]);
  if (b0.major) rails(block, b0);
  decks(seed, block);
  return block;
}

/** Walkways between neighbours inside a block. */
function bridges(r, block) {
  const tall = block.lots.filter((q) => q.h > 34 && q.masses[0].s === BOX && !q.masses[0].yaw);
  for (let a = 0; a < tall.length; a++) {
    for (let b = a + 1; b < tall.length; b++) {
      if (!r.chance(0.34)) continue;
      const [p, q] = [tall[a].masses[0], tall[b].masses[0]];
      for (const [u, v, du, dv] of [['x', 'z', 'w', 'l'], ['z', 'x', 'l', 'w']]) {
        const gap = Math.abs(p[u] - q[u]) - (p[du] + q[du]) / 2;
        const lo = Math.max(p[v] - p[dv] / 2, q[v] - q[dv] / 2);
        const hi = Math.min(p[v] + p[dv] / 2, q[v] + q[dv] / 2);
        const top = Math.min(p.h, q.h);
        if (gap < 5 || gap > 34 || hi - lo < 10 || top < 24) continue;
        const width = snap(r.range(4, 9), 2);
        const at = r.range(lo + width / 2, hi - width / 2);
        const c = (Math.max(p[u] - p[du] / 2, q[u] - q[du] / 2) + Math.min(p[u] + p[du] / 2, q[u] + q[du] / 2)) / 2;
        const y = snap(r.range(16, top - 6), FLOOR);
        const m = { s: BOX, y, h: FLOOR * r.int(1, 2), yaw: 0, ...look(r, STYLE.ribbon, 0.85), bridge: true };
        block.extras.push(u === 'x' ? { ...m, x: c, z: at, w: gap + 3, l: width } : { ...m, x: at, z: c, w: width, l: gap + 3 });
        break;
      }
    }
  }
}

/** Big screens on steel legs, standing on flat roofs. */
function billboards(r, block) {
  for (const lot of block.lots) {
    const roof = lot.masses.find((m) => m.top && m.s === BOX && m.y + m.h === Math.max(...lot.masses.map((q) => q.y + q.h)));
    if (!roof || lot.h < 18 || lot.h > 190 || Math.min(roof.w, roof.l) < 11 || !r.chance(lerp(0.16, 0.34, block.core) * (1 - block.works * 0.8))) continue;
    const alongX = r.chance(0.5);
    const w = Math.min((alongX ? roof.w : roof.l) * r.range(0.7, 0.98), 34);
    const h = Math.min(w * r.range(0.45, 0.8), 16);
    const off = r.sign() * ((alongX ? roof.l : roof.w) / 2 - 2);
    const c = Math.cos(roof.yaw);
    const s = Math.sin(roof.yaw);
    const [ox, oz] = alongX ? [0, off] : [off, 0];
    block.extras.push({
      s: BOX, x: roof.x + ox * c + oz * s, y: roof.y + roof.h + 2.4, z: roof.z - ox * s + oz * c,
      w: alongX ? w : 1.2, h, l: alongX ? 1.2 : w, yaw: roof.yaw, style: STYLE.plain, lit: 0, warm: 0.3, seed: r.next(),
      board: { w, h, yaw: roof.yaw + (alongX ? 0 : Math.PI / 2) + (off < 0 ? Math.PI : 0) },
    });
  }
}

/** Sign gantries over the avenues on this block's low-x and low-z sides. They stay below 30 m. */
function gantries(seed, r, block, sides) {
  sides.forEach((road, axis) => {
    if (axis === 1 && road.major) return; // the maglev runs here
    for (let n = r.int(0, 2); n > 0; n--) {
      const [lo, hi] = axis ? [block.x0, block.x1] : [block.z0, block.z1];
      const s = r.range(lo + 60, hi - 60);
      if (roadsNear(seed, axis, road.c, 60).some((e) => Math.abs(e.across(s) - road.c) < road.half + ROADS.half + 12)) continue;
      if (roadsNear(seed, 1 - axis, s, 60).some((e) => Math.abs(e.across(road.c) - s) < ROADS.half + 20)) continue;
      const y = r.range(15, 22);
      const steel = look(r, STYLE.plain, 0);
      const at = (u, base, du, h, dv, e) => block.extras.push({ s: BOX, y: base, h, yaw: 0, ...steel, ...(axis ? { x: s, z: road.c + u, w: dv, l: du } : { x: road.c + u, z: s, w: du, l: dv }), ...e });
      for (const k of [-1, 1]) at(k * (road.half + 1.5), 0, 1.8, y + 3, 1.8);
      at(0, y, road.half * 2 + 5, 2.4, 2.2, { gantry: axis });
    }
  });
}

/** The maglev's beam, down the middle of every main avenue that runs along x. */
export const RAIL = 17.4;
function rails(block, road) {
  const flat = { s: BOX, yaw: 0, style: STYLE.plain, lit: 0, warm: 0.2, seed: 0.6 };
  block.extras.push({ ...flat, x: (block.x0 + block.x1) / 2, y: RAIL - 1.8, z: road.c, w: block.x1 - block.x0, h: 1.8, l: 2.6, rail: true });
  const n = 7;
  for (let k = 0; k < n; k++) block.extras.push({ ...flat, x: block.x0 + ((k + 0.5) / n) * (block.x1 - block.x0), y: 0, z: road.c, w: 1.6, h: RAIL - 1.8, l: 2.4 });
}

/** Expressway deck and pillars, as short straight pieces, wherever they cross this block. */
function decks(seed, block) {
  const STEP = 32;
  for (const axis of [0, 1]) {
    const [s0, s1, v0, v1] = axis ? [block.x0, block.x1, block.z0, block.z1] : [block.z0, block.z1, block.x0, block.x1];
    for (const road of roadsNear(seed, axis, (v0 + v1) / 2, 200)) {
      for (let n = Math.ceil(s0 / STEP); n * STEP < s1; n++) {
        const s = (n + 0.5) * STEP;
        const c = road.across(s);
        if (c < v0 || c >= v1) continue;
        const slope = (road.across(s + STEP / 2) - road.across(s - STEP / 2)) / STEP;
        const y = road.height(s);
        const len = STEP * Math.hypot(1, slope) + 1.5;
        const flat = { style: STYLE.plain, lit: 0, warm: 0.4, seed: 0.3 };
        block.extras.push(axis
          ? { s: BOX, x: s, y: y - 2.6, z: c, w: len, h: 2.7, l: ROADS.half * 2, yaw: -Math.atan(slope), ...flat, deck: true, road, n }
          : { s: BOX, x: c, y: y - 2.6, z: s, w: ROADS.half * 2, h: 2.7, l: len, yaw: Math.atan(slope), ...flat, deck: true, road, n });
        if (n % 2 === 0) block.extras.push({ s: BOX, x: axis ? s : c, y: 0, z: axis ? c : s, w: axis ? 4 : 7, h: y - 2.6, l: axis ? 7 : 4, yaw: 0, ...flat, style: STYLE.plant, pillar: true });
      }
    }
  }
}

/**
 * Signed distance from a point to a solid, and which way is out.
 * @param out receives nx, ny, nz
 */
export function distanceTo(m, x, y, z, out) {
  const dx = x - m.x;
  const dz = z - m.z;
  const c = m.yaw ? Math.cos(m.yaw) : 1;
  const s = m.yaw ? Math.sin(m.yaw) : 0;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const dy = y - m.y - m.h / 2;
  const qy = Math.abs(dy) - m.h / 2;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let d;
  if (m.s === DRUM) {
    const r = Math.hypot(lx, lz) || 1e-6;
    const qr = r - m.w / 2;
    if (qr > 0 && qy > 0) { d = Math.hypot(qr, qy); nx = (lx / r) * (qr / d); nz = (lz / r) * (qr / d); ny = Math.sign(dy) * (qy / d); }
    else if (qr > qy) { d = qr; nx = lx / r; nz = lz / r; }
    else { d = qy; ny = Math.sign(dy) || 1; }
  } else {
    const k = m.s === WEDGE ? lerp(1, TAPER, clamp((y - m.y) / m.h, 0, 1)) : 1;
    const qx = Math.abs(lx) - (m.w / 2) * k;
    const qz = Math.abs(lz) - (m.l / 2) * k;
    if (Math.max(qx, qy, qz) > 0) {
      const [ex, ey, ez] = [Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)];
      d = Math.hypot(ex, ey, ez);
      nx = (Math.sign(lx) * ex) / d;
      ny = (Math.sign(dy) * ey) / d;
      nz = (Math.sign(lz) * ez) / d;
    } else if (qx > qy && qx > qz) { d = qx; nx = Math.sign(lx) || 1; }
    else if (qz > qy) { d = qz; nz = Math.sign(lz) || 1; }
    else { d = qy; ny = Math.sign(dy) || 1; }
  }
  if (out) {
    out.nx = nx * c + nz * s;
    out.ny = ny;
    out.nz = -nx * s + nz * c;
  }
  return d;
}

/** The plan with a memory, and the questions the game asks of it. */
export class City {
  constructor(seed) {
    this.seed = seed;
    this.blocks = new Map();
    this.near = { x: NaN, z: NaN, r: 0, list: [] };
  }

  block(i, j) {
    const key = `${i},${j}`;
    let b = this.blocks.get(key);
    if (b) return b;
    b = planBlock(this.seed, i, j);
    b.solids = [...b.lots.flatMap((l) => l.masses), ...b.extras];
    if (this.blocks.size > 260) this.blocks.delete(this.blocks.keys().next().value);
    this.blocks.set(key, b);
    return b;
  }

  /** Solids within reach of a point on the map. Remembered until you move 40 m. */
  around(x, z, n = this.near, reach = 90) {
    if (Math.abs(x - n.x) < 40 && Math.abs(z - n.z) < 40) return n.list;
    const i0 = blockIndex(this.seed, 0, x);
    const j0 = blockIndex(this.seed, 1, z);
    const list = [];
    for (let i = i0 - 2; i <= i0 + 2; i++) {
      for (let j = j0 - 2; j <= j0 + 2; j++) {
        for (const m of this.block(i, j).solids) {
          const r = m.s === DRUM ? m.w / 2 : Math.hypot(m.w, m.l) / 2;
          if (Math.hypot(m.x - x, m.z - z) < r + reach) list.push(m);
        }
      }
    }
    Object.assign(n, { x, z, list });
    return list;
  }

  /** Distance to the nearest solid or the street; `out` gets the way out and what it was. */
  distance(x, y, z, out = {}, list = this.around(x, z)) {
    let best = y;
    let hit = null;
    const n = {};
    out.nx = 0; out.ny = 1; out.nz = 0;
    for (const m of list) {
      if (y - m.y - m.h > best || m.y - y > best) continue;
      const d = distanceTo(m, x, y, z, n);
      if (d < best) {
        best = d;
        hit = m;
        out.nx = n.nx; out.ny = n.ny; out.nz = n.nz;
      }
    }
    out.mass = hit;
    return best;
  }

  /** Whether a straight line from a point runs clear for `far` metres. Coarse, for lighting. */
  clear(x, y, z, dx, dy, dz, far = 900) {
    for (let s = 24; s < far; s += 30) {
      const [px, py, pz] = [x + dx * s, y + dy * s, z + dz * s];
      const b = this.block(blockIndex(this.seed, 0, px), blockIndex(this.seed, 1, pz));
      for (const m of b.solids) if (py > m.y && py < m.y + m.h && distanceTo(m, px, py, pz) < 0) return false;
    }
    return true;
  }

  /** Highest solid over a spot. */
  roof(x, z) {
    let top = 0;
    for (const m of this.around(x, z)) if (m.y + m.h > top && distanceTo(m, x, m.y + m.h / 2, z) < 0) top = m.y + m.h;
    return top;
  }
}
