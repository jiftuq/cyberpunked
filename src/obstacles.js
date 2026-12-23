/** Draws the course. Everything that can hurt you is edged in red light; everything worth having is teal. */
import * as THREE from 'three';
import { Batch } from './batch.js';
import { box, Site } from './city.js';
import { PAINTS } from './cars.js';
import { flareMaterial } from './materials.js';
import { obstacleD } from './course.js';
import { toWorld, yawAt, pitchAt } from './path.js';
import { makeRng } from './rng.js';

const RED = [5.2, 0.42, 0.16, -7];
const BEAM = [11, 0.75, 0.45, 0];
const TEAL = [0.35, 2.7, 2.5, 0];
const GREEN = [0.7, 3.4, 1.3, 0];

export function createObstacles(mats, atlas, carGeo, carMat) {
  const group = new THREE.Group();
  const boxes = new Batch(box, mats.building, 700, { aData: 4 });
  const signs = new Batch(new THREE.PlaneGeometry(1, 1), mats.sign, 900, { aRect: 4, aA: 4, aB: 3 });
  const glows = new Batch(box, mats.glow, 400, { aColor: 4 });
  const cars = new Batch(carGeo, carMat, 80, { aTint: 4 });
  const gems = new Batch(new THREE.OctahedronGeometry(1), mats.glow, 90, { aColor: 4 });
  const bars = new Batch(box, mats.glow, 12, { aColor: 4 });
  const flares = new Batch(new THREE.PlaneGeometry(1, 1), flareMaterial(), 260, { aColor: 4 });
  flares.mesh.renderOrder = 6;
  const fixed = [boxes, signs, glows];
  const moving = [cars, gems, bars, flares];
  for (const b of [...fixed, ...moving]) group.add(b.mesh);
  const origin = new THREE.Vector3();
  const p = {};

  /** A run of warning stripes; upright when `tall`. */
  const stripes = (site, x, y, z, length, tall = false, h = 1.5) => {
    const { rect } = atlas.cells.hazard[0];
    const n = Math.max(1, Math.round(length / 12));
    for (let i = 0; i < n; i++) {
      const o = ((i + 0.5) / n - 0.5) * length;
      site.put(signs, x + (tall ? 0 : o), y + (tall ? o : 0), z, length / n, h, 1, [...rect, 0.85, 0.42, 0.08, 0, 0, 0, 0], 0, 0, tall ? Math.PI / 2 : 0);
    }
  };

  const outline = (site, b, z, t = 0.6) => {
    for (const s of [-1, 1]) stripes(site, b.x, b.y + s * (b.hy - 1.2), z + 0.12, b.hx * 2);
    site.put(glows, b.x, b.y + b.hy, z, b.hx * 2, t, t, RED);
    site.put(glows, b.x, b.y - b.hy, z, b.hx * 2, t, t, RED);
  };

  const deck = (site, r, b, hz) => {
    const plain = [r.next(), 0, 0.4, 2];
    site.put(boxes, 0, b.y, 0, b.hx * 2, b.hy * 2 - 1, hz * 2 - 1.5, [r.next(), 0.75, 0.9, 1]);
    site.put(boxes, 0, b.y + b.hy - 0.3, 0, b.hx * 2, 0.7, hz * 2, plain);
    site.put(boxes, 0, b.y - b.hy + 0.3, 0, b.hx * 2, 0.7, hz * 2, plain);
    for (let x = -b.hx + 4; x < b.hx; x += 7.5) {
      site.put(boxes, x, b.y, hz - 0.3, 0.6, b.hy * 2, 0.6, plain);
      site.put(boxes, x + 3.75, b.y, hz - 0.3, 0.35, b.hy * 2.6, 0.35, plain, 0, 0, 0.9);
    }
    outline(site, b, hz + 0.1);
  };

  const sign = (site, r, cells, x, y, z, w, h, a, bb) => {
    const c = r.pick(cells);
    site.put(signs, x, y, z, w, h, 1, [...c.rect, ...a, r.next() * 0.88, ...bb]);
  };

  const draw = {
    bridge(site, r, o) {
      deck(site, r, o.boxes[0], o.hz);
      sign(site, r, atlas.cells.wide, r.range(-20, 20), o.boxes[0].y, o.hz + 0.6, 13, 3.2, [1, 0.55, 0.2], [0.5, 0.05, 0.02]);
    },
    slot(site, r, o) {
      for (const b of o.boxes) deck(site, r, b, o.hz);
    },
    pylon(site, r, o) {
      const b = o.boxes[0];
      site.put(boxes, b.x, -30, 0, b.hx * 2 - 1, 220, o.hz * 2 - 1, [r.next(), 0.35, 0.7, 0]);
      const plain = [r.next(), 0, 0.5, 2];
      for (let y = -84; y < 80; y += 11) site.put(boxes, b.x, y, 0, b.hx * 2, 1.4, o.hz * 2, plain);
      for (const s of [-1, 1]) {
        site.put(glows, b.x + s * b.hx, 0, o.hz + 0.1, 0.6, 150, 0.6, RED);
        stripes(site, b.x + s * (b.hx - 1.3), 0, o.hz + 0.25, 150, true);
      }
      sign(site, r, atlas.cells.tall, b.x, r.range(-6, 14), o.hz + 0.6, 6.5, 26, [1, 0.5, 0.18], [0.55, 0.05, 0.02]);
    },
    blade(site, r, o) {
      const b = o.boxes[0];
      const plain = [r.next(), 0, 0.5, 2];
      site.put(boxes, b.x, b.y, 0, b.hx * 2, b.hy * 2, 2.4, plain);
      const wide = b.hx / b.hy > 2.1;
      sign(site, r, wide ? atlas.cells.wide : atlas.cells.board, b.x, b.y, 1.35, b.hx * 2 - 5, b.hy * 2 - 5, ...r.pick([[[1.0, 0.5, 0.16], [0.42, 0.05, 0.02]], [[0.30, 0.8, 0.9], [0.03, 0.17, 0.24]], [[1.0, 0.22, 0.45], [0.30, 0.03, 0.12]]]));
      outline(site, b, 1.5, 0.7);
      site.put(glows, b.x - o.side * b.hx, b.y, 1.5, 0.9, b.hy * 2, 0.9, RED);
      stripes(site, b.x - o.side * (b.hx - 1.2), b.y, 1.64, b.hy * 2, true);
      for (const k of [-0.6, 0.6]) site.put(boxes, b.x + o.side * 8, b.y + b.hy * k, -1.8, b.hx * 2, 1.2, 1.2, plain);
    },
    laser(site, r, o) {
      const plain = [r.next(), 0, 0.3, 2];
      for (const b of o.boxes) {
        const ends = o.vertical ? [[b.x, b.y - b.hy], [b.x, b.y + b.hy]] : [[-b.hx, b.y], [b.hx, b.y]];
        site.put(glows, b.x, b.y, 0, o.vertical ? 0.42 : b.hx * 2, o.vertical ? b.hy * 2 : 0.42, 0.42, BEAM);
        for (const [x, y] of ends) {
          site.put(boxes, x, y, 0, 4.5, 4.5, 6, plain);
          site.put(glows, x, y, 3.1, 1.6, 1.6, 0.4, [6, 0.5, 0.2, 14]);
        }
      }
    },
    traffic() {},
  };

  return {
    group,
    /** Call when the course gained or lost obstacles. */
    rebuild(course, d) {
      toWorld(d, 0, 0, origin);
      for (const b of fixed) b.reset();
      for (const o of course.obstacles) {
        if (o.d - d > 1500) break;
        draw[o.kind](new Site(o.d, 0, origin), makeRng(o.id * 7919 + 13), o);
      }
      for (const b of fixed) b.commit();
      group.position.copy(origin);
    },
    update(course, playerD, time) {
      for (const b of moving) b.reset();
      for (const o of course.obstacles) {
        if (o.kind !== 'traffic' || o.d - playerD > 1300) continue;
        const base = obstacleD(o, playerD);
        for (const b of o.boxes) {
          const d = base + b.dz;
          toWorld(d, b.x, b.y, p);
          const x = p.x - origin.x;
          const y = p.y - origin.y;
          const z = p.z - origin.z;
          const sway = Math.sin(time * 1.7 + b.x) * 0.05;
          cars.add(x, y, z, 1, 1, 1, yawAt(d) + (o.oncoming ? Math.PI : 0), [...PAINTS[(b.look + o.id) % PAINTS.length], 1.25], pitchAt(d) * (o.oncoming ? -1 : 1), sway);
          const front = 5.6;
          for (const s of [-1.5, 1.5]) flares.add(x + s, y + 0.1, z + front, 1, 1, 1, 0, o.oncoming ? [2.6, 2.0, 1.2, 6.5] : [2.6, 0.22, 0.08, 4.5]);
        }
      }
      for (const c of course.pickups) {
        if (c.taken || c.d - playerD > 900) continue;
        toWorld(c.d, c.x, c.y + Math.sin(time * 3 + c.d * 0.1) * 0.25, p);
        const x = p.x - origin.x;
        const y = p.y - origin.y;
        const z = p.z - origin.z;
        const spin = time * 2.4 + c.d * 0.05;
        if (c.kind === 'repair') {
          bars.add(x, y, z, 3.4, 1.1, 1.1, spin, GREEN);
          bars.add(x, y, z, 1.1, 3.4, 1.1, spin, GREEN);
          flares.add(x, y, z, 1, 1, 1, 0, [0.35, 1.5, 0.6, 11]);
        } else {
          gems.add(x, y, z, 0.75, 1.15, 0.75, spin, TEAL);
          flares.add(x, y, z, 1, 1, 1, 0, [0.10, 0.75, 0.70, 6]);
        }
      }
      for (const b of moving) b.commit();
    },
  };
}
