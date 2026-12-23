import test from 'node:test';
import assert from 'node:assert/strict';
import { pathX, pathY, pathDX, pathDY, halfWidth, toWorld, NARROW, WIDE, canyon } from '../src/path.js';
import { Course, autopilot, clearance, obstacleD } from '../src/course.js';
import { FLY, SHIP, newFlight, stepFlight, startDash, sideLimit } from '../src/flight.js';
import { Run, HULL } from '../src/rules.js';

const DT = 1 / 60;

test('path slopes match the path', () => {
  for (let d = 0; d < 9000; d += 37) {
    assert.ok(Math.abs((pathX(d + 0.01) - pathX(d - 0.01)) / 0.02 - pathDX(d)) < 1e-4);
    assert.ok(Math.abs((pathY(d + 0.01) - pathY(d - 0.01)) / 0.02 - pathDY(d)) < 1e-4);
  }
});

test('track offsets are square to the corridor and keep their length', () => {
  for (let d = 0; d < 5000; d += 91) {
    const a = toWorld(d, 0, 0, {});
    const b = toWorld(d, 25, 0, {});
    const off = [b.x - a.x, b.z - a.z];
    assert.ok(Math.abs(Math.hypot(...off) - 25) < 1e-9);
    assert.ok(Math.abs(off[0] * pathDX(d) - off[1]) < 1e-9);
  }
});

test('corridor has both boulevards and canyons, and never jumps', () => {
  const widths = [];
  for (let d = 0; d < 8000; d += 5) {
    widths.push(halfWidth(d));
    assert.ok(Math.abs(halfWidth(d + 1) - halfWidth(d)) < 0.5);
    assert.ok(canyon(d) >= 0 && canyon(d) <= 1);
  }
  assert.equal(Math.min(...widths), NARROW);
  assert.equal(Math.max(...widths), WIDE);
});

test('every obstacle leaves an opening inside the flight box', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const c = new Course(seed);
    c.extend(30000);
    assert.ok(c.obstacles.length > 80, `seed ${seed} made only ${c.obstacles.length}`);
    for (const o of c.obstacles) {
      assert.ok(Math.abs(o.gap.x) <= sideLimit(o.d) && o.gap.y >= FLY.yMin && o.gap.y <= FLY.yMax);
      for (const b of o.boxes) assert.ok(clearance(b, o.gap.x, o.gap.y) > 0, `${o.kind} blocks its own gap`);
    }
  }
});

test('every kind of obstacle turns up', () => {
  const c = new Course(7);
  c.extend(40000);
  const kinds = new Set(c.obstacles.map((o) => o.kind));
  assert.deepEqual([...kinds].sort(), ['blade', 'bridge', 'laser', 'pylon', 'slot', 'traffic']);
});

test('the same seed lays the same course', () => {
  const a = new Course(99);
  const b = new Course(99);
  a.extend(9000);
  for (let d = 1000; d <= 9000; d += 500) b.extend(d);
  assert.deepEqual(a.obstacles, b.obstacles);
  assert.deepEqual(a.pickups, b.pickups);
});

test('traffic meets the player where it was planned', () => {
  const c = new Course(3);
  c.extend(20000);
  for (const o of c.obstacles.filter((v) => v.kind === 'traffic')) {
    assert.equal(obstacleD(o, o.d), o.d);
    // Oncoming cars start further out; slower ones ahead start closer.
    assert.equal(obstacleD(o, o.d - 300) > o.d, o.oncoming);
    assert.ok(obstacleD(o, o.d - 300) > o.d - 300);
  }
});

test('a pilot limited to the real controls can fly 30 km untouched on any seed', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const hits = [];
    const run = new Run(seed, (e, v) => e === 'hit' && hits.push(`${v.cause}@${Math.round(run.flight.d)}`));
    while (run.flight.d < 30000 && !run.dead) {
      run.step(autopilot(run.flight, run.course), DT);
      run.course.trim(run.flight.d - 80);
    }
    assert.deepEqual(hits, [], `seed ${seed}`);
    assert.ok(run.cells > 50);
  }
});

test('flying blind ends the run', () => {
  let died = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const run = new Run(seed);
    for (let t = 0; t < 400 && !run.dead; t += DT) run.step({ x: 0, y: 0, boost: false }, DT);
    died += run.dead;
    assert.ok(run.hull >= 0 && run.hull <= HULL);
  }
  assert.ok(died >= 9, `only ${died} of 10 ended`);
});

test('low frame rates do not let the ship tunnel through', () => {
  const run = new Run(1);
  run.course.obstacles = [{ id: 0, kind: 'laser', d: 100, hz: 0.5, drift: 0, boxes: [{ x: 0, y: 0, hx: 90, hy: 0.35 }], gap: { x: 0, y: 20 } }];
  while (run.flight.d < 130) run.step({ x: 0, y: 0 }, 1 / 8);
  assert.equal(run.hull, HULL - 1);
});

test('a roll slips a laser but not a bridge', () => {
  for (const [kind, hull] of [['laser', HULL], ['bridge', HULL - 1]]) {
    const run = new Run(1);
    run.course.obstacles = [{ id: 0, kind, d: 100, hz: 0.5, drift: 0, boxes: [{ x: 0, y: 0, hx: 90, hy: 0.35 }], gap: { x: 0, y: 20 } }];
    while (run.flight.d < 90) run.step({ x: 0, y: 0 }, DT);
    assert.ok(run.dash(1));
    while (run.flight.d < 115) run.step({ x: 0, y: 0 }, DT);
    assert.equal(run.hull, hull, kind);
  }
});

test('a close pass raises the combo, and it runs out', () => {
  const run = new Run(1);
  run.course.obstacles = [{ id: 0, kind: 'bridge', d: 100, hz: 2, drift: 0, boxes: [{ x: 0, y: -SHIP.hy - 4, hx: 90, hy: 2 }], gap: { x: 0, y: 5 } }];
  run.course.pickups = [];
  run.course.next = 1e9;
  while (run.flight.d < 130) run.step({ x: 0, y: 0 }, DT);
  assert.equal(run.near, 1);
  assert.equal(run.combo, 2);
  for (let t = 0; t < 8; t += DT) run.step({ x: 0, y: 0 }, DT);
  assert.equal(run.combo, 1);
});

test('the ship stays inside the corridor, even mid-roll', () => {
  const f = newFlight(1500);
  for (let i = 0; i < 2000; i++) {
    if (i % 60 === 0) startDash(f, 1);
    stepFlight(f, { x: 1, y: 1 }, DT);
    assert.ok(Math.abs(f.x) <= sideLimit(f.d) + 1e-9 && f.y <= FLY.yMax);
  }
});
