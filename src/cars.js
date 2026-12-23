/** Hover cars: one low-poly shape, used on the highway, in the sky lanes, and in your way. */
import * as THREE from 'three';
import { Batch } from './batch.js';
import { carMaterial, flareMaterial } from './materials.js';
import { ROAD } from './city.js';
import { toWorld, yawAt, pitchAt, halfWidth } from './path.js';
import { makeRng } from './rng.js';

/** Front at -Z. About 5.4 wide, 3 tall, 11 long. */
export function carGeometry() {
  const pos = [];
  const color = [];
  const lamp = [];
  const paint = (g, c, l = [0, 0, 0]) => {
    const n = g.toNonIndexed();
    n.computeVertexNormals();
    pos.push(...n.attributes.position.array);
    for (let i = 0; i < n.attributes.position.count; i++) { color.push(...c); lamp.push(...l); }
  };
  const wedge = (w, h, l, top, tl, shift = 0) => {
    const g = new THREE.BoxGeometry(w, h, l);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * top, p.getY(i), p.getZ(i) * tl + shift);
    return g;
  };
  const steel = [0.10, 0.10, 0.10];
  paint(wedge(5.0, 1.1, 10.6, 0.86, 0.92).translate(0, 0, 0), [1, 1, 1]);
  paint(wedge(3.7, 1.0, 5.4, 0.7, 0.62, 0.4).translate(0, 1.0, 0.7), [0.04, 0.05, 0.06]);
  paint(new THREE.BoxGeometry(5.4, 0.35, 8.4).translate(0, -0.55, 0.2), steel);
  for (const s of [-1, 1]) {
    paint(new THREE.CylinderGeometry(0.62, 0.62, 3.4, 8).rotateX(Math.PI / 2).translate(s * 2.45, -0.35, 3.4), steel);
    paint(new THREE.CylinderGeometry(0.55, 0.55, 2.2, 8).rotateX(Math.PI / 2).translate(s * 2.4, -0.4, -3.4), steel);
    paint(new THREE.BoxGeometry(1.2, 0.34, 0.2).translate(s * 1.6, 0.08, -5.3), [1, 1, 1], [9, 7.4, 4.8]);
    paint(new THREE.BoxGeometry(1.5, 0.26, 0.2).translate(s * 1.45, 0.16, 5.3), [1, 1, 1], [6.5, 0.4, 0.18]);
    paint(new THREE.CircleGeometry(0.46, 10).translate(s * 2.45, -0.35, 5.15), [1, 1, 1], [4.5, 1.7, 0.4]);
  }
  paint(new THREE.BoxGeometry(1.1, 0.22, 0.3).translate(0, 1.62, 0.9), steel, [1.8, 0.8, 0.2]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute('aLamp', new THREE.Float32BufferAttribute(lamp, 3));
  g.computeVertexNormals();
  return g;
}

export const PAINTS = [[0.30, 0.055, 0.035], [0.34, 0.30, 0.23], [0.055, 0.11, 0.12], [0.34, 0.20, 0.05], [0.05, 0.05, 0.05], [0.16, 0.17, 0.17]];

const wrap = (v, lo, span) => lo + ((((v - lo) % span) + span) % span);

/** Scenery traffic: thick on the road below, sparse in lanes overhead. None of it can hit you. */
export function createTraffic(geometry, material) {
  const rng = makeRng(808);
  const group = new THREE.Group();
  const ROADCARS = 260;
  const SKYCARS = 70;
  const cars = new Batch(geometry, material, ROADCARS + SKYCARS, { aTint: 4 });
  const flares = new Batch(new THREE.PlaneGeometry(1, 1), flareMaterial(), ROADCARS + SKYCARS, { aColor: 4 });
  flares.mesh.renderOrder = 6;
  group.add(cars.mesh, flares.mesh);

  const lanes = [2.2, 5.8, 9.4, 13];
  const road = Array.from({ length: ROADCARS }, (_, i) => {
    const oncoming = i % 2 === 0;
    const lane = rng.pick(lanes);
    return {
      x: ROAD.x + lane * (oncoming ? -1 : 1), d: rng.range(0, 1250), oncoming,
      v: (oncoming ? -1 : 1) * rng.range(24, 44), size: rng.chance(0.12) ? 1.5 : rng.range(0.7, 0.92),
      paint: rng.pick(PAINTS),
    };
  });
  const sky = Array.from({ length: SKYCARS }, () => {
    const side = rng.sign();
    const oncoming = rng.chance(0.5);
    return {
      side, off: rng.range(-14, 170), y: rng.range(34, 150), d: rng.range(0, 1300), oncoming,
      v: (oncoming ? -1 : 1) * rng.range(30, 80), size: rng.range(0.9, 2.4), paint: rng.pick(PAINTS),
    };
  });

  const p = {};
  return {
    group,
    update(playerD, dt, origin) {
      group.position.copy(origin);
      cars.reset();
      flares.reset();
      const draw = (c, x, y, lamp) => {
        toWorld(c.d, x, y, p);
        const yaw = yawAt(c.d) + (c.oncoming ? Math.PI : 0);
        const pitch = pitchAt(c.d) * (c.oncoming ? -1 : 1);
        const lx = p.x - origin.x;
        const ly = p.y - origin.y;
        const lz = p.z - origin.z;
        cars.add(lx, ly, lz, c.size, c.size, c.size, yaw, [...c.paint, 1], pitch);
        const near = Math.min(1, Math.max(0, (c.d - playerD - 30) / 120));
        const k = lamp * near;
        flares.add(lx, ly + 0.4, lz + 5.4 * c.size, 1, 1, 1, 0, c.oncoming ? [1.5 * k, 1.15 * k, 0.72 * k, 7.5] : [1.3 * k, 0.14 * k, 0.06 * k, 5.5]);
      };
      for (const c of road) {
        c.d = wrap(c.d + c.v * dt, playerD - 40, 1250);
        draw(c, c.x, ROAD.y + 1.5 * c.size, 0.85);
      }
      for (const c of sky) {
        c.d = wrap(c.d + c.v * dt, playerD - 40, 1300);
        draw(c, c.side * (halfWidth(c.d) + c.off), c.y, 0.9);
      }
      cars.commit();
      flares.commit();
    },
  };
}
