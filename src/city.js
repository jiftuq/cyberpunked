/**
 * Draws the plan. Regions of 4 x 4 blocks carry every building out to the horizon; blocks near
 * the player get a second layer of ledges, pipes, plant, signs, cables and lamps on top.
 */
import * as THREE from 'three';
import { Batch } from './batch.js';
import { buildingMaterial, signMaterial, screenMaterial, glowMaterial, roadMaterial, groundMaterial, steamMaterial, beaconMaterial, holoMaterial, fishMaterial, beamMaterial } from './materials.js';
import { PALETTE } from './signs.js';
import { LAYER } from './topo.js';
import { avenue, blockIndex, planBlock, riverDistance, BOX, DRUM, WEDGE, TAPER, STYLE, PERIOD } from './plan.js';
import { makeRng, hashSeed, lerp, clamp } from './rng.js';

const SIDE = 4;
/** Regions nearer than the first carry every solid; the two sorts beyond it only what shows from afar. */
const RINGS = [1500, 3300];
const ringOf = (d) => (d < RINGS[0] ? 0 : d < RINGS[1] ? 1 : 2);
export const DETAIL = 860;

const box = new THREE.BoxGeometry(1, 1, 1);
const drum = new THREE.CylinderGeometry(0.5, 0.5, 1, 28);
/** The same without undersides, and with fewer corners, for the distance. */
const lid = new THREE.BoxGeometry(1, 1, 1);
lid.setIndex([...lid.index.array].filter((_, i) => i < 18 || i >= 24));
const post = new THREE.CylinderGeometry(0.5, 0.5, 1, 14).clone();
const hoop = new THREE.CylinderGeometry(0.5, 0.5, 1, 14, 1, true);
const band = new THREE.CylinderGeometry(0.5, 0.5, 1, 20, 1, true);
const pipe = new THREE.CylinderGeometry(0.5, 0.5, 1, 7, 1, true);
const plane = new THREE.PlaneGeometry(1, 1);
const tile = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const tube = new THREE.CylinderGeometry(0.5, 0.5, 1, 48, 1, true);
const cone = new THREE.CylinderGeometry(1, 0.03, 1, 20, 1, true).translate(0, 0.5, 0);
const taper = (() => {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = g.attributes.uv;
  const lean = (1 - TAPER) / 2;
  for (let i = 0; i < p.count; i++) {
    const side = Math.abs(n.getY(i)) < 0.5;
    if (p.getY(i) > 0) {
      p.setXYZ(i, p.getX(i) * TAPER, 0.5, p.getZ(i) * TAPER);
      // Window columns stay upright; the slanting edge cuts across them.
      if (side) uv.setX(i, 0.5 + (uv.getX(i) - 0.5) * TAPER);
    }
    if (side) { const l = Math.hypot(1, lean); n.setXYZ(i, n.getX(i) / l, lean / l, n.getZ(i) / l); }
  }
  return g;
})();
/** A koi, nose toward -z, one unit long. */
const koi = (() => {
  const rings = 26;
  const round = 12;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const r = 0.13 * Math.sin(Math.PI * Math.min(1, t * 1.02) ** 0.62) * (1 - t * 0.35) + 0.006;
    for (let j = 0; j <= round; j++) {
      const a = (j / round) * Math.PI * 2;
      pos.push(Math.cos(a) * r * 0.72, Math.sin(a) * r, t - 0.5);
      uv.push(t, j / round);
      if (i < rings && j < round) { const k = i * (round + 1) + j; idx.push(k, k + 1, k + round + 1, k + 1, k + round + 2, k + round + 1); }
    }
  }
  const fin = (...pts) => {
    const k = pos.length / 3;
    for (const [x, y, z] of pts) { pos.push(x, y, z); uv.push(z + 0.5, 2 + Math.abs(x) + Math.abs(y)); }
    for (let i = 1; i < pts.length - 1; i++) idx.push(k, k + i, k + i + 1);
  };
  fin([0, 0, 0.40], [0, 0.20, 0.66], [0, 0.05, 0.56], [0, -0.05, 0.56], [0, -0.17, 0.64]);
  fin([0, 0.10, -0.16], [0, 0.22, 0.02], [0, 0.15, 0.20], [0, 0.07, 0.22]);
  for (const s of [-1, 1]) {
    fin([s * 0.07, -0.05, -0.20], [s * 0.27, -0.13, -0.06], [s * 0.22, -0.12, 0.03], [s * 0.06, -0.06, -0.06]);
    fin([s * 0.04, -0.07, 0.16], [s * 0.13, -0.14, 0.26], [s * 0.03, -0.06, 0.25]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
})();

const RED = [2.6, 0.22, 0.10];
const AMBER = [2.4, 1.05, 0.30];
const CYAN = [0.2, 1.7, 1.9];
const PINK = [2.4, 0.25, 1.1];
const WHITE = [2.0, 1.9, 1.7];
const STRIPS = [RED, RED, AMBER, AMBER, CYAN, PINK, WHITE];
/** Rings of lettering turning round a tower. */
const HOLOS = [[1.0, 0.26, 0.12], [0.22, 0.85, 1.0], [1.0, 0.24, 0.62], [1.0, 0.62, 0.24]];

const bare = (r) => [r.next(), 0, r.next(), STYLE.plain];

/** Where the outside of a box-shaped mass is, so things can be hung on it. */
class Hanger {
  constructor(m, ox, oz) {
    this.m = m;
    this.x = m.x - ox;
    this.z = m.z - oz;
    this.c = Math.cos(m.yaw);
    this.s = Math.sin(m.yaw);
    this.top = m.y + m.h;
  }

  /** Local to the mass: right, height above the street, toward. */
  put(batch, u, y, v, w, h, l, data, yaw = 0, pitch = 0, roll = 0) {
    batch.add(this.x + u * this.c + v * this.s, y, this.z - u * this.s + v * this.c, w, h, l, this.m.yaw + yaw, data, pitch, roll);
  }

  /** On one of the four walls: u along it, `off` metres out from it. Sizes are along, up, out. */
  wall(side, batch, u, y, off, w, h, l, data, turn = 0) {
    const { m } = this;
    const d = (side % 2 ? m.w : m.l) / 2 + off;
    const a = side * Math.PI / 2;
    // Wall 0 faces +z, 1 faces +x, 2 faces -z, 3 faces -x.
    const x = [u, d, -u, -d][side];
    const z = [d, -u, -d, u][side];
    this.put(batch, x, y, z, w, h, l, data, a + turn);
  }

  span(side) { return side % 2 ? this.m.l : this.m.w; }
}

/** A tract of ground 4 blocks on a side, drawn whole. */
class Region {
  /** @param ring 0 near, 1 and 2 further off */
  constructor(mats, ring) {
    this.ring = ring;
    this.group = new THREE.Group();
    this.boxes = new Batch(ring ? lid : box, mats.building, [3200, 1600, 600][ring], { aData: 4 });
    this.drums = new Batch(ring ? post : drum, mats.round, 90, { aData: 4 });
    this.wedges = new Batch(taper, mats.building, 40, { aData: 4 });
    this.ground = new Batch(tile, mats.ground, SIDE * SIDE, { aHalf: 4, aBlock: 4 });
    this.signs = new Batch(plane, mats.sign, 120, { aRect: 4, aA: 4, aB: 3 });
    this.screens = new Batch(plane, mats.screen, 60, { aRect: 4, aA: 4, aB: 3 });
    this.glows = new Batch(box, mats.glow, 200, { aColor: 4 });
    this.rims = new Batch(hoop, mats.glow, 20, { aColor: 4 });
    this.beacons = new Batch(plane, mats.beacon, 60, { aColor: 4, aBlink: 2 });
    this.holos = new Batch(ring ? band : tube, mats.holo, 6, { aRect: 4, aA: 4 });
    this.fish = new Batch(koi, mats.fish, 6, { aA: 4 });
    this.beams = new Batch(cone, mats.beam, 6, { aA: 4 });
    this.batches = [this.boxes, this.drums, this.wedges, this.ground, this.signs, this.screens, this.glows, this.rims, this.beacons, this.holos, this.fish, this.beams];
    this.road = new THREE.Mesh(new THREE.BufferGeometry(), mats.road);
    this.group.add(this.road);
    const sphere = new THREE.Sphere(new THREE.Vector3(640, 150, 640), 1120);
    for (const b of this.batches) {
      b.mesh.boundingSphere = sphere;
      b.mesh.frustumCulled = true;
      this.group.add(b.mesh);
    }
    for (const b of [this.boxes, this.drums, this.wedges]) b.mesh.layers.enable(LAYER.solid);
    for (const b of [this.signs, this.screens]) b.mesh.layers.enable(LAYER.neon);
    for (const [b, o] of [[this.beacons, 6], [this.holos, 6], [this.fish, 6], [this.beams, 8]]) b.mesh.renderOrder = o;
    this.group.visible = false;
  }

  /** Works a block at a time, so the caller can stop when the frame's time is up. */
  *build(city, a, b) {
    const { seed } = city;
    const full = !this.ring;
    Object.assign(this, { a, b, x: avenue(seed, 0, a * SIDE).c, z: avenue(seed, 1, b * SIDE).c });
    for (const k of this.batches) k.reset();
    this.strip = { pos: [], uv: [], idx: [] };
    for (let i = 0; i < SIDE; i++) {
      for (let j = 0; j < SIDE; j++) {
        this.#block(full ? city.block(a * SIDE + i, b * SIDE + j) : planBlock(seed, a * SIDE + i, b * SIDE + j), seed, full);
        yield;
      }
    }
    for (const k of this.batches) k.commit();
    this.road.geometry.dispose();
    this.road.visible = this.strip.idx.length > 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.strip.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.strip.uv, 2));
    g.setIndex(this.strip.idx);
    this.road.geometry = g;
  }

  solid(m) {
    const x = m.x - this.x;
    const z = m.z - this.z;
    const look = [m.seed, m.lit, m.warm, m.style];
    const to = m.s === DRUM ? this.drums : m.s === WEDGE ? this.wedges : this.boxes;
    to.add(x, m.y + m.h / 2, z, m.w, m.h, m.l, m.yaw, look);
    if (m.rim) this.rims.add(x, m.y + 0.6, z, m.w + 0.7, m.giant ? 1.4 : 0.55, m.w + 0.7, 0, [...(m.giant ? AMBER : m.seed < 0.6 ? AMBER : RED).map((c) => c * (m.giant ? 0.7 : 0.16)), m.giant ? -30 : 0]);
  }

  #block(p, seed, full) {
    const river = riverDistance((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2) < 200;
    this.ground.add((p.x0 + p.x1) / 2 - this.x, 0, (p.z0 + p.z1) / 2 - this.z, p.x1 - p.x0, 1, p.z1 - p.z0, 0, [...p.halves, (p.i * 0.37 + p.j * 0.61) % 1, p.core, p.old, p.lots.length || river ? 0 : 1]);
    p.lots.forEach((lot, n) => {
      const r = makeRng(hashSeed(seed, 91, p.i, p.j, n));
      const worth = this.ring === 1 ? (m) => m.h > 9 || m.w > 60 : (m) => m.h > 20 || m.w > 90;
      if (full || lot.giant || lot.h > (this.ring === 1 ? 66 : 110)) for (const m of lot.masses) { if (full || m.giant || worth(m)) this.solid(m); }
      else this.solid(lot.masses.reduce((q, m) => (m.w * m.l * m.h > q.w * q.l * q.h ? m : q)));
      this.#hero(lot, p, r);
    });
    for (const m of p.extras) {
      if (m.deck) this.#deck(m);
      else if (full && !m.board) this.solid(m);
      if (m.board) this.#board(m, makeRng(hashSeed(seed, 92, p.i, p.j, Math.round(m.x))));
    }
  }

  /** One 32 m piece of expressway. */
  #deck(m) {
    const { road, n } = m;
    const { pos, uv, idx } = this.strip;
    const section = [[-15.5, -2.6], [-15.5, 1.2], [-14.9, 0.1], [14.9, 0.1], [15.5, 1.2], [15.5, -2.6], [-15.5, -2.6]];
    const base = pos.length / 3;
    const cuts = 3;
    for (let k = 0; k <= cuts; k++) {
      const s = (n + k / cuts) * 32;
      const c = road.across(s);
      const y = road.height(s);
      for (const [u, v] of section) {
        pos.push((road.axis ? s : c + u) - this.x, y + v, (road.axis ? c + u : s) - this.z);
        uv.push(u, ((s % PERIOD) + PERIOD) % PERIOD);
      }
    }
    const w = section.length;
    for (let k = 0; k < cuts; k++) for (let j = 0; j < w - 1; j++) { const q = base + k * w + j; idx.push(q, q + 1, q + w, q + 1, q + w + 1, q + w); }
  }

  screen(h, side, u, y, off, w, tall, r) {
    h.wall(side, this.screens, u, y, off, w, tall, 1, this.atlas.ads.pick(r, w, tall));
  }

  #board(m, r) {
    const { w, h, yaw } = m.board;
    const [sx, sz] = [Math.sin(yaw), Math.cos(yaw)];
    const x = m.x - this.x;
    const z = m.z - this.z;
    for (const s of [1, -1]) this.screens.add(x + sx * 0.75 * s, m.y + h / 2, z + sz * 0.75 * s, w, h, 1, yaw + (s < 0 ? Math.PI : 0), this.atlas.ads.pick(r, w, h));
    const steel = bare(r);
    this.boxes.add(x, m.y + h / 2, z, w + 1, h + 1, 1.2, yaw, steel);
    for (const u of [-0.36, 0, 0.36]) this.boxes.add(x + Math.cos(yaw) * u * w, m.y - 1.2, z - Math.sin(yaw) * u * w, 0.7, 2.8, 0.7, yaw, steel);
  }

  /** What makes a tower recognisable from kilometres off. */
  #hero(lot, p, r) {
    const { cells } = this.atlas;
    const boxes = lot.masses.filter((m) => m.s === BOX && m.w > 11 && m.l > 11 && !m.stack);
    const peak = lot.masses.reduce((q, m) => (m.y + m.h > q.y + q.h ? m : q));
    const top = peak.y + peak.h;
    if (top > 105 || lot.giant) {
      this.beacons.add(peak.x - this.x, top + 1.5, peak.z - this.z, 1, 1, 1, 0, [2.8, 0.18, 0.10, 7], [r.next(), 1]);
      if (top > 170 && peak.s === BOX) for (const [u, v] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) this.beacons.add(peak.x + u * peak.w / 2 - this.x, top - 2, peak.z + v * peak.l / 2 - this.z, 1, 1, 1, 0, [2.2, 0.12, 0.08, 4], [r.next(), 1]);
    }
    if (lot.kind === 'disc') this.#crown(lot, r);
    if (lot.kind === 'works') {
      for (const m of lot.masses.filter((q) => q.stack)) {
        // Flare stacks burn all day.
        for (const [dy, size, c] of [[4, 20, [3.0, 1.2, 0.26]], [8, 13, [2.2, 0.7, 0.12]]]) this.beacons.add(m.x - this.x, m.y + m.h + dy, m.z - this.z, 1, 1, 1, 0, [...c, size], [r.next(), 2]);
        this.rims.add(m.x - this.x, m.y + m.h * 0.8, m.z - this.z, m.w + 0.4, 0.7, m.w + 0.4, 0, [...RED, 0]);
      }
      return;
    }

    for (const m of boxes) {
      if (m.h < 26) continue;
      const h = new Hanger(m, this.x, this.z);
      const tall = m.h > 60;
      const lively = lerp(0.5, 1, p.core);
      for (let side = 0; side < 4; side++) {
        const span = h.span(side);
        const hi = Math.min(h.top - 5, m.y + 230);
        // Screens the size of a tennis court, or of a street.
        if (span > 13 && r.chance((tall ? 0.46 : 0.26) * lively)) {
          const w = Math.min(span * r.range(0.45, 0.92), r.range(14, 40));
          const t = Math.min(w * r.pick([0.5, 0.56, 1.8, 2.0]), hi - m.y - 6, 62);
          if (t > 7) {
            const y = r.range(m.y + t / 2 + 6, hi - t / 2);
            const u = r.range(-0.5, 0.5) * (span - w);
            h.wall(side, this.boxes, u, y, 0.9, w + 1.4, t + 1.4, 1.8, bare(r));
            this.screen(h, side, u, y, 1.95, w, t, r);
          }
        } else if (r.chance(0.55 * lively)) {
          // Blades, lettered both sides, standing out from the corner.
          const t = r.range(14, tall ? 44 : 24);
          if (hi - m.y > t + 8) {
            const y = r.range(m.y + 7 + t / 2, Math.min(hi - t / 2, 110 + t));
            this.blade(h, side, r.pick([-1, 1]) * (span / 2 - r.range(1, 5)), y, t, r);
          }
        }
        if (tall && r.chance(0.06)) {
          const run = m.h * r.range(0.5, 0.96);
          h.wall(side, this.glows, r.pick([-0.5, 0.5, 0.5, 0]) * (span - 0.8), h.top - run / 2, 0.35, 0.5, run, 0.5, [...r.pick(STRIPS).map((c) => c * 0.45), r.chance(0.3) ? -30 : r.chance(0.2) ? -0.8 : 0]);
        }
      }
      if (tall && m.top && r.chance(0.07)) {
        const c = r.pick(STRIPS).map((v) => v * 0.45);
        for (let side = 0; side < 4; side++) h.wall(side, this.glows, 0, h.top - r.pick([1, 1, 4]), 0.4, h.span(side) + 1, 0.5, 0.6, [...c, 0]);
      }
    }

    if (p.core > 0.35 || lot.h > 150) {
      const alone = lot.h > 60 && lot.masses[0].s !== WEDGE;
      if (alone && r.chance(0.05)) {
        const w = Math.hypot(lot.w, lot.l) * r.range(1.04, 1.16);
        const a = r.pick(HOLOS);
        const y = Math.min(top * r.range(0.45, 0.8), 190);
        for (let k = r.int(1, 3); k > 0; k--) this.holos.add(lot.x - this.x, y + k * 11, lot.z - this.z, w * (1 + k * 0.06), 9, w * (1 + k * 0.06), 0, [...r.pick(cells.wide).rect, ...a, (r.chance(0.5) ? 1 : -1) * r.range(0.05, 0.14)]);
      }
      const swims = r.chance(0.055);
      if (swims && this.ring < 2) this.fish.add(lot.x - this.x, Math.min(top + 26, 260), lot.z - this.z, 1, 1, 1, 0, [r.next(), r.range(50, 84), Math.max(lot.w, lot.l) * 0.75 + 24, r.next()]);
      if (r.chance(0.02)) this.beams.add(peak.x - this.x, top + 1, peak.z - this.z, 1, 1, 1, 0, [r.next(), r.range(420, 760), r.range(26, 44), r.next()]);
    }
  }

  /** The great disc wears three rings of lettering and a pair of searchlights. */
  #crown(lot, r) {
    const x = lot.x - this.x;
    const z = lot.z - this.z;
    this.holos.add(x, 432, z, 190, 30, 190, 0, [...r.pick(this.atlas.cells.wide).rect, 1.0, 0.30, 0.12, 0.05]);
    this.holos.add(x, 288, z, 250, 16, 250, 0, [...r.pick(this.atlas.cells.wide).rect, 0.2, 0.85, 1.0, -0.08]);
    for (let k = 0; k < 2; k++) this.beams.add(x + Math.cos(k * 3.1) * 190, 374, z + Math.sin(k * 3.1) * 190, 1, 1, 1, 0, [k / 2, 900, 44, r.next()]);
    for (let k = 0; k < 48; k++) this.beacons.add(x + Math.cos(k * 0.1309) * 303, 354, z + Math.sin(k * 0.1309) * 303, 1, 1, 1, 0, [2.6, 0.9, 0.3, 7], [k / 48, 3]);
  }

  blade(h, side, u, y, t, r) {
    const { rect, aspect } = r.pick(this.atlas.cells.tall);
    const [a, b] = r.pick(PALETTE);
    const k = r.range(0.8, 1.3);
    const w = t * aspect;
    const seed = r.next();
    const off = w / 2 + 1.5;
    h.wall(side, this.boxes, u, y, off, 0.7, t + 0.6, w + 0.6, bare(r));
    for (const s of [-1, 1]) h.wall(side, this.signs, u + s * 0.42, y, off, w, t, 1, [...rect, a[0] * k, a[1] * k, a[2] * k, seed, b[0] * k, b[1] * k, b[2] * k], s * Math.PI / 2);
    for (const v of [-0.4, 0.4]) h.wall(side, this.boxes, u, y + v * t, 0.8, 0.4, 0.4, 2, bare(r));
  }
}

/** Everything small, for one block. */
class Dressing {
  constructor(mats) {
    this.group = new THREE.Group();
    this.boxes = new Batch(box, mats.building, 2200, { aData: 4 });
    this.pipes = new Batch(pipe, mats.round, 260, { aData: 4 });
    this.drums = new Batch(drum, mats.round, 60, { aData: 4 });
    this.signs = new Batch(plane, mats.sign, 260, { aRect: 4, aA: 4, aB: 3 });
    this.screens = new Batch(plane, mats.screen, 30, { aRect: 4, aA: 4, aB: 3 });
    this.glows = new Batch(box, mats.glow, 260, { aColor: 4 });
    this.beacons = new Batch(plane, mats.beacon, 90, { aColor: 4, aBlink: 2 });
    this.steam = new Batch(plane, mats.steam, 50, { aPuff: 4 });
    this.batches = [this.boxes, this.pipes, this.drums, this.signs, this.screens, this.glows, this.beacons, this.steam];
    const sphere = new THREE.Sphere(new THREE.Vector3(160, 90, 160), 330);
    for (const b of this.batches) {
      b.mesh.boundingSphere = sphere;
      b.mesh.frustumCulled = true;
      this.group.add(b.mesh);
    }
    for (const b of [this.signs, this.screens]) b.mesh.layers.enable(LAYER.neon);
    this.steam.mesh.renderOrder = 7;
    this.beacons.mesh.renderOrder = 6;
    this.group.visible = false;
  }

  *build(city, i, j) {
    const p = city.block(i, j);
    Object.assign(this, { i, j, x: p.x0, z: p.z0 });
    for (const b of this.batches) b.reset();
    this.r = makeRng(hashSeed(city.seed, 93, i, j));
    this.p = p;
    let n = 0;
    for (const lot of p.lots) {
      this.#lot(lot);
      if (++n % 5 === 0) yield;
    }
    this.#street();
    this.#cables();
    yield;
    for (const b of this.batches) b.commit();
  }

  #lot(lot) {
    const { r } = this;
    for (const m of lot.masses) {
      if (m.s === BOX && Math.min(m.w, m.l) > 5) this.#skin(m, lot);
      else if (m.s === DRUM && !lot.giant) this.#round(m);
      if (m.top && !m.stack) this.#roof(m);
    }
    if (lot.kind === 'works') for (const m of lot.masses) if (m.stack) this.#plume(m.x - this.x, m.y + m.h, m.z - this.z, 22, 90, 0.5);
    if (lot.kind !== 'works' && r.chance(0.16)) this.#plume(lot.x - this.x + r.range(-0.4, 0.4) * lot.w, Math.min(...lot.masses.filter((m) => m.top).map((m) => m.y + m.h), 60), lot.z - this.z, r.range(9, 16), r.range(26, 50), 0);
  }

  #round(m) {
    const { r } = this;
    const x = m.x - this.x;
    const z = m.z - this.z;
    if (m.rim) {
      // Struts under the eaves.
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * 6.283;
        this.boxes.add(x + Math.cos(a) * m.w * 0.42, m.y - 1.4, z + Math.sin(a) * m.w * 0.42, 0.6, 2.8, 0.6, a, bare(r));
      }
      return;
    }
    if (m.h < 14) return;
    for (let y = m.y + r.range(6, 12); y < m.y + m.h - 4; y += r.range(9, 18)) this.drums.add(x, y, z, m.w + 1.4, 0.7, m.w + 1.4, 0, bare(r));
    for (let k = r.int(3, 7); k > 0; k--) {
      const a = r.range(0, 6.283);
      const t = r.range(0.4, 0.95) * m.h;
      this.pipes.add(x + Math.cos(a) * (m.w / 2 + 0.3), m.y + t / 2, z + Math.sin(a) * (m.w / 2 + 0.3), 0.9, t, 0.9, 0, bare(r));
    }
  }

  /** Ledges, stacks of balconies, shacks, pipes and shop signs on the four walls. */
  #skin(m, lot) {
    const { r, p } = this;
    const h = new Hanger(m, this.x, this.z);
    const rough = m.style === STYLE.warren || m.style === STYLE.flats;
    const hi = Math.min(h.top, m.y + 210);
    if (m.h > 12) {
      const gap = rough ? r.range(9, 16) : r.range(14, 30);
      for (let y = m.y + r.range(5, gap); y < hi - 3; y += gap * r.range(0.8, 1.25)) h.put(this.boxes, 0, y, 0, m.w + 1.3, r.range(0.4, 0.9), m.l + 1.3, bare(r));
    }
    // Parapet, with a gap for the roof to sit in.
    for (let s = 0; s < 4; s++) h.wall(s, this.boxes, 0, h.top + 0.3, -0.25, h.span(s) + 0.6, 1.5, 0.6, [m.seed, 0, m.warm, STYLE.plain]);

    for (let side = 0; side < 4; side++) {
      const span = h.span(side);
      if (span < 8) continue;
      const near = rough ? 1 : 0.45;
      // Balconies climb the wall in stacks.
      for (let n = Math.round(span / 16 * near * r.range(0.4, 1.4)); n > 0; n--) {
        const w = r.pick([3.4, 3.4, 5.4, 7.4]);
        if (w > span - 3) continue;
        const u = (Math.round(r.range(-0.5, 0.5) * (span - w) / 2) * 2);
        const from = m.y + 3.2 * r.int(1, 4);
        const deep = r.range(1.1, 1.9);
        const look = bare(r);
        for (let y = from, k = r.int(4, 12); k > 0 && y < hi - 4; k--, y += 3.2) {
          h.wall(side, this.boxes, u, y + 0.6, deep / 2, w, 1.15, deep, look);
        }
      }
      // Rooms that were never on the drawings.
      for (let n = Math.round(span * m.h / 900 * near * r.range(0.6, 1.6)); n > 0; n--) {
        const w = r.range(2.6, 6.5);
        const t = r.pick([2.9, 3.0, 6.1]);
        if (m.h < t + 5) continue;
        const deep = r.range(1, 2.6);
        const u = r.range(-0.5, 0.5) * (span - w);
        const y = r.range(m.y + 5, Math.min(hi - t, m.y + 110));
        h.wall(side, this.boxes, u, y + t / 2, deep / 2, w, t, deep, [r.next(), r.range(0.5, 0.95), r.next(), r.pick([1, 1, 4, 0])]);
        h.wall(side, this.boxes, u, y + t + 0.12, deep / 2 + 0.25, w + 0.5, 0.22, deep + 0.6, bare(r));
      }
      // Air conditioners, meters, junk.
      for (let n = Math.min(26, Math.round(span * m.h / 170 * near * r.range(0.5, 1.4))); n > 0; n--) {
        const s = r.range(0.7, 1.5);
        h.wall(side, this.boxes, r.range(-0.5, 0.5) * (span - 2), r.range(m.y + 4, Math.min(hi - 2, m.y + 90)), s * 0.4, s * 1.3, s, s * 0.8, bare(r));
      }
      for (let n = r.int(0, rough ? 4 : 2); n > 0; n--) {
        const t = Math.min(m.h, 150) * r.range(0.35, 1);
        const d = r.range(0.35, 1.3);
        const u = r.range(-0.5, 0.5) * (span - 2);
        const y = m.y + r.range(0, Math.min(m.h, 150) - t) + t / 2;
        const look = bare(r);
        for (let k = r.int(1, 3); k > 0; k--) h.wall(side, this.pipes, u + k * d * 1.3, y, d * 0.55, d, t, d, look);
      }
      if (m.y > 3) continue;

      // The first few storeys are all commerce.
      const busy = lerp(0.35, 1, Math.max(p.core, p.old * 0.8)) * (lot.kind === 'works' ? 0.15 : 1);
      for (let u = -span / 2 + r.range(2, 6); u < span / 2 - 3; u += r.range(5, 13)) {
        if (!r.chance(busy)) continue;
        const kind = r.next();
        if (kind < 0.42) this.#sign(h, side, 'wide', u, r.range(4.4, Math.min(m.h - 2, 16)), 0.5, r.range(1.1, 2.6));
        else if (kind < 0.86 && m.h > 14) this.#blade(h, side, u, r.range(9, Math.min(m.h - 3, 44)), r.range(4.5, 13));
        else if (m.h > 18) this.#poster(h, side, u, r.range(3.5, 7));
        if (r.chance(0.5)) {
          // Awning, lit from beneath.
          const w = r.range(3, 7);
          const deep = r.range(1.6, 3);
          h.wall(side, this.boxes, u, 3.7, deep / 2, w, 0.2, deep, bare(r));
          h.wall(side, this.glows, u, 3.5, deep - 0.2, w * 0.9, 0.14, 0.14, [...r.pick(STRIPS), 0]);
        }
      }
      if (r.chance(0.10 * busy)) h.wall(side, this.glows, 0, r.range(6, Math.min(m.h - 1, 40)), 0.3, span * 0.96, 0.22, 0.24, [...r.pick(STRIPS), r.chance(0.4) ? -30 : 0]);
    }
  }

  #paint(cell, k = 1) {
    const { r } = this;
    const [a, b] = r.pick(PALETTE);
    const p = k * r.range(0.75, 1.3);
    return [...cell.rect, a[0] * p, a[1] * p, a[2] * p, r.next(), b[0] * p, b[1] * p, b[2] * p];
  }

  #sign(h, side, kind, u, y, off, t) {
    const cell = this.r.pick(this.atlas.cells[kind]);
    const w = t * cell.aspect;
    if (w > h.span(side) - 1) return;
    const x = clamp(u, -(h.span(side) - w) / 2, (h.span(side) - w) / 2);
    h.wall(side, this.boxes, x, y, off / 2, w + 0.3, t + 0.3, off, bare(this.r));
    h.wall(side, this.signs, x, y, off + 0.06, w, t, 1, this.#paint(cell));
  }

  /** An ad a few storeys up, where the crowd can see it. */
  #poster(h, side, u, w) {
    const { r } = this;
    const tall = r.chance(0.6);
    const t = tall ? w * 2 : w;
    if (!tall) w *= 2;
    if (w > h.span(side) - 1 || t > h.m.h - 7) return;
    const y = r.range(5 + t / 2, Math.min(h.top - 1, 30) - t / 2);
    const x = clamp(u, -(h.span(side) - w) / 2, (h.span(side) - w) / 2);
    h.wall(side, this.boxes, x, y, 0.35, w + 0.5, t + 0.5, 0.7, bare(r));
    h.wall(side, this.screens, x, y, 0.76, w, t, 1, this.atlas.ads.pick(r, w, t));
  }

  #blade(h, side, u, y, t) {
    const cell = this.r.pick(this.atlas.cells.tall);
    const w = t * cell.aspect;
    const off = w / 2 + 0.7;
    const paint = this.#paint(cell);
    h.wall(side, this.boxes, u, y, off, 0.36, t + 0.3, w + 0.3, bare(this.r));
    for (const s of [-1, 1]) h.wall(side, this.signs, u + s * 0.24, y, off, w, t, 1, paint, s * Math.PI / 2);
  }

  #roof(m) {
    const { r } = this;
    const h = new Hanger(m, this.x, this.z);
    const f = m.s === WEDGE ? TAPER : m.s === DRUM ? 0.68 : 1;
    const [w, l] = [m.w * f - 3, m.l * f - 3];
    if (Math.min(w, l) < 3) return;
    const at = () => [r.range(-0.5, 0.5) * w * 0.86, r.range(-0.5, 0.5) * l * 0.86];
    const y = h.top;
    for (let n = clamp(Math.round(w * l / 90), 2, 11); n > 0; n--) {
      const [u, v] = at();
      const s = r.range(1.4, Math.min(6, Math.min(w, l) * 0.4));
      const t = r.range(0.9, 4);
      h.put(this.boxes, u, y + t / 2, v, s, t, s * r.range(0.6, 1.8), r.chance(0.25) ? [r.next(), 0.6, r.next(), STYLE.plant] : bare(r));
    }
    // Ducts run right across.
    for (let n = r.int(0, 2); n > 0; n--) {
      const alongX = r.chance(0.5);
      const [u, v] = at();
      h.put(this.boxes, alongX ? 0 : u, y + 1.1, alongX ? v : 0, alongX ? w * 0.9 : 1.2, 1, alongX ? 1.2 : l * 0.9, bare(r));
    }
    if (Math.min(w, l) > 9 && r.chance(0.55)) {
      const [u, v] = at();
      const d = r.range(3, 5.5);
      const t = r.range(3, 6);
      h.put(this.drums, u, y + 2.4 + t / 2, v, d, t, d, bare(r));
      for (const [a, b] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) h.put(this.boxes, u + a * d * 0.3, y + 1.2, v + b * d * 0.3, 0.3, 2.4, 0.3, bare(r));
    }
    for (let n = r.int(1, 4); n > 0; n--) {
      const [u, v] = at();
      const t = r.range(5, m.h > 60 ? 26 : 13);
      h.put(this.boxes, u, y + t / 2, v, 0.28, t, 0.28, bare(r));
      h.put(this.boxes, u, y + t * 0.75, v, 2.6, 0.16, 0.16, bare(r), r.range(0, 3));
      h.put(this.boxes, u, y + t * 0.88, v, 1.6, 0.16, 0.16, bare(r), r.range(0, 3));
      if (r.chance(0.5)) h.put(this.beacons, u, y + t + 0.3, v, 1, 1, 1, [2.6, 0.16, 0.08, 2.2, r.next(), 1]);
    }
    if (r.chance(0.3)) { const [u, v] = at(); h.put(this.glows, u, y + 0.8, v, r.range(2, 5), 0.3, r.range(2, 5), [1.6, 0.9, 0.42, 0]); }
    // A party on one roof in twelve.
    if (r.chance(0.08) && Math.min(w, l) > 12) {
      for (let k = 0; k < 14; k++) h.put(this.beacons, r.range(-0.5, 0.5) * w * 0.9, y + r.range(1.6, 3.4), r.range(-0.5, 0.5) * l * 0.9, 1, 1, 1, [...r.pick(STRIPS).map((c) => c * 0.7), 2.4, r.next(), 4]);
    }
  }

  #plume(x, y, z, size, rise, warm) {
    const n = 8;
    const phase = this.r.next();
    for (let k = 0; k < n; k++) this.steam.add(x + this.r.range(-1, 1), y, z, 1, 1, 1, 0, [phase + k / n, size, rise, warm]);
  }

  /** Lamps and steam along the pavement. */
  #street() {
    const { r, p } = this;
    const [w, l] = [p.x1 - p.x0, p.z1 - p.z0];
    const lamp = (x, z, dx, dz) => {
      if (x < 0 || z < 0 || x > w || z > l) return;
      const steel = [0.5, 0, 0.3, STYLE.plain];
      this.boxes.add(x, 4, z, 0.24, 8, 0.24, 0, steel);
      this.boxes.add(x + dx * 1.4, 8, z + dz * 1.4, dx ? 3 : 0.2, 0.16, dz ? 3 : 0.2, 0, steel);
      this.beacons.add(x + dx * 2.7, 7.8, z + dz * 2.7, 1, 1, 1, 0, [1.7, 0.95, 0.42, 4.6, r.next(), 0]);
    };
    for (let s = 20; s < l; s += 26) { lamp(p.halves[0] - 6.4, s, -1, 0); lamp(w - p.halves[1] + 6.4, s, 1, 0); }
    for (let s = 20; s < w; s += 26) { lamp(s, p.halves[2] - 6.4, 0, -1); lamp(s, l - p.halves[3] + 6.4, 0, 1); }
    for (let n = r.int(1, 2); n > 0; n--) this.#plume(r.chance(0.5) ? p.halves[0] * r.range(-0.6, 0.6) : r.range(30, w - 30), 0.5, r.range(20, l - 20), r.range(7, 12), r.range(16, 30), 0.55);

    // Traffic signs on the gantries.
    for (const m of p.extras) {
      if (m.gantry === undefined) continue;
      const long = Math.max(m.w, m.l) - 14;
      for (const s of [-1, 1]) {
        for (let u = -long / 2 + 6; u < long / 2; u += 12) {
          const cell = r.pick(this.atlas.cells.wide);
          const y = m.y + 1.3;
          const paint = this.#paint(cell, 0.9);
          if (m.gantry) this.signs.add(m.x - this.x + s * 1.3, y, m.z - this.z + u, 9.6, 2.4, 1, s * Math.PI / 2, paint);
          else this.signs.add(m.x - this.x + u, y, m.z - this.z + s * 1.3, 9.6, 2.4, 1, s > 0 ? 0 : Math.PI, paint);
        }
      }
    }
    for (const m of p.extras) if (m.bridge) this.glows.add(m.x - this.x, m.y + 0.2, m.z - this.z, m.w * 0.98, 0.25, m.l + 0.2, 0, [...r.pick(STRIPS), 0]);
  }

  /** Wires between neighbours, some strung with lanterns. */
  #cables() {
    const { r, p } = this;
    const tops = p.lots.filter((q) => !q.giant && q.h > 12);
    for (let n = Math.min(26, tops.length * 1.3); n > 0; n--) {
      const [a, b] = [r.pick(tops), r.pick(tops)];
      const gap = Math.hypot(a.x - b.x, a.z - b.z);
      if (a === b || gap > 74) continue;
      const y0 = Math.min(a.masses[0].h, 70) * r.range(0.5, 0.98);
      const y1 = Math.min(b.masses[0].h, 70) * r.range(0.5, 0.98);
      const sag = gap * r.range(0.04, 0.12);
      const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
      const cuts = 7;
      const at = (t) => lerp(y0, y1, t) - sag * 4 * t * (1 - t);
      const lit = r.chance(0.4);
      const c = r.pick(STRIPS);
      for (let k = 0; k < cuts; k++) {
        const t = (k + 0.5) / cuts;
        const rise = at((k + 1) / cuts) - at(k / cuts);
        const run = gap / cuts;
        this.boxes.add(lerp(a.x, b.x, t) - this.x, at(t), lerp(a.z, b.z, t) - this.z, Math.hypot(run, rise), 0.14, 0.14, yaw, [0.5, 0, 0.5, STYLE.plain], 0, Math.atan2(rise, run));
        if (lit) this.beacons.add(lerp(a.x, b.x, t) - this.x, at(t) - 0.5, lerp(a.z, b.z, t) - this.z, 1, 1, 1, 0, [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7, 2.2, r.next(), 0]);
      }
    }
  }
}

export function createCity(atlas) {
  const mats = {
    building: buildingMaterial(), round: buildingMaterial(true), sign: signMaterial(atlas.texture), screen: screenMaterial(atlas.ads.texture),
    glow: glowMaterial(), road: roadMaterial(), ground: groundMaterial(), steam: steamMaterial(), beacon: beaconMaterial(),
    holo: holoMaterial(atlas.texture), fish: fishMaterial(), beam: beamMaterial(),
  };
  Region.prototype.atlas = Dressing.prototype.atlas = atlas;
  const group = new THREE.Group();
  const regions = new Map();
  const blocks = new Map();
  const spare = { region0: [], region1: [], region2: [], block: [] };
  let city = null;
  let job = null;
  let reach = 6400;
  const origin = { x: 0, z: 0 };

  const take = (kind) => {
    const s = spare[kind].pop() ?? (kind === 'block' ? new Dressing(mats) : new Region(mats, Number(kind.at(-1))));
    if (!s.group.parent) group.add(s.group);
    return s;
  };
  const drop = (map, key) => {
    const s = map.get(key);
    s.group.visible = false;
    map.delete(key);
    spare[map === blocks ? 'block' : `region${s.ring}`].push(s);
  };
  const seat = (s) => s.group.position.set(s.x - origin.x, 0, s.z - origin.z);

  /** The most useful thing not yet built, or null. */
  function next(x, y, z) {
    const bi = blockIndex(city.seed, 0, x);
    const bj = blockIndex(city.seed, 1, z);
    let best = null;
    let score = Infinity;
    const ri = Math.floor(bi / SIDE);
    const rj = Math.floor(bj / SIDE);
    const span = Math.ceil(reach / 1280) + 1;
    for (let a = ri - span; a <= ri + span; a++) {
      for (let b = rj - span; b <= rj + span; b++) {
        const d = Math.hypot(Math.max(Math.abs((a + 0.5) * 1280 - x) - 640, 0), Math.max(Math.abs((b + 0.5) * 1280 - z) - 640, 0));
        if (d > reach) continue;
        const have = regions.get(`${a},${b}`);
        const ring = ringOf(d);
        // Coarser again once well past the line, so as not to flip back and forth on it.
        if (have && (have.ring === ring || (have.ring < ring && d < RINGS[have.ring] + 900))) continue;
        const s = d + (have ? (have.ring < ring ? 6000 : 700) : 0);
        if (s < score) { score = s; best = { kind: `region${ring}`, a, b }; }
      }
    }
    const near = Math.ceil(DETAIL / 320) + 1;
    for (let i = bi - near; i <= bi + near; i++) {
      for (let j = bj - near; j <= bj + near; j++) {
        if (blocks.has(`${i},${j}`)) continue;
        const d = Math.hypot((i + 0.5) * 320 - x, (j + 0.5) * 320 - z, Math.max(0, y - 110));
        // Dressing matters more than anything a kilometre off, but not before the walls it hangs on.
        if (d < DETAIL && d - 500 < score) { score = d - 500; best = { kind: 'block', a: i, b: j }; }
      }
    }
    return best;
  }

  function trim(x, y, z) {
    for (const [key, s] of regions) {
      const d = Math.hypot(Math.max(Math.abs((s.a + 0.5) * 1280 - x) - 640, 0), Math.max(Math.abs((s.b + 0.5) * 1280 - z) - 640, 0));
      if (d > reach + 500) drop(regions, key);
    }
    for (const [key, s] of blocks) {
      if (Math.hypot((s.i + 0.5) * 320 - x, (s.j + 0.5) * 320 - z, Math.max(0, y - 110)) > DETAIL + 170) drop(blocks, key);
    }
  }

  const api = {
    group, mats, origin, regions, blocks,
    /** Counts finished pieces, so others can tell when the city has changed. */
    version: 0,
    get reach() { return reach; },
    set reach(v) { reach = v; },
    use(next_) {
      city = next_;
      job = null;
      for (const key of [...regions.keys()]) drop(regions, key);
      for (const key of [...blocks.keys()]) drop(blocks, key);
      api.version++;
    },
    /** Moves the drawing origin; everything built goes with it. */
    rebase(x, z) {
      origin.x = x;
      origin.z = z;
      for (const s of regions.values()) seat(s);
      for (const s of blocks.values()) seat(s);
    },
    /** Builds what's missing around a point, for at most `ms`. Returns true when nothing is. */
    update(x, y, z, ms) {
      const end = performance.now() + ms;
      trim(x, y, z);
      do {
        if (!job) {
          const want = next(x, y, z);
          if (!want) return true;
          const s = take(want.kind);
          s.group.visible = false;
          job = { ...want, s, steps: s.build(city, want.a, want.b) };
        }
        if (job.steps.next().done) {
          const { kind, s, a, b } = job;
          const map = kind === 'block' ? blocks : regions;
          const key = `${a},${b}`;
          if (map.has(key)) drop(map, key);
          map.set(key, s);
          seat(s);
          s.group.visible = true;
          job = null;
          api.version++;
        }
      } while (performance.now() < end);
      return false;
    },
  };
  return api;
}
