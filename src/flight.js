/** Ship handling: free flight in any direction. Pure numbers, so the game and the tests agree. */
import { clamp, damp, lerp, smoothstep } from './rng.js';

export const SPEED = { slow: 26, cruise: 92, boost: 235 };
export const CEILING = 2600;
export const FLOOR_Y = 3;
export const DASH_TIME = 0.55;
export const MAX_PITCH = 1.12;
const DASH_SPEED = 74;
/** Points on the ship that can touch things: [right, up, back, radius]. Wings bank out of the way. */
export const HULL_POINTS = [[0, 0, -4.6, 1.0], [0, 0, 0, 1.9], [0, 0, 3, 1.5], [-5.2, -0.4, 1.6, 0.7], [5.2, -0.4, 1.6, 0.7]];

export const newFlight = (x = 0, y = 80, z = 0, yaw = 0) => ({
  x, y, z, yaw, pitch: 0, roll: 0, speed: SPEED.cruise, turn: 0, climb: 0,
  dash: 0, dashDir: 0, vx: 0, vy: 0, vz: -SPEED.cruise, swing: null, travelled: 0,
});

/** Starts a barrel roll. Returns false if one is already under way. */
export function startDash(f, dir) {
  if (f.dash > 0) return false;
  f.dash = DASH_TIME;
  f.dashDir = Math.sign(dir) || 1;
  return true;
}

/** How fast the engines want to go. Thin air up high is quicker. */
export const wantedSpeed = (f, input) => (input.boost ? SPEED.boost : input.brake ? SPEED.slow : SPEED.cruise) * lerp(1, 1.75, smoothstep(260, 1000, f.y));

/**
 * @param f     flight state, changed in place. yaw 0 looks along -z and grows to the left
 * @param input { x, y } from -1 to 1 (right, up), boost, brake
 */
export function stepFlight(f, input, dt) {
  const ix = clamp(input.x, -1, 1);
  const iy = clamp(input.y, -1, 1);
  f.turn += (ix - f.turn) * damp(5.2, dt);
  f.climb += (iy - f.climb) * damp(4.6, dt);

  const want = wantedSpeed(f, input);
  f.speed += (want - f.speed) * damp(input.boost ? 2.2 : input.brake ? 2.6 : 1.3, dt);

  // Slower means tighter, so braking takes you round a street corner.
  const pace = clamp((f.speed - SPEED.slow) / (SPEED.boost - SPEED.slow), 0, 1);
  f.yaw -= f.turn * lerp(1.75, 0.82, Math.sqrt(pace)) * dt;
  const top = MAX_PITCH * (1 - smoothstep(CEILING - 500, CEILING, f.y));
  const pitch = clamp(f.climb * MAX_PITCH, -MAX_PITCH, top);
  f.pitch += (pitch - f.pitch) * damp(2.6, dt);
  if (f.y > CEILING && f.pitch > 0) f.pitch *= 1 - damp(4, dt);

  // After a knock the ship is carried round to a clear heading.
  if (f.swing) {
    const turn = Math.atan2(Math.sin(f.swing.yaw - f.yaw), Math.cos(f.swing.yaw - f.yaw));
    f.yaw += turn * damp(7, dt);
    f.pitch += (f.swing.pitch - f.pitch) * damp(7, dt);
    f.swing.left -= dt;
    if (f.swing.left <= 0) f.swing = null;
  }

  let side = 0;
  let spin = 0;
  if (f.dash > 0) {
    f.dash = Math.max(0, f.dash - dt);
    const t = 1 - f.dash / DASH_TIME;
    side = f.dashDir * DASH_SPEED * Math.sin(t * Math.PI);
    spin = -f.dashDir * Math.PI * 2 * t * t * (3 - 2 * t);
    if (f.dash === 0) spin = 0;
  }
  f.roll = -f.turn * 1.12 + spin;

  const cp = Math.cos(f.pitch);
  f.vx = -Math.sin(f.yaw) * cp * f.speed + Math.cos(f.yaw) * side;
  f.vy = Math.sin(f.pitch) * f.speed;
  f.vz = -Math.cos(f.yaw) * cp * f.speed - Math.sin(f.yaw) * side;
  f.x += f.vx * dt;
  f.y += f.vy * dt;
  f.z += f.vz * dt;
  f.travelled += f.speed * dt;
  return f;
}

/** Where a point fixed to the ship is in the world, relative to the ship. */
export function onShip(f, right, up, back, out) {
  const [cr, sr] = [Math.cos(f.roll), Math.sin(f.roll)];
  const [cp, sp] = [Math.cos(f.pitch), Math.sin(f.pitch)];
  const [cy, sy] = [Math.cos(f.yaw), Math.sin(f.yaw)];
  const x1 = right * cr - up * sr;
  const y1 = right * sr + up * cr;
  const y2 = y1 * cp - back * sp;
  const z2 = y1 * sp + back * cp;
  out.x = x1 * cy + z2 * sy;
  out.y = y2;
  out.z = -x1 * sy + z2 * cy;
  return out;
}
