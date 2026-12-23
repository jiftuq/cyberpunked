import test from 'node:test';
import assert from 'node:assert/strict';
import { avenue } from '../src/plan.js';
import { Run, HULL } from '../src/rules.js';
import { vehiclesNear, along, CARS, LANES, LOOP } from '../src/traffic.js';

const STILL = { x: 0, y: 0, boost: false, brake: false };

test('three head-on hits lose the ship, and you are back in clear air', () => {
  const seen = [];
  const run = new Run(6, (e) => seen.push(e));
  for (let t = 0; t < 90 && !run.dead; t += 1 / 60) {
    if (run.safe <= 0) run.flight.swing = null;
    run.heal = 0;
    run.step({ ...STILL, x: Math.sin(t) * 0.7, y: -0.4, boost: true }, 1 / 60);
  }
  assert.ok(run.dead);
  assert.equal(seen.filter((e) => e === 'hit').length, HULL);
  run.respawn();
  assert.equal(run.hull, HULL);
  assert.ok(run.city.distance(run.flight.x, run.flight.y, run.flight.z) >= 14);
});

test('courier work: pick up, deliver, streak, and running late', () => {
  const seen = [];
  const run = new Run(12, (e) => seen.push(e));
  const jump = (to) => { Object.assign(run.flight, { x: to.x, y: to.y, z: to.z }); run.step(STILL, 1 / 60); };
  assert.equal(run.offers.length, 3);
  jump(run.offers[1]);
  assert.ok(run.job && run.job.left > 15);
  const { to } = run.job;
  assert.ok(Math.hypot(to.x - run.flight.x, to.z - run.flight.z) > 350);
  jump(to);
  assert.equal(run.delivered, 1);
  assert.equal(run.multiplier, 2);
  assert.ok(run.credits > 0);
  jump(run.offers[0]);
  run.job.left = 0.001;
  run.step(STILL, 1 / 60);
  assert.equal(run.streak, 0);
  assert.ok(seen.includes('late'));
});

test('every pick-up and drop-off hangs in open air', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const run = new Run(seed);
    for (let k = 0; k < 6; k++) {
      for (const o of run.offers) assert.ok(run.city.distance(o.x, o.y, o.z) > 14, `offer ${seed}:${k} at ${o.x | 0},${o.y},${o.z | 0}`);
      Object.assign(run.flight, run.offers[k % 3], { swing: null });
      run.step(STILL, 1 / 240);
      if (!run.job) continue;
      assert.ok(run.city.distance(run.job.to.x, run.job.to.y, run.job.to.z) > 14, `drop ${seed}:${k}`);
      Object.assign(run.flight, run.job.to);
      run.step(STILL, 1 / 240);
    }
  }
});

test('traffic is where it should be, and hurts', () => {
  const car = CARS.find((c) => c.lane.sky && c.lane.axis === 0);
  assert.ok(Math.abs(along(car, 3, 5000) - 5000) <= LOOP / 2);
  let found = null;
  const run = new Run(4);
  vehiclesNear(4, 0, 0, 108, 0, 400, (c) => { if (c.y > 100 && Math.abs(c.x) < 40 && c.yaw === 0) found = { ...c }; });
  assert.ok(found, 'cars over the first avenue');
  Object.assign(run.flight, { x: found.x, y: found.y, z: found.z, speed: 40 });
  run.step(STILL, 1 / 240);
  assert.equal(run.hull, HULL - 1);
  assert.equal(new Set(LANES.map((l) => `${l.axis}${l.o}${l.y}`)).size, LANES.length);
});
