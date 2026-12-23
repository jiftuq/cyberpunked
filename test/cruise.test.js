import test from 'node:test';
import assert from 'node:assert/strict';
import { Run, cruise } from '../src/rules.js';

test('hands-off cruising never touches anything', () => {
  for (let seed = 1; seed <= 14; seed++) {
    let hits = 0;
    const run = new Run(seed, (e, d) => { if (e === 'hit' || e === 'scrape') { hits++; if (hits === 1) console.log(seed, e, d.cause, run.flight.x | 0, run.flight.y | 0, run.flight.z | 0, d.mass?.y); } });
    for (let t = 0; t < 100 * 60; t++) run.step(cruise(run), 1 / 60);
    assert.equal(hits, 0, `seed ${seed}`);
  }
});
