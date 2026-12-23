/** Ship handling. Pure numbers, so it runs the same in the game and in the tests. */
import { halfWidth } from './path.js';
import { clamp, damp } from './rng.js';

/** Half extents of the hit box. Smaller than the model, so close calls go your way. */
export const SHIP = { hx: 4.6, hy: 1.4, hz: 3.6 };
export const FLY = { yMin: -24, yMax: 28, wall: 7.5 };
export const LATERAL = 46;
export const VERTICAL = 36;
export const BOOST = 1.45;
export const DASH_TIME = 0.42;
const DASH_SPEED = 62;

export const cruiseSpeed = (d) => 88 + 70 * (1 - Math.exp(-Math.max(d, 0) / 14000));
export const sideLimit = (d) => halfWidth(d) - FLY.wall;

export const newFlight = (d = 0) => ({
  d, x: 0, y: 0, vx: 0, vy: 0, speed: cruiseSpeed(d), dash: 0, dashDir: 0, scraping: 0,
});

/** Starts a barrel roll. Returns false if one is already under way. */
export function startDash(f, dir) {
  if (f.dash > 0) return false;
  f.dash = DASH_TIME;
  f.dashDir = Math.sign(dir) || 1;
  return true;
}

/**
 * @param f     flight state, changed in place
 * @param input { x, y } from -1 to 1, and boost
 */
export function stepFlight(f, input, dt) {
  const ix = clamp(input.x, -1, 1);
  const iy = clamp(input.y, -1, 1);
  const grip = damp(6.5, dt);
  f.vx += (ix * LATERAL - f.vx) * grip;
  f.vy += (iy * VERTICAL - f.vy) * grip;

  let vx = f.vx;
  if (f.dash > 0) {
    f.dash = Math.max(0, f.dash - dt);
    vx += f.dashDir * DASH_SPEED * Math.sin((f.dash / DASH_TIME) * Math.PI);
  }

  const target = cruiseSpeed(f.d) * (input.boost ? BOOST : 1);
  f.speed += (target - f.speed) * damp(input.boost ? 3.2 : 1.8, dt);
  f.d += f.speed * dt;
  f.x += vx * dt;
  f.y += f.vy * dt;

  const lim = sideLimit(f.d);
  f.scraping = 0;
  if (Math.abs(f.x) > lim) {
    f.scraping = Math.sign(f.x);
    f.x = lim * f.scraping;
    if (f.vx * f.scraping > 0) f.vx = 0;
  }
  if (f.y < FLY.yMin || f.y > FLY.yMax) {
    f.y = clamp(f.y, FLY.yMin, FLY.yMax);
    f.vy = 0;
  }
  return f;
}
