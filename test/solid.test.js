import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEED } from '../src/flight.js';
import { Run, HULL } from '../src/rules.js';

const STILL = { x: 0, y: 0, boost: false, brake: false };

test('nothing solid can be flown through, at any frame rate', () => {
  for (const dt of [1 / 144, 1 / 60, 1 / 20]) {
    for (let k = 0; k < 40; k++) {
      const run = new Run(6);
      Object.assign(run.flight, { x: 0, y: 30 + k * 4, z: -200, yaw: 0.4 + k * 0.15, speed: SPEED.boost });
      while (run.city.distance(run.flight.x, run.flight.y, run.flight.z) < 9) run.flight.y += 5;
      run.charge = 1;
      for (let t = 0; t < 7; t += dt) {
        run.hull = HULL;
        run.step({ ...STILL, y: -0.1, boost: true }, dt);
        const d = run.city.distance(run.flight.x, run.flight.y, run.flight.z);
        assert.ok(d > -1.2, `${d} deep in ${JSON.stringify(run.city.near.list.length)} at dt ${dt}, k ${k}`);
        assert.ok(run.flight.y > 0);
      }
    }
  }
});
