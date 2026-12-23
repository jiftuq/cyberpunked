import test from 'node:test';
import assert from 'node:assert/strict';
import { newFlight, stepFlight, onShip, startDash, SPEED, CEILING } from '../src/flight.js';

const STILL = { x: 0, y: 0, boost: false, brake: false };
const fly = (f, input, seconds, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) stepFlight(f, { ...STILL, ...input }, dt); return f; };

test('you can go anywhere: turn round, climb out, dive back, stop short', () => {
  const f = newFlight(0, 100, 0);
  fly(f, { x: 1 }, 3);
  assert.ok(f.x > 60, 'turned right');
  fly(f, {}, 1);
  const g = newFlight(0, 100, 0);
  fly(g, { y: 1 }, 9);
  assert.ok(g.y > 700, `climbed to ${g.y}`);
  fly(g, { y: -1 }, 5);
  assert.ok(g.y < 700);
  const h = fly(newFlight(0, 100, 0), { y: 1, boost: true }, 60);
  assert.ok(h.y > 2000 && h.y < CEILING + 200, `ceiling ${h.y}`);
  const s = fly(newFlight(0, 100, 0), { brake: true }, 4);
  assert.ok(s.speed < SPEED.slow + 4);
  // Braking turns inside a street corner.
  const r0 = s.x;
  fly(s, { x: 1, brake: true }, Math.PI / 1.6);
  assert.ok(Math.abs(s.x - r0) < 40);
});

test('onShip: a bank lifts one wing and drops the other', () => {
  const f = { roll: -Math.PI / 2, pitch: 0, yaw: 0 };
  const w = onShip(f, 5, 0, 0, {});
  assert.ok(Math.abs(w.x) < 1e-9 && Math.abs(w.y + 5) < 1e-9);
  const nose = onShip({ roll: 0, pitch: 0.5, yaw: 0 }, 0, 0, -5, {});
  assert.ok(nose.y > 2 && nose.z < 0);
});

test('a barrel roll shifts the ship sideways and rights it', () => {
  const f = newFlight(0, 100, 0);
  assert.ok(startDash(f, 1));
  assert.ok(!startDash(f, -1));
  fly(f, {}, 1);
  assert.ok(f.x > 14 && Math.abs(f.roll) < 0.01);
});
