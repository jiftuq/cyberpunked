/** The city: an endless ribbon of blocks, built a stretch at a time and recycled behind the player. */
import * as THREE from 'three';
import { Batch } from './batch.js';
import { buildingMaterial, signMaterial, glowMaterial, roadMaterial, groundMaterial, steamMaterial } from './materials.js';
import { PALETTE } from './signs.js';
import { canyon, halfWidth, toWorld, yawAt, pathY } from './path.js';
import { makeRng, hashSeed, lerp } from './rng.js';

export const STRETCH = 150;
const AHEAD = 10;
const BEHIND = 1;
const STREET = -122;
export const ROAD = { x: -9, y: -54, half: 15 };

const RED = [2.6, 0.22, 0.10];
const AMBER = [2.4, 1.05, 0.30];

export const box = new THREE.BoxGeometry(1, 1, 1);
const drum = new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
const plane = new THREE.PlaneGeometry(1, 1);

/** Places parts of one building in its own frame, wherever the corridor has turned to. */
export class Site {
  constructor(d, x, origin) {
    toWorld(d, x, 0, this);
    this.x -= origin.x;
    this.y -= origin.y;
    this.z -= origin.z;
    this.d = d;
    this.yaw = yawAt(d);
    this.c = Math.cos(this.yaw);
    this.s = Math.sin(this.yaw);
  }

  /** (ox, oy, oz): right, up from the corridor, toward the player. */
  put(batch, ox, oy, oz, w, h, l, data, yaw = 0, pitch = 0, roll = 0) {
    batch.add(this.x + ox * this.c + oz * this.s, this.y + oy, this.z - ox * this.s + oz * this.c, w, h, l, this.yaw + yaw, data, pitch, roll);
  }
}

class Stretch {
  constructor(mats, atlas) {
    this.group = new THREE.Group();
    this.atlas = atlas;
    this.boxes = new Batch(box, mats.building, 1800, { aData: 4 });
    this.drums = new Batch(drum, mats.round, 160, { aData: 4 });
    this.signs = new Batch(plane, mats.sign, 260, { aRect: 4, aA: 4, aB: 3 });
    this.glows = new Batch(box, mats.glow, 260, { aColor: 4 });
    this.steam = new Batch(plane, mats.steam, 60, { aPuff: 4 });
    this.steam.mesh.renderOrder = 5;
    this.batches = [this.boxes, this.drums, this.signs, this.glows, this.steam];
    const sphere = new THREE.Sphere(new THREE.Vector3(0, 40, -STRETCH / 2), 620);
    for (const b of this.batches) {
      b.mesh.boundingSphere = sphere;
      b.mesh.frustumCulled = true;
      this.group.add(b.mesh);
    }
    this.#buildRoad(mats.road);
    this.index = null;
  }

  #buildRoad(material) {
    this.steps = 12;
    // Cross-section: left skirt, left lip, right lip, right skirt.
    this.section = [[-15.2, -4], [-15.2, 1.1], [-14.6, 0], [14.6, 0], [15.2, 1.1], [15.2, -4]];
    const n = this.section.length;
    const count = (this.steps + 1) * n;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    const index = [];
    for (let i = 0; i < this.steps; i++) {
      for (let j = 0; j < n - 1; j++) {
        const a = i * n + j;
        index.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
      }
    }
    geo.setIndex(index);
    this.road = new THREE.Mesh(geo, material);
    this.road.frustumCulled = false;
    this.group.add(this.road);
  }

  build(index, seed) {
    this.index = index;
    const d0 = index * STRETCH;
    const rng = makeRng(hashSeed(seed, index));
    const origin = toWorld(d0, 0, 0, this.group.position);
    this.origin = origin;
    this.rng = rng;
    for (const b of this.batches) b.reset();
    this.#layRoad(d0);
    for (const side of [-1, 1]) {
      this.#frontRow(d0, side);
      this.#backRows(d0, side);
    }
    this.#understory(d0);
    this.#overhead(d0);
    for (const b of this.batches) b.commit();
  }

  #layRoad(d0) {
    const geo = this.road.geometry;
    const p = geo.attributes.position;
    const uv = geo.attributes.uv;
    const w = {};
    let k = 0;
    for (let i = 0; i <= this.steps; i++) {
      const d = d0 + (i / this.steps) * STRETCH;
      for (const [x, y] of this.section) {
        toWorld(d, ROAD.x + x, ROAD.y + y, w);
        p.setXYZ(k, w.x - this.origin.x, w.y - this.origin.y, w.z - this.origin.z);
        uv.setXY(k++, x, d % 12600);
      }
    }
    p.needsUpdate = uv.needsUpdate = true;
    for (let d = d0 + 20; d < d0 + STRETCH; d += 50) {
      const s = new Site(d, ROAD.x, this.origin);
      s.put(this.boxes, 0, ROAD.y - 38, 0, 7, 68, 5, [0.2, 0, 0.6, 2]);
      s.put(this.boxes, 0, ROAD.y - 6, 0, 30, 4, 6, [0.3, 0, 0.6, 2]);
    }
  }

  /** The buildings you fly between: these get ledges, plant, pipes and signs. */
  #frontRow(d0, side) {
    const r = this.rng;
    let d = d0 + r.range(0, 6);
    while (d < d0 + STRETCH - 14) {
      const tight = canyon(d + 20);
      const l = r.range(24, lerp(46, 40, tight));
      const w = r.range(26, 44);
      const mid = d + l / 2;
      const inner = Math.max(halfWidth(d), halfWidth(d + l)) + r.range(0, 3.5) + (1 - tight) * r.range(0, 12);
      const roll = r.next();
      // On the boulevard most of the front row stays low, so the skyline and the sun show over it.
      const top = lerp(roll < 0.62 ? r.range(-44, -4) : roll < 0.88 ? r.range(0, 34) : r.range(80, 190), r.range(46, 170), tight);
      const site = new Site(mid, side * (inner + w / 2), this.origin);
      if (r.chance(0.16) && top > -10) this.#pagoda(site, side, w, l, top);
      else this.#block(site, side, w, l, top, true);
      d += l + r.range(lerp(8, 1, tight), lerp(26, 6, tight));
    }
  }

  #block(site, side, w, l, top, detailed) {
    const r = this.rng;
    const seed = r.next();
    const warm = r.next();
    const lit = r.range(0.14, 0.42);
    const style = r.chance(0.3) ? 1 : 0;
    const data = [seed, lit, warm, style];
    const plain = [seed, 0, warm, 2];
    const base = STREET - 20;
    const h = top - base;
    const face = -side * (w / 2);
    // Up to three tiers, stepping back from the corridor.
    const tiers = r.int(1, 3);
    let y = base;
    let tw = w;
    let tl = l;
    let shift = 0;
    for (let i = 0; i < tiers; i++) {
      const th = i === tiers - 1 ? top - y : (h * r.range(0.5, 0.72)) / (i + 1);
      site.put(this.boxes, shift, y + th / 2, 0, tw, th, tl, data);
      y += th;
      site.put(this.boxes, shift, y + 0.6, 0, tw + 1.6, 1.6, tl + 1.6, plain);
      const cut = r.range(0.72, 0.9);
      shift += side * (tw * (1 - cut)) / 2;
      tw *= cut;
      tl *= r.range(0.75, 0.95);
    }
    if (!detailed) return;

    // Ledges break the silhouette into storeys, like the stacked slums in the clip.
    const step = r.range(9, 17);
    for (let ly = -100 + r.range(0, step); ly < Math.min(top, 120); ly += step) {
      if (r.chance(0.25)) continue;
      site.put(this.boxes, 0, ly, 0, w + r.range(1, 3.4), r.range(0.7, 1.6), l + r.range(1, 3.4), plain);
    }
    // Plant, balconies and shacks bolted to the two faces the player sees.
    const bits = 26;
    for (let i = 0; i < bits; i++) {
      const by = r.range(-90, Math.min(top - 4, 90));
      const s = r.range(1.4, 5);
      const look = r.chance(0.35) ? [r.next(), 0.6, warm, 0] : plain;
      if (r.chance(0.6)) site.put(this.boxes, face - side * r.range(0.2, 1.1), by, r.range(-l / 2, l / 2), r.range(1.4, 3.6), s, s * r.range(0.8, 2.2), look);
      else site.put(this.boxes, r.range(-w / 2, w / 2), by, l / 2 + r.range(0.2, 0.9), s * r.range(0.8, 2), s, r.range(1.2, 3), look);
    }
    for (let i = r.int(1, 4); i > 0; i--) {
      const ph = r.range(40, 120);
      site.put(this.boxes, face - side * 0.8, top - ph / 2 - r.range(4, 30), r.range(-l / 2, l / 2), 1.1, ph, 1.1, plain);
    }
    this.#rooftop(site, shift, top, tw, tl, plain);
    this.#dress(site, side, w, l, top, face);
  }

  #rooftop(site, x, top, w, l, plain) {
    const r = this.rng;
    for (let i = r.int(3, 7); i > 0; i--) {
      const s = r.range(2, 7);
      const h = r.range(1.5, 6);
      site.put(this.boxes, x + r.range(-0.4, 0.4) * w, top + 1 + h / 2, r.range(-0.4, 0.4) * l, s, h, s * r.range(0.6, 1.6), plain);
    }
    for (let i = r.int(1, 3); i > 0; i--) {
      const h = r.range(8, 34);
      const ax = x + r.range(-0.35, 0.35) * w;
      const az = r.range(-0.35, 0.35) * l;
      site.put(this.boxes, ax, top + h / 2, az, 0.45, h, 0.45, plain);
      site.put(this.boxes, ax, top + h * 0.7, az, 3.2, 0.3, 0.3, plain);
      if (r.chance(0.6)) site.put(this.glows, ax, top + h, az, 0.8, 0.8, 0.8, [...RED, r.range(2, 4)]);
    }
  }

  #sign(site, cells, x, y, z, h, yaw, power = 1) {
    const r = this.rng;
    const { rect, aspect } = r.pick(cells);
    const [a, b] = r.pick(PALETTE);
    const p = power * r.range(0.75, 1.25);
    site.put(this.signs, x, y, z, h * aspect, h, 1, [...rect, a[0] * p, a[1] * p, a[2] * p, r.next(), b[0] * p, b[1] * p, b[2] * p], yaw);
    return h * aspect;
  }

  /** Hangs the neon. Blades stick out to face the player; fascias and pictures lie flat on the wall. */
  #dress(site, side, w, l, top, face) {
    const r = this.rng;
    const { tall, wide, board } = this.atlas.cells;
    const plain = [r.next(), 0, 0.5, 2];
    const ceiling = Math.min(top - 4, 80);
    for (let i = r.int(2, 5); i > 0; i--) {
      const y = r.range(-92, ceiling - 8);
      // Smaller and tighter to the wall where the player flies, so a wing never passes through one.
      const near = Math.abs(y) < 38;
      const h = near ? r.range(9, 13) : r.range(12, 27);
      const z = l / 2 - r.range(0, l * 0.8);
      const sw = h / 4;
      // Elsewhere they stand clear of the ledges, which would bite into their edges.
      const x = face - side * (sw / 2 + (near ? 1.4 : 2.4));
      this.#sign(site, tall, x, y, z + 0.35, h, 0);
      site.put(this.boxes, x, y, z, sw + 0.5, h + 0.5, 0.5, plain);
      for (const o of [-0.35, 0.35]) site.put(this.boxes, face - side, y + h * o, z, 2.4, 0.3, 0.3, plain);
    }
    for (let i = r.int(1, 3); i > 0; i--) {
      const h = r.range(2.4, 5.5);
      this.#sign(site, wide, face - side * 2.1, r.range(-95, ceiling), r.range(-0.3, 0.3) * l, h, -side * Math.PI / 2);
    }
    // The end wall looks straight back down the corridor.
    for (let i = r.int(1, 3); i > 0; i--) {
      const h = r.range(3, 7);
      const y = r.range(-80, ceiling);
      const x = r.range(-0.22, 0.22) * w;
      this.#sign(site, r.chance(0.6) ? wide : tall, x, y, l / 2 + 1.9, r.chance(0.6) ? h : h * 2, 0);
    }
    if (r.chance(0.42)) {
      const h = r.range(8, 15);
      const y = r.chance(0.5) ? top + h / 2 + 3 : r.range(-20, ceiling);
      const x = r.range(-0.15, 0.15) * w;
      const sw = this.#sign(site, board, x, y, l / 2 + 2.2, h, 0, 0.8);
      site.put(this.boxes, x, y, l / 2 + 1.6, sw + 1, h + 1, 0.8, plain);
      if (y > top) for (const o of [-0.35, 0.35]) site.put(this.boxes, x + sw * o, top + 1.5, l / 2 + 1, 0.6, 5, 0.6, plain);
    }
    if (r.chance(0.4)) site.put(this.glows, face - side * 0.9, r.range(-70, ceiling), 0, 0.3, 0.3, l * 0.9, [...(r.chance(0.6) ? RED : AMBER), 0]);
    if (r.chance(0.5)) site.put(this.glows, face - side * 0.6, r.range(-60, ceiling - 20), l / 2 + 0.5, 0.35, r.range(16, 40), 0.35, [...r.pick([RED, AMBER, [0.2, 1.7, 1.9]]), 0]);

    if (r.chance(lerp(0.12, 0.5, canyon(site.d)))) this.#plume(site, face * 0.7, Math.min(top + 2, r.range(-60, 30)), l / 2 + 4);
  }

  #plume(site, x, y, z) {
    const r = this.rng;
    const warm = r.chance(0.35) ? r.range(0.3, 0.8) : 0;
    const n = 9;
    const phase = r.next();
    for (let i = 0; i < n; i++) site.put(this.steam, x + r.range(-1, 1), y, z, 1, 1, 1, [phase + i / n, r.range(16, 26), r.range(38, 60), warm]);
  }

  /** The round tower on the right of the clip: stacked decks with wide lit rims. */
  #pagoda(site, side, w, l, top) {
    const r = this.rng;
    const seed = r.next();
    const plain = [seed, 0, 0.6, 2];
    let rad = Math.min(w, l) * 0.86;
    const base = STREET - 20;
    const x = side * Math.max(0, rad / 2 + 3 - w / 2);
    let y = base;
    const body = top - base;
    site.put(this.drums, x, y + (body * 0.62) / 2, 0, rad, body * 0.62, rad, [seed, 0.3, 0.8, 0]);
    y += body * 0.62;
    while (y < top) {
      const h = r.range(7, 13);
      site.put(this.drums, x, y + 0.8, 0, rad * 1.16, 1.6, rad * 1.16, plain);
      site.put(this.drums, x, y + 1.9, 0, rad * 1.13, 0.35, rad * 1.13, [seed, 1.4, 1, 1]);
      site.put(this.drums, x, y + h / 2, 0, rad * 0.9, h, rad * 0.9, [seed + y, 0.4, 0.8, 1]);
      y += h;
      rad *= r.range(0.9, 1.0);
    }
    site.put(this.drums, x, y + 1, 0, rad * 1.45, 2.2, rad * 1.45, plain);
    site.put(this.drums, x, y + 4, 0, rad * 0.8, 6, rad * 0.8, [seed, 0.6, 0.9, 1]);
    this.#rooftop(site, x, y + 6, rad * 0.6, rad * 0.6, plain);
    this.#dress(site, side, Math.min(w, rad), rad * 0.94, top, x - side * rad * 0.5);
  }

  #backRows(d0, side) {
    const r = this.rng;
    for (const [gap, lo, hi, n] of [[62, -30, 90, 4], [135, -10, 150, 3], [225, 10, 250, 3], [345, 30, 380, 2]]) {
      for (let i = 0; i < n; i++) {
        const l = STRETCH / n;
        const d = d0 + (i + 0.5) * l;
        const w = r.range(38, 72);
        const x = side * (Math.max(halfWidth(d), 38) + gap + w / 2 + r.range(-6, 10));
        const top = lo + (hi - lo) * Math.pow(r.next(), 2.4);
        const site = new Site(d, x, this.origin);
        const depth = l * r.range(0.6, 0.92);
        this.#block(site, side, w, depth, top, false);
        const plain = [r.next(), 0, 0.4, 2];
        site.put(this.boxes, r.range(-9, 9), top + 14, 0, 1, 34, 1, plain);
        if (r.chance(0.55)) this.#rooftop(site, side * 4, top, w * 0.6, depth * 0.6, plain);
        if (r.chance(0.6)) this.#sign(site, this.atlas.cells.board, r.range(-9, 9), r.range(Math.min(0, top - 30), top - 10), depth / 2 + 0.8, r.range(12, 24), 0, 0.85);
        for (let k = r.int(0, 2); k > 0; k--) this.#sign(site, this.atlas.cells.tall, r.range(-0.4, 0.4) * w, r.range(-50, top - 16), depth / 2 + 0.8, r.range(18, 34), 0, 0.9);
      }
    }
  }

  /** The old town under the flight path: low roofs, alleys and signs, far below the wings. */
  #understory(d0) {
    const r = this.rng;
    for (const side of [-1, 1]) {
      for (let d = d0 + 6; d < d0 + STRETCH; d += r.range(12, 22)) {
        const hw = halfWidth(d);
        const from = side < 0 ? ROAD.x - ROAD.half - 4 : ROAD.x + ROAD.half + 4;
        for (let x = from + side * r.range(0, 6); Math.abs(x) < hw - 4; x += side * r.range(15, 24)) {
          const w = r.range(10, 17);
          const l = r.range(10, 19);
          const top = STREET + r.range(6, 40) + (r.chance(0.12) ? 16 : 0);
          const site = new Site(d, x + (side * w) / 2, this.origin);
          const plain = [r.next(), 0, r.next(), 2];
          site.put(this.boxes, 0, (top + STREET - 14) / 2, 0, w, top - STREET + 14, l, [r.next(), 0.55, r.next(), r.int(0, 1)]);
          site.put(this.boxes, 0, top + 0.4, 0, w + 1, 0.9, l + 1, plain);
          for (let i = r.int(1, 3); i > 0; i--) site.put(this.boxes, r.range(-0.35, 0.35) * w, top + 1.4, r.range(-0.35, 0.35) * l, r.range(2, 5), r.range(1.5, 4), r.range(2, 5), plain);
          if (r.chance(0.55)) this.#sign(site, r.chance(0.5) ? this.atlas.cells.wide : this.atlas.cells.tall, r.range(-3, 3), r.range(STREET + 8, top + 4), l / 2 + 0.8, r.range(3, 9), 0);
        }
      }
    }
  }

  /** Decks, pipes and cables that cross the canyon, all clear of the flight box. */
  #overhead(d0) {
    const r = this.rng;
    for (let d = d0 + r.range(5, 30); d < d0 + STRETCH; d += r.range(26, 60)) {
      const tight = canyon(d);
      const hw = halfWidth(d);
      const site = new Site(d, 0, this.origin);
      const plain = [r.next(), 0, r.next(), 2];
      if (r.chance(0.35 + tight * 0.3)) {
        const y = r.range(-98, -66);
        site.put(this.boxes, 0, y, 0, hw * 2 + 20, 5, 9, [r.next(), 0.7, 0.9, 1]);
        site.put(this.glows, 0, y + 2.8, 4.7, hw * 2, 0.25, 0.25, [...AMBER, 0]);
      }
      if (tight < 0.6) continue;
      if (r.chance(0.55)) {
        const y = r.range(52, 92);
        site.put(this.boxes, 0, y, 0, hw * 2 + 16, r.range(3, 7), r.range(5, 11), [r.next(), 0.6, 0.8, 1]);
        for (const o of [-0.5, 0, 0.5]) site.put(this.boxes, hw * o, y - 4, 0, 0.6, 5, 0.6, plain);
      }
      for (let i = r.int(1, 3); i > 0; i--) {
        const y = r.range(44, 78);
        const sag = r.range(3, 9);
        const n = 6;
        const z = r.range(-12, 12);
        const at = (t) => y - sag * 4 * t * (1 - t);
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          const run = (hw * 2 + 8) / n;
          const rise = at((k + 1) / n) - at(k / n);
          site.put(this.boxes, (t - 0.5) * (hw * 2 + 8), at(t), z, Math.hypot(run, rise), 0.28, 0.28, plain, 0, 0, Math.atan2(rise, run));
        }
      }
    }
  }
}

export function createCity(atlas, seed) {
  const mats = {
    building: buildingMaterial(), round: buildingMaterial(true), sign: signMaterial(atlas.texture),
    glow: glowMaterial(), road: roadMaterial(), steam: steamMaterial(),
  };
  const group = new THREE.Group();
  const stretches = Array.from({ length: AHEAD + BEHIND + 1 }, () => {
    const s = new Stretch(mats, atlas);
    group.add(s.group);
    return s;
  });

  const offset = new THREE.Vector2();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3400, 3400).rotateX(-Math.PI / 2), groundMaterial(offset));
  ground.frustumCulled = false;
  group.add(ground);

  return {
    group, mats, seed,
    /** Moves on with the player. Builds at most `limit` stretches per call to keep frames even. */
    update(d, camera, limit = 1) {
      const first = Math.floor(d / STRETCH) - BEHIND;
      for (let i = first; i <= first + AHEAD + BEHIND && limit > 0; i++) {
        if (stretches.some((s) => s.index === i)) continue;
        const spare = stretches.find((s) => s.index === null || s.index < first || s.index > first + AHEAD + BEHIND);
        if (!spare) break;
        spare.build(i, seed);
        limit--;
      }
      ground.position.set(camera.position.x, pathY(d) * 0.5 + STREET, camera.position.z);
      // 74 x 58 is the street grid; wrap on a multiple of it to keep the numbers small.
      offset.set(camera.position.x % 7400, camera.position.z % 5800);
    },
    rebuild(d, camera) {
      for (const s of stretches) s.index = null;
      this.update(d, camera, Infinity);
    },
  };
}
