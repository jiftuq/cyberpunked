/** The ship, built from code: nose at -Z, engines at +Z, wings along X. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from './rng.js';
import { additive, shared } from './env.js';

/** Skins a run of cross-sections. Each section is a closed ring of [x, y, z]. */
function loft(rings, { uvScale = 0.12, caps = true } = {}) {
  const n = rings[0].length;
  const pos = [];
  const uv = [];
  const idx = [];
  let run = 0;
  rings.forEach((ring, i) => {
    if (i) run += Math.hypot(...[0, 1, 2].map((k) => ring[0][k] - rings[i - 1][0][k]));
    let round = 0;
    for (let j = 0; j <= n; j++) {
      const p = ring[j % n];
      if (j) round += Math.hypot(...[0, 1, 2].map((k) => p[k] - ring[j - 1][k]));
      pos.push(...p);
      uv.push(round * uvScale, run * uvScale);
    }
  });
  const w = n + 1;
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * w + j;
      idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  }
  if (caps) {
    for (const [i, flip] of [[0, false], [rings.length - 1, true]]) {
      const ring = rings[i];
      const c = pos.length / 3;
      const mid = [0, 1, 2].map((k) => ring.reduce((s, p) => s + p[k], 0) / n);
      pos.push(...mid);
      uv.push(0.5, 0.5);
      for (const p of ring) { pos.push(...p); uv.push(p[0] * uvScale, p[1] * uvScale); }
      for (let j = 0; j < n; j++) {
        const a = c + 1 + j;
        const b = c + 1 + ((j + 1) % n);
        idx.push(...(flip ? [c, b, a] : [c, a, b]));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Close the shading seam where each ring meets itself.
  const nor = g.attributes.normal;
  for (let i = 0; i < rings.length; i++) {
    const a = i * w;
    const b = a + n;
    const v = new THREE.Vector3(nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)).normalize();
    nor.setXYZ(a, v.x, v.y, v.z);
    nor.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

/** Superellipse ring: rounder at power 2, boxier above it. */
function ring(cx, cy, z, w, top, bottom, power = 2.4, n = 32) {
  return Array.from({ length: n }, (_, i) => {
    const a = -(i / n) * Math.PI * 2 + Math.PI / 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const e = 2 / power;
    return [cx + w * Math.sign(c) * Math.abs(c) ** e, cy + (s > 0 ? top : bottom) * Math.sign(s) * Math.abs(s) ** e, z];
  });
}

const lathe = (points, seg = 40) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg);
/** Lathe whose axis runs along Z. */
const turned = (points, seg) => lathe(points, seg).rotateX(Math.PI / 2);
const block = (w, h, l, x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.BoxGeometry(w, h, l)
  .rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
const merge = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => {
  const out = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) out.setAttribute(k, g.attributes[k]);
  return out;
}));
const mirrored = (make) => [make(-1), make(1)];

/** Paint, panel lines, chips and years of soot. */
function hullTextures() {
  const S = 1024;
  const rng = makeRng(1138);
  const make = () => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    return [c, c.getContext('2d')];
  };
  const [paint, p] = make();
  const [rough, q] = make();
  const [bump, b] = make();
  p.fillStyle = '#d8cfbd'; p.fillRect(0, 0, S, S);
  q.fillStyle = '#7c7c7c'; q.fillRect(0, 0, S, S);
  b.fillStyle = '#b0b0b0'; b.fillRect(0, 0, S, S);

  const cut = (x, y, w, h, depth) => {
    if (depth > 6 || (w < 90 && h < 90) || (depth > 3 && rng.chance(0.22))) {
      const v = rng.range(-20, 14);
      const warm = rng.range(-5, 7);
      p.fillStyle = `rgb(${216 + v + warm},${207 + v},${189 + v - warm})`;
      p.fillRect(x, y, w, h);
      const g = rng.range(100, 158);
      q.fillStyle = `rgb(${g},${g},${g})`;
      q.fillRect(x, y, w, h);
      const z = rng.range(166, 190);
      b.fillStyle = `rgb(${z},${z},${z})`;
      b.fillRect(x, y, w, h);
      p.strokeStyle = 'rgba(46,36,28,0.75)'; p.lineWidth = 2.4; p.strokeRect(x, y, w, h);
      b.strokeStyle = '#2a2a2a'; b.lineWidth = 3; b.strokeRect(x, y, w, h);
      if (rng.chance(0.3)) {
        p.fillStyle = 'rgba(40,32,26,0.7)';
        for (let i = 8; i < w - 6; i += 14) p.fillRect(x + i, y + 6, 3, 3);
      }
      if (rng.chance(0.14) && w > 40 && h > 40) {
        p.fillStyle = '#38332e'; p.fillRect(x + w * 0.25, y + h * 0.3, w * 0.5, h * 0.3);
        b.fillStyle = '#383838'; b.fillRect(x + w * 0.25, y + h * 0.3, w * 0.5, h * 0.3);
      }
      return;
    }
    const t = rng.range(0.32, 0.68);
    if (w > h) { cut(x, y, w * t, h, depth + 1); cut(x + w * t, y, w * (1 - t), h, depth + 1); }
    else { cut(x, y, w, h * t, depth + 1); cut(x, y + h * t, w, h * (1 - t), depth + 1); }
  };
  cut(0, 0, S, S, 0);

  // Soot streaks run with the airflow (v axis), then chipped paint.
  p.filter = 'blur(3px)';
  for (let i = 0; i < 150; i++) {
    const x = rng.range(0, S);
    const y = rng.range(0, S);
    const len = rng.range(40, 190);
    const g = p.createLinearGradient(0, y, 0, y + len);
    const a = rng.range(0.10, 0.36);
    g.addColorStop(0, `rgba(58,42,30,${a})`);
    g.addColorStop(1, 'rgba(58,42,30,0)');
    p.fillStyle = g;
    p.fillRect(x, y, rng.range(5, 30), len);
  }
  // Broad stains, so no two panels weather alike.
  for (let i = 0; i < 70; i++) {
    p.fillStyle = `rgba(${rng.pick(['74,56,40', '96,70,46', '52,50,48'])},${rng.range(0.05, 0.16)})`;
    p.beginPath();
    p.ellipse(rng.range(0, S), rng.range(0, S), rng.range(20, 90), rng.range(20, 110), 0, 0, 7);
    p.fill();
  }
  p.filter = 'none';
  for (let i = 0; i < 900; i++) {
    const x = rng.range(0, S);
    const y = rng.range(0, S);
    const s = rng.range(1, 5);
    p.fillStyle = rng.chance(0.75) ? `rgba(66,56,48,${rng.range(0.3, 0.8)})` : `rgba(150,72,44,${rng.range(0.3, 0.7)})`;
    p.fillRect(x, y, s * rng.range(0.6, 2), s);
    q.fillStyle = 'rgba(200,200,200,0.6)';
    q.fillRect(x, y, s, s);
  }
  return [paint, rough, bump].map((c, i) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (i === 0) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Heat reflected round the inside of an engine bell. u runs round it, v from the lip (0) to the throat (1). */
function bellTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0, '#5a2408');
  g.addColorStop(0.10, '#2a0f04');
  g.addColorStop(0.45, '#42190a');
  g.addColorStop(0.75, '#a04a10');
  g.addColorStop(1, '#ffb04a');
  x.fillStyle = g;
  x.fillRect(0, 0, 512, 128);
  x.globalCompositeOperation = 'lighter';
  x.filter = 'blur(5px)';
  // Broken arcs, brightest at the top, like light caught in blown glass.
  for (const [u, w, v, h, a] of [[30, 78, 50, 13, 0.95], [150, 34, 58, 18, 0.7], [205, 60, 40, 9, 0.5], [300, 30, 60, 16, 0.75], [352, 92, 46, 9, 0.6], [470, 28, 58, 15, 0.7], [90, 130, 94, 6, 0.35], [330, 150, 98, 5, 0.3]]) {
    x.fillStyle = `rgba(255,190,96,${a})`;
    x.fillRect(u, v, w, h);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function grilleTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 32;
  const x = c.getContext('2d');
  x.fillStyle = '#0b0a09'; x.fillRect(0, 0, 128, 32);
  x.fillStyle = '#5d564c';
  for (let i = 3; i < 128; i += 8) x.fillRect(i, 2, 3, 28);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Keeps the ship out of the motion blur: it moves with the camera. */
function sharp(material) {
  material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = 0.0;');
  };
  return material;
}

/** Scatters small parts over what has been built so far. */
function greeble(model, add, skins) {
  model.updateMatrixWorld(true);
  const rng = makeRng(77);
  const ray = new THREE.Raycaster();
  const parts = { hull: [], dark: [], red: [], grille: [] };
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const size = new THREE.Vector3(1, 1, 1);
  const seat = (x, z, side) => {
    // From above, from below, or from abeam.
    if (side === 2) { from.set(Math.sign(x) * 6, rng.range(-0.5, 0.7), z); to.set(-Math.sign(x), 0, 0); }
    else { from.set(x, side ? -6 : 6, z); to.set(0, side ? 1 : -1, 0); }
    ray.set(from.applyMatrix4(model.matrixWorld), to);
    const hit = ray.intersectObjects(model.children, false)[0];
    if (!hit) return null;
    return { p: model.worldToLocal(hit.point.clone()), n: hit.face.normal.clone() };
  };
  for (let i = 0; i < 230; i++) {
    const side = i % 5 === 0 ? 1 : i % 3 === 0 ? 2 : 0;
    const x = rng.range(-3.3, 3.3);
    const z = rng.range(-5.6, 2.0);
    if (!side && Math.abs(x) < 1.95 && z > -5.3 && z < 0.9) continue; // the canopy goes here
    const s = seat(x, z, side);
    if (!s || s.n.lengthSq() < 0.5) continue;
    // Long side with the airflow, flat on the skin.
    const back = new THREE.Vector3(0, 0, 1).projectOnPlane(s.n);
    if (back.lengthSq() < 0.2) continue;
    back.normalize();
    const right = new THREE.Vector3().crossVectors(s.n, back);
    q.setFromRotationMatrix(m.makeBasis(right, s.n, back));
    const kind = rng.next();
    const put = (list, g) => parts[list].push(g.applyMatrix4(m.compose(s.p, q, size)));
    if (kind < 0.42) put('hull', new THREE.BoxGeometry(rng.range(0.16, 0.44), 0.05, rng.range(0.2, 0.8)));
    else if (kind < 0.58) put('dark', new THREE.BoxGeometry(rng.range(0.08, 0.22), 0.07, rng.range(0.12, 0.4)));
    else if (kind < 0.68) put('grille', new THREE.BoxGeometry(rng.range(0.2, 0.36), 0.05, rng.range(0.14, 0.3)));
    else if (kind < 0.86) put('dark', new THREE.CylinderGeometry(0.025, 0.025, rng.range(0.5, 1.3), 5).rotateX(Math.PI / 2).translate(0, 0.05, 0));
    else if (kind < 0.93) put('hull', new THREE.CylinderGeometry(0.10, 0.13, 0.09, 10));
    else put('red', new THREE.BoxGeometry(rng.range(0.1, 0.3), 0.045, rng.range(0.10, 0.22)));
  }
  for (const [k, list] of Object.entries(parts)) if (list.length) add(skins[k], ...list);
  // Whip aerials and a rangefinder under the nose.
  const rod = (x, y, z, l, rx) => new THREE.CylinderGeometry(0.012, 0.022, l, 5).translate(0, l / 2, 0).rotateX(rx).translate(x, y, z);
  add(skins.dark, rod(0.42, 1.5, -0.1, 1.5, 0.5), rod(-0.3, 1.5, 0.1, 1.0, 0.7), new THREE.CylinderGeometry(0.05, 0.07, 1.1, 8).rotateX(Math.PI / 2).translate(0.5, -0.2, -7.0), new THREE.CylinderGeometry(0.05, 0.07, 0.8, 8).rotateX(Math.PI / 2).translate(-0.5, -0.2, -6.8));
}

const SCALE = 0.72;
const NAC = { x: 2.18, y: -0.12, z: 3.95, r: 1.3 };
export const ENGINES = mirrored((s) => new THREE.Vector3(s * NAC.x, NAC.y, NAC.z).multiplyScalar(SCALE));
export const WINGTIPS = mirrored((s) => new THREE.Vector3(s * 8.4, -0.98, 2.7).multiplyScalar(SCALE));

export function createShip() {
  const group = new THREE.Group();
  const model = new THREE.Group();
  model.scale.setScalar(SCALE);
  group.add(model);

  const [map, roughnessMap, bumpMap] = hullTextures();
  const hull = sharp(new THREE.MeshStandardMaterial({ map, roughnessMap, bumpMap, bumpScale: 2.2, roughness: 1, metalness: 0.12 }));
  const red = sharp(new THREE.MeshStandardMaterial({ color: '#7d1c14', roughness: 0.42, metalness: 0.25, roughnessMap }));
  const dark = sharp(new THREE.MeshStandardMaterial({ color: '#1c1a18', roughness: 0.6, metalness: 0.5 }));
  const glass = sharp(new THREE.MeshPhysicalMaterial({ color: '#07090b', roughness: 0.08, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04 }));
  const brass = sharp(new THREE.MeshStandardMaterial({ color: '#c98a3c', roughness: 0.26, metalness: 1, side: THREE.DoubleSide }));
  const bell = sharp(new THREE.MeshStandardMaterial({ color: '#8a4f1c', roughness: 0.16, metalness: 1, side: THREE.DoubleSide, emissive: '#ffffff', emissiveMap: bellTexture(), emissiveIntensity: 0.8 }));
  const grille = sharp(new THREE.MeshStandardMaterial({ map: grilleTexture(), roughness: 0.5, metalness: 0.6 }));
  const cabin = sharp(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.35, 0.6) }));
  const add = (material, ...geos) => {
    const m = new THREE.Mesh(merge(geos), material);
    model.add(m);
    return m;
  };

  // Fuselage: a long shoulder that drops into the saddle between the engines.
  add(hull, loft([
    ring(0, 0.02, -7.6, 0.14, 0.08, 0.08, 2),
    ring(0, 0.04, -7.0, 0.62, 0.24, 0.2, 2.2),
    ring(0, 0.08, -5.9, 1.16, 0.46, 0.36, 2.4),
    ring(0, 0.10, -4.4, 1.75, 0.68, 0.5, 2.6),
    ring(0, 0.12, -2.8, 2.12, 0.86, 0.6, 2.7),
    ring(0, 0.10, -1.1, 2.02, 0.84, 0.66, 2.6),
    ring(0, 0.02, 0.7, 1.72, 0.66, 0.66, 2.8),
    ring(0, -0.10, 2.1, 1.22, 0.42, 0.56, 3.2),
    ring(0, -0.18, 3.05, 0.90, 0.24, 0.46, 3.6),
  ], { caps: false }));
  add(brass, loft([ring(0, -0.18, 2.96, 0.88, 0.22, 0.44, 3.6), ring(0, -0.18, 2.97, 0.88, 0.22, 0.44, 3.6)]));

  // Nacelles converge toward the nose and melt into the shoulders.
  add(hull, ...mirrored((s) => loft([
    ring(s * 1.16, 0.10, -5.3, 0.16, 0.14, 0.14, 2, 28),
    ring(s * 1.42, 0.12, -4.3, 0.62, 0.52, 0.5, 2, 28),
    ring(s * 1.72, 0.08, -2.8, 0.98, 0.9, 0.86, 2, 28),
    ring(s * 1.98, 0.0, -0.9, 1.18, 1.14, 1.12, 2, 28),
    ring(s * 2.12, -0.07, 1.0, 1.27, 1.26, 1.25, 2, 28),
    ring(s * NAC.x, NAC.y, 2.35, 1.29, 1.29, 1.29, 2, 28),
  ], { caps: false })));

  // Plates, hatches, vents and conduits riveted on over the years, wherever a ray finds the skin.
  greeble(model, add, { hull, dark, red, grille });

  // Red collar, then the brass-lipped bell, open at the back.
  const at = (g, s, z = 0) => g.translate(s * NAC.x, NAC.y, z);
  add(red, ...mirrored((s) => at(turned([[1.27, 2.2], [1.36, 2.3], [1.42, 2.55], [1.42, 2.95], [1.36, 3.12], [1.24, 3.14]], 48), s)));
  add(red, ...mirrored((s) => at(turned([[1.24, 3.1], [1.34, 3.2], [1.38, 3.55], [1.36, 3.80]], 48), s)));
  add(brass, ...mirrored((s) => at(turned([[1.36, 3.80], [1.34, 3.92], [1.27, 3.97], [1.21, 3.93]], 48), s)));
  // Clamps round the collar, where the heat has got at the paint.
  add(dark, ...mirrored((s) => merge(Array.from({ length: 14 }, (_, i) => new THREE.BoxGeometry(0.16, 0.12, 0.52).translate(0, 1.40, 2.78).rotateZ((i / 14) * Math.PI * 2 + 0.2).translate(s * NAC.x, NAC.y, 0)))));
  add(bell, ...mirrored((s) => at(turned([[1.21, 3.93], [1.18, 3.6], [1.04, 3.2], [0.80, 2.85], [0.52, 2.62], [0.44, 2.6]], 48), s)));
  add(dark, ...mirrored((s) => at(turned([[0.60, 2.70], [0.58, 2.94], [0.50, 2.98], [0.46, 2.72]], 32), s)));

  // Wings: broad roots, swept leading edge, drooping to red tips.
  const foil = (s, x, y, z0, z1, t) => {
    const l = z1 - z0;
    const pts = [[0, 0], [0.08, 0.55], [0.3, 1], [0.62, 0.82], [1, 0.10], [1, -0.10], [0.62, -0.5], [0.3, -0.62], [0.08, -0.42]];
    const r = pts.map(([u, v]) => [s * x, y + v * t, z0 + u * l]);
    return s > 0 ? r : r.reverse();
  };
  const wing = (s, from, to, n) => {
    const root = { x: 2.6, y: -0.18, z0: -2.3, z1: 2.55, t: 0.40 };
    const tip = { x: 8.5, y: -0.98, z0: 1.35, z1: 2.95, t: 0.09 };
    return loft(Array.from({ length: n + 1 }, (_, i) => {
      const k = from + ((to - from) * i) / n;
      const m = (key, e = k) => root[key] + (tip[key] - root[key]) * e;
      return foil(s, m('x'), m('y'), m('z0', k ** 0.86), m('z1'), m('t'));
    }));
  };
  add(hull, ...mirrored((s) => wing(s, 0, 0.93, 8)));
  add(red, ...mirrored((s) => wing(s, 0.93, 1, 2)));
  // Sunken louvres and service gear on the upper wing.
  const onWing = (s, k, u, w, l, h, lift) => {
    const x = 2.6 + 5.9 * k;
    const z0 = -2.3 + 3.65 * k ** 0.86;
    const z1 = 2.55 + 0.4 * k;
    const t = 0.40 - 0.31 * k;
    const y = -0.18 - 0.8 * k + t * (0.98 - Math.abs(u - 0.36) * 1.1);
    return block(w, h, l, s * x, y + lift, z0 + (z1 - z0) * u, 0.07, s * -0.16, s * -0.135);
  };
  add(grille, ...mirrored((s) => onWing(s, 0.40, 0.50, 2.3, 0.62, 0.06, 0.015)));
  add(dark, ...mirrored((s) => onWing(s, 0.17, 0.52, 0.8, 1.0, 0.1, 0.0)), ...mirrored((s) => onWing(s, 0.22, 0.42, 0.34, 0.34, 0.34, 0.06)));
  add(hull, ...mirrored((s) => onWing(s, 0.40, 0.72, 2.6, 0.12, 0.10, 0.0)));

  // Canopy: two bands of dark glass under a cream cap.
  const canopy = (pts) => lathe(pts, 48).scale(1, 1, 1.28).translate(0, 0.66, -2.75);
  add(hull, canopy([[1.86, 0.0], [1.78, 0.20], [1.62, 0.28]]), canopy([[1.16, 0.70], [1.24, 0.76], [1.20, 0.86], [1.0, 0.92]]), canopy([[0.70, 1.13], [0.74, 1.19], [0.56, 1.30], [0, 1.36]]));
  add(glass, canopy([[1.62, 0.27], [1.45, 0.48], [1.18, 0.72]]), canopy([[1.0, 0.90], [0.88, 1.04], [0.70, 1.15]]));
  const ribs = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.26;
    ribs.push(new THREE.BoxGeometry(0.07, 0.62, 0.07).rotateX(-0.78).translate(0, 0, 1.41).rotateY(a).scale(1, 1, 1.28).translate(0, 1.16, -2.75));
  }
  add(hull, ...ribs);
  const lamps = [];
  const rng = makeRng(5);
  for (let i = 0; i < 16; i++) {
    const a = rng.range(-1.2, 1.2);
    const upper = i % 3 === 0;
    lamps.push(new THREE.BoxGeometry(rng.range(0.04, 0.12), 0.035, 0.02).translate(0, 0, upper ? 0.91 : rng.range(1.42, 1.54)).rotateY(a).scale(1, 1, 1.28).translate(0, 0.66 + (upper ? 1.03 : 0.44), -2.75));
  }
  add(cabin, ...lamps);

  // Air scoop behind the canopy, facing aft.
  add(hull, new THREE.SphereGeometry(1, 28, 16).scale(0.98, 0.52, 1.5).translate(0, 0.72, -0.35));
  add(grille, new THREE.CylinderGeometry(0.50, 0.56, 0.05, 24, 1).scale(1.25, 1, 0.62).rotateX(0.55).translate(0, 1.18, 0.12));
  // Saddle vents, hatches and pipes.
  add(dark,
    ...mirrored((s) => block(0.46, 0.14, 0.34, s * 0.5, 0.18, 2.35, 0.2)),
    ...mirrored((s) => block(0.42, 0.10, 0.9, s * 1.78, 1.12, -0.55, 0.08, 0, s * -0.12)),
    ...mirrored((s) => block(0.10, 0.62, 1.0, s * 3.16, 0.25, -0.35, 0, s * 0.10, s * 0.2)),
    ...mirrored((s) => block(0.22, 0.12, 1.3, s * 2.55, 1.10, 1.35, 0.04, s * 0.05, s * -0.35)));
  add(grille, block(0.95, 0.20, 0.04, 0, -0.24, 2.99));
  add(cabin, ...mirrored((s) => block(0.26, 0.04, 0.16, s * 0.5, 0.26, 2.36, 0.2)));
  add(hull,
    ...mirrored((s) => block(0.66, 0.09, 0.09, s * 0.5, 0.24, 2.58, 0.2)),
    ...mirrored((s) => block(0.12, 0.10, 2.2, s * 1.02, 0.55, 1.2, 0.17, s * 0.06)),
    ...mirrored((s) => block(0.5, 0.12, 0.8, s * 2.2, 1.17, 1.25, 0.03)),
    ...mirrored((s) => block(0.9, 0.08, 0.10, s * 2.16, 1.20, 1.9, 0.03)));

  // Brass keel plates and the twin pipes slung between the bells.
  const pipe = (y, sag, z, r) => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-1.25, y, z - 0.25), new THREE.Vector3(0, y - sag, z + 0.35), new THREE.Vector3(1.25, y, z - 0.25)), 24, r, 10);
  add(brass, pipe(-0.42, 0.42, 3.1, 0.11), pipe(-0.64, 0.50, 2.95, 0.14),
    loft([ring(0, -0.5, -3.4, 1.2, 0.1, 0.26, 3), ring(0, -0.52, 0, 1.4, 0.1, 0.42, 3), ring(0, -0.5, 2.9, 0.86, 0.1, 0.36, 3)]));
  add(red, pipe(0.03, -0.08, 3.08, 0.06));

  // Heat: a white core, a glow over the bell, and a plume that grows with throttle.
  const uniforms = { ...shared, uPower: { value: 0.3 } };
  const core = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec2 vQ; void main() { vQ = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 vQ; uniform float uPower; void main() { float r = length(vQ); gl_FragColor = vec4(mix(vec3(9.0, 5.6, 2.6), vec3(7.0, 2.4, 0.5), smoothstep(0.2, 1.0, r)) * (0.8 + uPower), 0.0); }`,
  });
  for (const s of [-1, 1]) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.47, 28), core);
    disc.position.set(s * NAC.x, NAC.y, 2.95);
    model.add(disc);
  }
  const plumeMat = new THREE.ShaderMaterial({
    ...additive, uniforms, side: THREE.DoubleSide,
    vertexShader: `varying float vT; varying vec3 vN; varying vec3 vV; uniform float uPower; uniform float uTime;
      void main() { vT = uv.y; vec3 p = position; p.z *= (0.30 + 2.6 * uPower) * (1.0 + 0.07 * sin(uTime * 61.0 + position.x));
        vec4 v = modelViewMatrix * vec4(p, 1.0); vV = normalize(-v.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * v; }`,
    fragmentShader: `varying float vT; varying vec3 vN; varying vec3 vV; uniform float uPower;
      void main() { float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); float a = pow(vT, 1.7) * f;
        gl_FragColor = vec4(mix(vec3(1.6, 0.42, 0.08), vec3(2.6, 1.5, 0.7), vT) * a * (0.02 + 1.4 * uPower * uPower), 1.0); }`,
  });
  // uv.y runs from the tail (0) to the nozzle (1).
  const plumeGeo = new THREE.CylinderGeometry(0.72, 0.10, 3.4, 24, 8, true).rotateX(-Math.PI / 2).translate(0, 0, 1.7);
  const haloMat = new THREE.ShaderMaterial({
    ...additive, depthTest: false, uniforms,
    vertexShader: `varying vec2 vQ; uniform float uPower; void main() { vQ = uv * 2.0 - 1.0; vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); c.xy += position.xy * (2.6 + 4.2 * uPower); c.z += 0.6; gl_Position = projectionMatrix * c; }`,
    fragmentShader: `varying vec2 vQ; uniform float uPower; void main() { float r = max(0.0, 1.0 - length(vQ)); gl_FragColor = vec4(vec3(1.0, 0.46, 0.14) * pow(r, 3.0) * (0.02 + 1.1 * uPower * uPower), 1.0); }`,
  });
  for (const s of [-1, 1]) {
    const plume = new THREE.Mesh(plumeGeo, plumeMat);
    plume.position.set(s * NAC.x, NAC.y, 3.0);
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
    halo.position.set(s * NAC.x, NAC.y, 3.4);
    plume.renderOrder = halo.renderOrder = 8;
    plume.frustumCulled = halo.frustumCulled = false;
    model.add(plume, halo);
  }

  // Position lamps: red to port, green to starboard, white strobes.
  const lampMat = new THREE.ShaderMaterial({
    ...additive, uniforms: shared,
    vertexShader: `attribute vec4 aLamp; attribute vec3 aAt; varying vec2 vQ; varying vec3 vC; uniform float uTime; void main() { vQ = uv * 2.0 - 1.0; float t = fract(uTime * 0.9 + aLamp.w);
      vC = aLamp.rgb * (aLamp.w > 0.0 ? smoothstep(0.10, 0.02, t) + smoothstep(0.03, 0.0, abs(t - 0.2)) : 1.0); vec4 c = modelViewMatrix * vec4(aAt, 1.0); c.xy += position.xy * 1.5; c.z += 0.2; gl_Position = projectionMatrix * c; }`,
    fragmentShader: `varying vec2 vQ; varying vec3 vC; void main() { float r = max(0.0, 1.0 - length(vQ)); gl_FragColor = vec4(vC * (pow(r, 5.0) + smoothstep(0.86, 0.95, r) * 3.0), 1.0); }`,
  });
  const lampGeo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  const spots = [[-8.5, -0.94, 1.9, 2.6, 0.12, 0.06, 0], [8.5, -0.94, 1.9, 0.1, 2.0, 0.6, 0], [-8.5, -0.94, 2.9, 3, 3, 3, 0.02], [8.5, -0.94, 2.9, 3, 3, 3, 0.02], [0, 2.06, -2.75, 3, 0.3, 0.15, 0.5], [0, -0.7, -1, 3, 0.3, 0.15, 0.5]];
  lampGeo.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap((q) => q.slice(0, 3))), 3));
  lampGeo.setAttribute('aLamp', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap((q) => q.slice(3))), 4));
  lampGeo.instanceCount = spots.length;
  const lights = new THREE.Mesh(lampGeo, lampMat);
  lights.frustumCulled = false;
  lights.renderOrder = 8;
  model.add(lights);

  // A silhouette drawn only where something stands in front, so the aerial view never loses the ship.
  // It goes after the city and before the ship itself, which would otherwise hide itself.
  const ghostMat = new THREE.ShaderMaterial({
    depthFunc: THREE.GreaterDepth, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: shared,
    vertexShader: `varying vec3 vN; varying vec3 vV; void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vV = -v.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vV; uniform float uTime; void main() { float rim = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(0.16, 0.85, 0.80) * (0.10 + 0.8 * rim * rim) * (0.7 + 0.3 * sin(gl_FragCoord.y * 1.6 - uTime * 8.0)), 0.0); }`,
  });
  const solids = model.children.filter((c) => c.material.isMeshStandardMaterial);
  const ghost = new THREE.Mesh(merge(solids.map((c) => c.geometry)), ghostMat);
  ghost.renderOrder = 1;
  for (const c of model.children) c.renderOrder ||= 2;
  model.add(ghost);

  return {
    group, model, ghost, size: SCALE,
    /** 0 idle, about 0.3 cruise, 1 full boost. */
    setPower(v) {
      uniforms.uPower.value = v;
      bell.emissiveIntensity = 0.85 + v * 1.6;
    },
  };
}
