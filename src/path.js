/**
 * The flight corridor. Everything in the game is placed in "track space":
 *   d  distance flown along the corridor
 *   x  metres right of the centre line
 *   y  metres above the centre line
 * The centre line is a fixed function of d, so the city, the obstacles and the
 * tests all agree on where things are without sharing any state.
 */
import { smoothstep } from './rng.js';

const TAU_X = [[88, 470, 0], [44, 233, 1.3]];
const TAU_Y = [[15, 390, 0.5], [7, 171, 0]];

const wave = (terms, d) => terms.reduce((s, [a, l, p]) => s + a * Math.sin(d / l + p), 0);
const slope = (terms, d) => terms.reduce((s, [a, l, p]) => s + (a / l) * Math.cos(d / l + p), 0);

export const pathX = (d) => wave(TAU_X, d);
export const pathY = (d) => wave(TAU_Y, d);
export const pathDX = (d) => slope(TAU_X, d);
export const pathDY = (d) => slope(TAU_Y, d);

/** Metres of real travel per unit of d. */
export const stretch = (d) => Math.hypot(1, pathDX(d), pathDY(d));

/** Heading as a rotation about +Y, for objects whose front is -Z. */
export const yawAt = (d) => -Math.atan(pathDX(d));
export const pitchAt = (d) => Math.atan(pathDY(d) / Math.hypot(1, pathDX(d)));

/** Track space to world space. `out` is anything with x, y and z. */
export function toWorld(d, x, y, out) {
  const s = pathDX(d);
  const n = Math.hypot(1, s);
  out.x = pathX(d) + x / n;
  out.y = pathY(d) + y;
  out.z = -d + (x * s) / n;
  return out;
}

const CYCLE = 2600;
export const WIDE = 60;
export const NARROW = 28;

/** 0 on the open boulevard, 1 deep in a canyon. */
export function canyon(d) {
  const t = ((d % CYCLE) + CYCLE) % CYCLE;
  return smoothstep(1250, 1480, t) - smoothstep(2250, 2500, t);
}

/** Distance from the centre line to the building fronts. */
export const halfWidth = (d) => WIDE + (NARROW - WIDE) * canyon(d);
