import test from 'node:test';
import assert from 'node:assert/strict';
import { planBlock, avenue, blockIndex, distanceTo, landmark, expressway, riverDistance, PITCH, PERIOD, ROADS, BOX, DRUM, WEDGE } from '../src/plan.js';
import { RING } from '../src/rules.js';
import { LOOP, TRAIN, SHIP } from '../src/traffic.js';

test('the same seed always builds the same block', () => {
  assert.deepEqual(planBlock(9, 3, -4), planBlock(9, 3, -4));
  assert.notDeepEqual(planBlock(9, 3, -4).lots, planBlock(10, 3, -4).lots);
});

test('blocks are dense, and the city runs on in every direction', () => {
  for (const [ci, cj] of [[0, 0], [400, 0], [-400, 90], [7, 1000], [-3, -1000]]) {
    let lots = 0;
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) lots += planBlock(5, ci + i, cj + j).lots.length;
    assert.ok(lots > 36 * 9, `${lots} buildings near ${ci},${cj}`);
  }
});

test('blockIndex agrees with the avenues', () => {
  for (let v = -9000; v < 9000; v += 37) {
    const i = blockIndex(3, 0, v);
    assert.ok(avenue(3, 0, i).c <= v && v < avenue(3, 0, i + 1).c);
  }
});

test('buildings keep off the avenues, the expressways and the river', () => {
  for (const seed of [1, 2, 3]) {
    for (let i = -8; i < 8; i++) {
      for (let j = -12; j < 6; j++) {
        const b = planBlock(seed, i, j);
        for (const lot of b.lots) {
          for (const m of lot.masses) {
            if (lot.kind === 'disc' && m.y > 200) continue;
            const c = Math.abs(Math.cos(m.yaw));
            const s = Math.abs(Math.sin(m.yaw));
            const hw = m.s === DRUM ? m.w / 2 : (m.w * c + m.l * s) / 2;
            const hl = m.s === DRUM ? m.w / 2 : (m.w * s + m.l * c) / 2;
            assert.ok(m.x - hw >= b.x0 + b.halves[0] - 0.01 && m.x + hw <= b.x1 - b.halves[1] + 0.01, `${lot.kind} on avenue at ${seed}:${i},${j}`);
            assert.ok(m.z - hl >= b.z0 + b.halves[2] - 0.01 && m.z + hl <= b.z1 - b.halves[3] + 0.01, `${lot.kind} on avenue at ${seed}:${i},${j}`);
            if (!lot.giant) assert.ok(riverDistance(m.x, m.z) > -4, 'in the river');
          }
        }
        if (b.lots[0]?.giant) continue;
        for (const e of b.extras.filter((q) => q.deck)) {
          for (const m of b.lots.flatMap((l) => l.masses)) {
            if (m.y + m.h < e.y) continue;
            assert.ok(distanceTo(m, e.x, e.y + 3, e.z) > 6, `building through the expressway at ${seed}:${i},${j}`);
          }
        }
      }
    }
  }
});

test('patterns repeat on the drawing period', () => {
  const r = expressway(4, 0, 2);
  assert.ok(Math.abs(r.across(100) - r.across(100 + PERIOD)) < 1e-6);
  assert.ok(Math.abs(riverDistance(50, 80) - riverDistance(50 + PERIOD, 80 - PERIOD)) < 1e-6);
  for (const n of [LOOP, TRAIN.loop, SHIP.tile]) assert.equal(PERIOD % n, 0);
});

test('distance to solids: outside, inside, turned and tapered', () => {
  const o = {};
  const box = { s: BOX, x: 0, y: 0, z: 0, w: 10, h: 20, l: 30, yaw: 0 };
  assert.equal(distanceTo(box, 9, 10, 0, o), 4);
  assert.deepEqual([o.nx, o.ny, o.nz], [1, 0, 0]);
  assert.equal(distanceTo(box, 4, 10, 0, o), -1);
  assert.equal(distanceTo(box, 0, 25, 0, o), 5);
  assert.ok(Math.abs(distanceTo({ ...box, yaw: Math.PI / 2 }, 19, 10, 0, o) - 4) < 1e-9);
  assert.ok(o.nx > 0.999);
  assert.equal(distanceTo({ s: DRUM, x: 0, y: 0, z: 0, w: 10, h: 20, l: 10, yaw: 0 }, 8, 10, 0, o), 3);
  assert.equal(distanceTo({ ...box, s: WEDGE }, 6, 20, 0, o), 3.5);
});

test('landmarks: one per tract, the disc first', () => {
  assert.equal(landmark(3, 0, -5).kind, 'disc');
  const home = landmark(3, 0, -5);
  assert.ok(home.x > 0 && home.x < PITCH && home.z < -1000);
  assert.ok(RING > 10 && ROADS.half > 10);
});
