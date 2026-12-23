/**
 * Everything that moves on a schedule: cars, police, trains, airships, people, birds, fireworks.
 * Positions are worked out in vertex shaders from the clock, with the sums in traffic.js, so
 * tens of thousands of them cost the processor nothing.
 */
import * as THREE from 'three';
import { Batch } from './batch.js';
import { shared, additive, HAZE, HASH, LIGHT } from './env.js';
import { CARS, ROAD_CARS, LOOP, TRAIN, SHIP, airship } from './traffic.js';
import { avenue, blockIndex, expressway, ROADS } from './plan.js';
import { makeRng } from './rng.js';

/** Merges painted parts: vertex colour, and light given off. */
class Parts {
  constructor() { this.pos = []; this.normal = []; this.color = []; this.lamp = []; }

  add(g, color, lamp = [0, 0, 0]) {
    const n = g.index ? g.toNonIndexed() : g;
    this.pos.push(...n.attributes.position.array);
    this.normal.push(...n.attributes.normal.array);
    for (let i = 0; i < n.attributes.position.count; i++) { this.color.push(...color); this.lamp.push(...lamp); }
    return this;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('aLamp', new THREE.Float32BufferAttribute(this.lamp, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    return g;
  }
}
const wedge = (w, h, l, top, tl, shift = 0) => {
  const g = new THREE.BoxGeometry(w, h, l);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * top, p.getY(i), p.getZ(i) * tl + shift);
  g.computeVertexNormals(); // faces share no corners, so this stays crisp
  return g;
};
const STEEL = [0.10, 0.10, 0.10];

/** Front at -Z. About 5.4 wide, 3 tall, 11 long. A lamp value below 0 marks the roof bar only patrol cars light. */
function carGeometry() {
  const c = new Parts();
  const GLASS = [0.012, 0.016, 0.02];
  c.add(wedge(5.0, 0.62, 10.6, 0.94, 0.96).translate(0, 0.02, 0), [1, 1, 1]);
  c.add(wedge(4.7, 0.42, 10.1, 0.80, 0.86, 0.15).translate(0, 0.53, 0), [1, 1, 1]);
  c.add(wedge(3.6, 0.86, 5.4, 0.72, 0.58, 0.4).translate(0, 1.12, 0.7), GLASS);
  c.add(new THREE.BoxGeometry(2.5, 0.12, 3.0).translate(0, 1.58, 1.1), [1, 1, 1]);
  c.add(new THREE.BoxGeometry(5.3, 0.34, 8.4).translate(0, -0.46, 0.2), STEEL);
  c.add(new THREE.BoxGeometry(4.2, 0.16, 0.16).translate(0, 0.30, -5.12), STEEL);
  c.add(new THREE.BoxGeometry(4.6, 0.12, 0.9).translate(0, 0.98, 4.5), [1, 1, 1]);
  for (const s of [-1, 1]) {
    c.add(new THREE.CylinderGeometry(0.62, 0.62, 3.4, 8).rotateX(Math.PI / 2).translate(s * 2.45, -0.30, 3.4), STEEL);
    c.add(new THREE.BoxGeometry(1.0, 0.9, 2.2).translate(s * 2.4, -0.4, -3.4), STEEL);
    c.add(new THREE.BoxGeometry(0.1, 0.4, 4.6).translate(s * 2.52, 0.02, 0.6), STEEL);
    c.add(new THREE.BoxGeometry(0.5, 0.5, 0.14).translate(s * 1.9, 0.78, 4.5), STEEL);
    c.add(new THREE.BoxGeometry(1.2, 0.22, 0.2).translate(s * 1.6, 0.06, -5.25), [1, 1, 1], [9, 7.4, 4.8]);
    c.add(new THREE.BoxGeometry(1.6, 0.16, 0.2).translate(s * 1.4, 0.14, 5.25), [1, 1, 1], [6.5, 0.4, 0.18]);
    c.add(new THREE.CircleGeometry(0.46, 8).translate(s * 2.45, -0.30, 5.15), [1, 1, 1], [4.5, 1.7, 0.4]);
    c.add(new THREE.BoxGeometry(1.2, 0.3, 0.5).translate(s * 0.75, 1.76, 0.9), STEEL, [-1, s, 0]);
  }
  return c.build();
}

function trainGeometry() {
  const c = new Parts();
  const L = TRAIN.car - 0.8;
  c.add(wedge(3.4, 3.4, L, 0.86, 0.985), [0.42, 0.40, 0.36]);
  c.add(new THREE.BoxGeometry(3.0, 0.4, L * 0.96).translate(0, 1.85, 0), STEEL);
  c.add(new THREE.BoxGeometry(3.6, 0.5, L * 0.98).translate(0, -1.5, 0), [0.30, 0.05, 0.03]);
  for (const s of [-1, 1]) {
    for (let k = 0; k < 6; k++) c.add(new THREE.BoxGeometry(0.12, 1.1, L / 6 - 0.7).translate(s * 1.6, 0.35, ((k + 0.5) / 6 - 0.5) * L), [1, 1, 1], [2.3, 1.7, 0.95]);
    c.add(new THREE.BoxGeometry(0.1, 0.12, L).translate(s * 1.76, -1.0, 0), [1, 1, 1], [0.2, 1.8, 2.1]);
    for (const e of [-1, 1]) c.add(new THREE.BoxGeometry(0.7, 0.4, 0.12).translate(s * 1.0, -0.5, e * (L / 2 + 0.04)), [1, 1, 1], e < 0 ? [6, 5.4, 4.2] : [5, 0.3, 0.12]);
  }
  return c.build();
}

function airshipGeometry() {
  const c = new Parts();
  const R = SHIP.fat / 2;
  const half = SHIP.long / 2;
  const profile = Array.from({ length: 21 }, (_, i) => {
    const t = i / 20;
    return new THREE.Vector2(R * Math.sqrt(Math.max(0, 1 - Math.abs(2 * t - 1) ** (t < 0.5 ? 2.6 : 1.9))) + 0.01, (t - 0.5) * SHIP.long);
  });
  // The lathe's axis is y; turn it so that the blunt end leads.
  c.add(new THREE.LatheGeometry(profile, 20).rotateX(Math.PI / 2), [0.34, 0.32, 0.28]);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    c.add(new THREE.BoxGeometry(0.5, 0.5, SHIP.long * 0.62).translate(Math.cos(a) * R * 0.965, Math.sin(a) * R * 0.965, 0), [0.12, 0.10, 0.09]);
  }
  for (const [x, y, w, h] of [[0, 15, 1, 20], [0, -15, 1, 20], [15, 0, 20, 1], [-15, 0, 20, 1]]) c.add(new THREE.BoxGeometry(w, h, 24).translate(x, y, half - 17), [0.36, 0.07, 0.04]);
  c.add(wedge(8, 5, 34, 1.15, 1.05).translate(0, -R - 1.6, -8), [0.12, 0.12, 0.12]);
  for (const s of [-1, 1]) {
    c.add(new THREE.BoxGeometry(0.2, 1.4, 30).translate(s * 4.35, -R - 1.4, -8), [1, 1, 1], [2.6, 1.5, 0.7]);
    c.add(new THREE.CylinderGeometry(2.4, 2.0, 9, 10).rotateX(Math.PI / 2).translate(s * (R + 3), -6, 26), STEEL);
    c.add(new THREE.BoxGeometry(6, 0.8, 2).translate(s * (R - 0.5), -6, 26), STEEL);
    c.add(new THREE.CircleGeometry(1.8, 12).translate(s * (R + 3), -6, 30.6), [1, 1, 1], [4.4, 1.6, 0.4]);
    c.add(new THREE.BoxGeometry(1.2, 1.2, 1.2).translate(s * R, 0, 0), STEEL, [4, 0.2, 0.1]);
    // Back plate for the screen on each flank.
    c.add(new THREE.BoxGeometry(1.2, 21, 76).translate(s * (R + 0.6), 1, -4), [0.05, 0.05, 0.05]);
  }
  return c.build();
}

/** Someone in a long coat, some with a lit umbrella. */
function walkerGeometry() {
  const c = new Parts();
  c.add(new THREE.CylinderGeometry(0.19, 0.31, 0.95, 6).translate(0, 0.82, 0), [1, 1, 1]);
  c.add(new THREE.CylinderGeometry(0.12, 0.25, 0.22, 6).translate(0, 1.38, 0), [1, 1, 1]);
  for (const s of [-1, 1]) {
    c.add(new THREE.BoxGeometry(0.12, 0.5, 0.14).translate(s * 0.1, 0.2, s * 0.09), [0.03, 0.03, 0.03]);
    c.add(new THREE.BoxGeometry(0.10, 0.62, 0.12).rotateX(s * 0.2).translate(s * 0.27, 1.08, 0), [1, 1, 1]);
  }
  c.add(new THREE.IcosahedronGeometry(0.13, 1).translate(0, 1.60, 0), [0.20, 0.12, 0.08]);
  c.add(new THREE.IcosahedronGeometry(0.14, 0).translate(0, 1.65, 0.03), [0.02, 0.02, 0.02]);
  c.add(new THREE.BoxGeometry(0.02, 1.0, 0.02).translate(0.2, 1.55, 0), STEEL);
  c.add(new THREE.ConeGeometry(0.66, 0.24, 8, 1, true).translate(0.1, 2.05, 0), [0.05, 0.05, 0.05], [-2, 0, 0]);
  return c.build();
}

/** Lit hull paint for anything with colour and lamps. */
const PAINT = /* glsl */ `
varying vec3 vWorld; varying vec3 vN; varying vec3 vColor; varying vec3 vLamp; varying vec3 vPart;
uniform sampler2D uNoise; uniform sampler2D uSky;
${HAZE}
${LIGHT}
void main() {
  vec3 n = normalize(vN), V = normalize(cameraPosition - vWorld);
  // Soot, chips and panel gaps, laid out in the thing's own space.
  vec2 skin = vPart.zy + vPart.xx * vec2(0.13, 0.71);
  vec4 g = texture2D(uNoise, skin * 0.021), g2 = texture2D(uNoise, skin * vec2(0.05, 0.31) + 0.4);
  vec2 gap = abs(fract(vPart.xz * vec2(0.42, 0.29) + 0.5) - 0.5) / vec2(0.42, 0.29), w = fwidth(vPart.xz);
  float line = 1.0 - 0.65 * max(smoothstep(0.05 + w.x, 0.02, gap.x) * step(w.x, 0.2), smoothstep(0.05 + w.y, 0.02, gap.y) * step(w.y, 0.2));
  float dirt = smoothstep(0.35, 0.8, g.r * 0.6 + g2.g * 0.5);
  vec3 paint = mix(vColor * (0.65 + 0.6 * g.b), vec3(0.05, 0.042, 0.035), dirt * 0.62) * line;
  float open = skyAt(vWorld);
  vec3 light = mix(vec3(0.20, 0.13, 0.09), vec3(0.62, 0.90, 1.02), n.y * 0.5 + 0.5) * (0.35 + 0.8 * open);
  light += vec3(2.4, 1.0, 0.40) * exp(-max(vWorld.y, 0.0) / 20.0) * 0.5 + neonAt(vWorld) * 0.9;
  light += vec3(13.0, 6.6, 2.9) * max(dot(n, uSun), 0.0) * sunAt(vWorld + vec3(0.0, 2.0, 0.0));
  vec3 c = paint * light;
  float f = 0.05 + 0.75 * pow(1.0 - max(dot(n, V), 0.0), 4.0);
  vec3 r = reflect(-V, n);
  vec3 sky = textureLod(uSky, vec2(atan(r.z, r.x) * 0.15915494 + 0.5, asin(clamp(r.y, -1.0, 1.0)) * 0.31830989 + 0.5), 3.0).rgb;
  c += mix(neonAt(vWorld + r * 9.0) * 0.8, sky, smoothstep(-0.15, 0.2, r.y) * open) * f * (1.0 - 0.7 * dirt);
  gl_FragColor = vec4(applyHaze(c + vLamp, vWorld, 1.0 - 0.35 * clamp(vLamp.r, 0.0, 1.0)), 1.0);
}`;

/** Cars from a table: two texels each. */
function table(cars) {
  const data = new Float32Array(cars.length * 8);
  cars.forEach((c, i) => {
    // Forward on axis 0 is -z; the shader works in plain coordinates.
    const f = c.lane.axis === 0 ? -1 : 1;
    data.set([c.phase * f, c.v * f, c.lane.o, c.lane.y ?? 0, c.size, c.police ? -1 : c.paint[0], c.paint[1], c.paint[2]], i * 8);
  });
  const t = new THREE.DataTexture(data, 2, cars.length, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}

/** Shared by the bodies and their lights. ROADS: rides an expressway instead of an avenue. */
const LOCATE = /* glsl */ `
precision highp float;
uniform sampler2D uCars; uniform vec4 uSlot[SLOTS]; uniform float uClock; uniform vec3 uEye; uniform float uTime;
#ifdef WAYS
uniform vec4 uWave[SLOTS]; uniform vec2 uSway[SLOTS];
const float W = 6.2831853 / 8192.0;
#endif
struct Car { vec3 at; float dir; float size; vec3 paint; float police; float axis; float slope; float seed; };
Car locate() {
  int id = gl_InstanceID % MANY, slot = gl_InstanceID / MANY;
  vec4 a = texelFetch(uCars, ivec2(0, id), 0), b = texelFetch(uCars, ivec2(1, id), 0), r = uSlot[slot];
  Car c;
  c.axis = r.y; c.size = b.x; c.paint = max(b.yzw, 0.0); c.police = step(b.y, -0.5); c.dir = sign(a.y); c.seed = float(id);
  float eye = c.axis > 0.5 ? uEye.x : uEye.z;
  float s = a.x + a.y * uClock;
  s = eye + mod(s - eye + LOOP * 0.5, LOOP) - LOOP * 0.5 + r.z * LOOP;
  float across, y;
  c.slope = 0.0;
  #ifdef WAYS
    vec4 w = uWave[slot]; vec2 sw = uSway[slot];
    across = r.x + sw.x * sin(7.0 * W * s + w.x) + sw.y * sin(19.0 * W * s + w.y) + a.z;
    c.slope = sw.x * 7.0 * W * cos(7.0 * W * s + w.x) + sw.y * 19.0 * W * cos(19.0 * W * s + w.y);
    y = r.w + 5.0 * sin(11.0 * W * s + w.z) + 1.4;
  #else
    across = r.x + a.z;
    y = a.w + (a.w > 20.0 ? sin(uClock * 0.9 + float(id) * 7.0) * 1.1 : 0.0);
  #endif
  c.at = c.axis > 0.5 ? vec3(s, y, across) : vec3(across, y, s);
  return c;
}
/** Model space (front at -z) to world. */
vec3 face(Car c, vec3 p) {
  vec2 f = normalize(vec2(c.slope, 1.0)) * c.dir; // (across, along)
  return c.axis > 0.5 ? vec3(-p.z * f.y - p.x * f.x, p.y, -p.z * f.x + p.x * f.y) : vec3(-p.z * f.x - p.x * f.y, p.y, -p.z * f.y + p.x * f.x);
}
vec3 siren(float seed, float side) {
  float t = fract(uTime * 1.9 + seed * 0.37);
  float on = step(0.5, fract(t * 6.0)) * (side < 0.0 ? step(t, 0.5) : step(0.5, t));
  return (side < 0.0 ? vec3(9.0, 0.35, 0.2) : vec3(0.3, 1.2, 10.0)) * on;
}
`;

function fleet(cars, slots, geometry, defines, uniforms, draw) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = geometry.index;
  for (const [k, v] of Object.entries(geometry.attributes)) g.setAttribute(k, v);
  g.instanceCount = 0;
  const u = { ...shared, uCars: { value: table(cars) }, uSlot: { value: Array.from({ length: slots }, () => new THREE.Vector4()) }, ...uniforms };
  if ('WAYS' in defines) {
    u.uWave = { value: Array.from({ length: slots }, () => new THREE.Vector4()) };
    u.uSway = { value: Array.from({ length: slots }, () => new THREE.Vector2()) };
  }
  const mesh = new THREE.Mesh(g, draw({ uniforms: u, defines: { MANY: cars.length, SLOTS: slots, LOOP: LOOP.toFixed(1), ...defines } }));
  mesh.frustumCulled = false;
  return { mesh, u, slots, many: cars.length, set(list, fill) { const n = Math.min(list.length, slots); for (let i = 0; i < n; i++) fill(u, i, list[i]); g.instanceCount = n * cars.length; } };
}

const bodyMaterial = (o) => new THREE.ShaderMaterial({
  ...o,
  vertexShader: /* glsl */ `
    ${LOCATE}
    attribute vec3 color; attribute vec3 aLamp; varying vec3 vWorld; varying vec3 vN; varying vec3 vColor; varying vec3 vLamp; varying vec3 vPart;
    void main() {
      Car c = locate();
      vPart = position + vec3(c.seed * 1.7, 0.0, 0.0);
      vWorld = c.at + face(c, position * c.size);
      vN = face(c, normal);
      vec3 paint = mix(c.paint, position.z < 0.0 ? vec3(0.62, 0.64, 0.66) : vec3(0.03, 0.04, 0.09), c.police);
      vColor = color.r > 0.9 ? mix(paint, vec3(dot(paint, vec3(0.33))), 0.35) * 0.55 : color;
      vLamp = aLamp.r < -0.5 ? (c.police > 0.5 ? siren(c.seed, aLamp.g) : vec3(0.0)) : aLamp;
      // Too far to make out: the lights alone carry on from here.
      gl_Position = distance(c.at, cameraPosition) > 950.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`,
  fragmentShader: PAINT,
});
const lightMaterial = (o) => new THREE.ShaderMaterial({
  ...additive, ...o,
  vertexShader: /* glsl */ `
    ${LOCATE}
    ${HAZE}
    varying vec2 vQ; varying vec3 vC;
    void main() {
      Car c = locate();
      vec3 ahead = face(c, vec3(0.0, 0.0, -1.0));
      vec3 v = c.at - cameraPosition;
      float d = length(v), toward = dot(ahead, -v / d);
      bool front = toward > 0.0;
      vec3 p = c.at + ahead * (front ? 5.4 : -5.4) * c.size;
      float size = max(front ? 7.5 : 5.0, d * 0.0050);
      vC = (front ? vec3(1.55, 1.18, 0.72) : vec3(1.5, 0.13, 0.05)) * (0.30 + 0.75 * abs(toward) + 0.55 * smoothstep(0.5, 0.0, abs(toward)));
      if (c.police > 0.5) { vC += siren(c.seed, -1.0) * 0.30 + siren(c.seed, 1.0) * 0.30; size *= 2.2; }
      vC *= smoothstep(16.0, 90.0, d) * exp(-hazeDepth(v) * 0.75) * (1.0 - smoothstep(2000.0, 2700.0, d)) * mix(1.0, min(1.0, 6.0 / size), 0.55);
      vQ = position.xy * 2.0;
      vec4 q = viewMatrix * vec4(p, 1.0);
      q.xy += position.xy * size;
      gl_Position = projectionMatrix * q;
    }`,
  fragmentShader: `varying vec2 vQ; varying vec3 vC; void main() { float r = max(0.0, 1.0 - length(vQ)); gl_FragColor = vec4(vC * (r * r * r + smoothstep(0.80, 0.92, r) * 1.1), 1.0); }`,
});

/** Instanced meshes placed from here, painted like the cars. */
const hullMaterial = () => new THREE.ShaderMaterial({
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec3 color; attribute vec3 aLamp; varying vec3 vWorld; varying vec3 vN; varying vec3 vColor; varying vec3 vLamp; varying vec3 vPart;
    void main() {
      vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vPart = position;
      vWorld = w.xyz; vN = mat3(instanceMatrix) * normal; vColor = color; vLamp = aLamp;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: PAINT,
});

const PEOPLE = 200;
const PACE = 256;
const walkerMaterial = (slots) => new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { ...shared, uSlot: { value: Array.from({ length: slots }, () => new THREE.Vector4()) }, uClock: { value: 0 }, uEye: { value: new THREE.Vector3() } },
  defines: { SLOTS: slots },
  vertexShader: /* glsl */ `
    uniform vec4 uSlot[SLOTS]; uniform float uClock; uniform vec3 uEye;
    ${HASH}
    attribute vec3 color; attribute vec3 aLamp; varying vec3 vWorld; varying vec3 vN; varying vec3 vColor; varying vec3 vLamp; varying vec3 vPart;
    void main() {
      int id = gl_InstanceID % ${PEOPLE}; vec4 r = uSlot[gl_InstanceID / ${PEOPLE}];
      float h = float(id), a = hash(vec2(h, 1.0)), b = hash(vec2(h, 2.0)), k = hash(vec2(h, 3.0)), dir = b < 0.5 ? -1.0 : 1.0;
      float eye = r.y > 0.5 ? uEye.x : uEye.z;
      float s = a * ${PACE}.0 + dir * uClock * (1.0 + 0.8 * k);
      s = eye + mod(s - eye + ${PACE / 2}.0, ${PACE}.0) - ${PACE / 2}.0 + r.z * ${PACE}.0;
      float across = r.x + (hash(vec2(h, 4.0)) < 0.5 ? -1.0 : 1.0) * (r.w - 6.0 + 5.4 * hash(vec2(h, 5.0)));
      vec3 at = r.y > 0.5 ? vec3(s, 0.05, across) : vec3(across, 0.05, s);
      vec3 p = position * (0.92 + 0.2 * k);
      p.y += abs(sin(uClock * 5.0 + h)) * 0.05;
      p.x += sin(uClock * 5.0 + h) * 0.04 * p.y;
      bool brolly = aLamp.r < -1.5, has = hash(vec2(h, 6.0)) < 0.45;
      if (brolly && !has) p = vec3(0.0);
      vPart = position * 6.0;
      vWorld = at + p; vN = normal;
      vec3 coat = 0.012 + 0.05 * vec3(hash(vec2(h, 7.0)), hash(vec2(h, 8.0)), hash(vec2(h, 9.0)));
      vColor = color.r > 0.9 ? coat : color;
      vLamp = brolly ? (k < 0.4 ? vec3(0.9, 0.18, 0.08) : k < 0.7 ? vec3(0.15, 0.7, 0.85) : vec3(0.8, 0.6, 0.35)) * 0.32 * smoothstep(-0.12, 0.10, position.y - 2.0) : vec3(0.0);
      gl_Position = distance(at, cameraPosition) > 330.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`,
  fragmentShader: PAINT,
});

const BIRDS = 46;
const FLOCKS = 9;
const birdMaterial = () => new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { ...shared, uFlock: { value: Array.from({ length: FLOCKS }, () => new THREE.Vector4()) } },
  vertexShader: /* glsl */ `
    uniform vec4 uFlock[${FLOCKS}]; uniform float uTime; varying vec3 vWorld;
    ${HASH}
    void main() {
      int id = gl_InstanceID % ${BIRDS}; vec4 f = uFlock[gl_InstanceID / ${BIRDS}];
      float h = float(id) + f.w * 100.0, k = hash(vec2(h, 1.0)), j = hash(vec2(h, 2.0)), t = uTime * (0.42 + 0.06 * k) + f.w * 40.0;
      float a = t + (k - 0.5) * 1.9, r = 13.0 + 11.0 * j + 5.0 * sin(t * 0.7 + h);
      vec3 at = f.xyz + vec3(cos(a) * r, sin(t * 0.9 + k * 3.0) * 9.0 + j * 8.0, sin(a) * r * 1.0);
      vec3 ahead = vec3(-sin(a), 0.15 * cos(t * 0.9 + k * 3.0), cos(a)), side = vec3(cos(a), 0.0, sin(a));
      float flap = sin(uTime * (9.0 + 4.0 * j) + h * 3.0) * (0.35 + 0.65 * step(0.0, sin(t * 3.0 + h)));
      vec3 p = position;
      p.y += abs(p.x) * flap * 0.8;
      vWorld = at + (side * p.x + vec3(0.0, 1.0, 0.0) * p.y - ahead * p.z) * 1.1;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`,
  fragmentShader: `varying vec3 vWorld; ${HAZE} void main() { gl_FragColor = vec4(applyHaze(vec3(0.012, 0.013, 0.015), vWorld, 1.0), 1.0); }`,
});

const SHELLS = 6;
const STARS = 190;
const fireworkMaterial = () => new THREE.ShaderMaterial({
  ...additive,
  uniforms: { ...shared, uShell: { value: Array.from({ length: SHELLS }, () => new THREE.Vector4(0, 0, 0, -99)) }, uHue: { value: Array.from({ length: SHELLS }, () => new THREE.Vector4()) } },
  vertexShader: /* glsl */ `
    uniform vec4 uShell[${SHELLS}]; uniform vec4 uHue[${SHELLS}]; uniform float uTime; varying vec2 vQ; varying vec3 vC;
    ${HAZE}
    ${HASH}
    void main() {
      int id = gl_InstanceID % ${STARS}, n = gl_InstanceID / ${STARS};
      vec4 s = uShell[n], hue = uHue[n];
      float t = uTime - s.w, h = float(id);
      float u = hash(vec2(h, 1.0)) * 2.0 - 1.0, a = hash(vec2(h, 2.0)) * 6.2831853, q = sqrt(1.0 - u * u);
      vec3 dir = vec3(cos(a) * q, u, sin(a) * q);
      vec3 p; float k, size;
      if (t < 1.2) { p = s.xyz - vec3(0.0, 170.0 * pow(1.0 - t / 1.2, 2.0), 0.0); k = id == 0 ? 1.4 : 0.0; size = 9.0; }
      else {
        float e = t - 1.2, ring = step(0.5, hue.w);
        dir = mix(dir, normalize(vec3(cos(a), 0.18 * u, sin(a))), ring);
        p = s.xyz + dir * 78.0 * (1.0 - exp(-e * 2.1)) * (0.78 + 0.25 * hash(vec2(h, 3.0))) - vec3(0.0, 7.0 * e * e, 0.0);
        k = exp(-e * 1.1) * 4.2 * smoothstep(3.4, 2.4, e) * (0.6 + 0.8 * step(0.4, hash(vec2(h, floor(e * 16.0)))));
        size = 7.0;
      }
      vec3 v = p - cameraPosition;
      float d = length(v);
      size = max(size, d * 0.0060);
      vC = mix(hue.rgb, vec3(1.6, 1.4, 1.1), exp(-max(t - 1.2, 0.0) * 5.0)) * k * exp(-hazeDepth(v) * 0.7);
      vQ = position.xy * 2.0;
      vec4 c = viewMatrix * vec4(p, 1.0);
      c.xy += position.xy * size;
      gl_Position = k > 0.0 && t < 5.0 ? projectionMatrix * c : vec4(2.0, 2.0, 2.0, 1.0);
    }`,
  fragmentShader: `varying vec2 vQ; varying vec3 vC; void main() { float r = max(0.0, 1.0 - length(vQ)); gl_FragColor = vec4(vC * (r * r * r + smoothstep(0.78, 0.92, r)), 1.0); }`,
});

export function createVehicles(screenMaterial, atlas, { light = false } = {}) {
  const group = new THREE.Group();
  const clock = { value: 0 };
  const eye = { value: new THREE.Vector3() };
  const car = carGeometry();
  const dot = new THREE.PlaneGeometry(1, 1);
  const tied = { uClock: clock, uEye: eye };
  const half = (axis, list) => list.filter((c) => c.lane.axis === axis);

  // How far out: avenues either side, and loops along them, for bodies and for lights.
  const near = light ? 1 : 2;
  const far = light ? 4 : 7;
  const loops = light ? 1 : 2;
  const fleets = [];
  for (const axis of [0, 1]) {
    fleets.push({ axis, lights: false, ...fleet(half(axis, CARS), near * 2, car, {}, tied, bodyMaterial) });
    fleets.push({ axis, lights: true, ...fleet(half(axis, CARS), far * 2 * (loops * 2 + 1), dot, {}, tied, lightMaterial) });
    fleets.push({ axis, way: true, lights: false, ...fleet(half(axis, ROAD_CARS), 2, car, { WAYS: 1 }, tied, bodyMaterial) });
    fleets.push({ axis, way: true, lights: true, ...fleet(half(axis, ROAD_CARS), 3 * (loops * 2 + 1), dot, { WAYS: 1 }, tied, lightMaterial) });
  }
  for (const f of fleets) { f.mesh.renderOrder = f.lights ? 6 : 0; group.add(f.mesh); }

  const instanced = (geometry, material, count) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = geometry.index;
    for (const [k, v] of Object.entries(geometry.attributes)) g.setAttribute(k, v);
    g.instanceCount = count;
    const m = new THREE.Mesh(g, material);
    m.frustumCulled = false;
    group.add(m);
    return m;
  };
  const walkSlots = 12;
  const walkers = instanced(walkerGeometry(), walkerMaterial(walkSlots), 0);
  walkers.material.uniforms.uClock = clock;
  walkers.material.uniforms.uEye = eye;
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 0, 0, 0.45, 1.15, 0, 0.1, 0, 0, -0.5, -1.15, 0, 0.1, 0, 0, 0.45], 3));
  const birds = instanced(wing, birdMaterial(), BIRDS * FLOCKS);
  const fireworks = instanced(dot, fireworkMaterial(), SHELLS * STARS);
  fireworks.renderOrder = 8;

  const hull = hullMaterial();
  const trains = new Batch(trainGeometry(), hull, 200, {});
  const ships = new Batch(airshipGeometry(), hull, 25, {});
  const panels = new Batch(dot, screenMaterial, 50, { aRect: 4, aA: 4, aB: 3 });
  group.add(trains.mesh, ships.mesh, panels.mesh);
  const rng = makeRng(60);
  const looks = Array.from({ length: 16 }, (_, i) => {
    const [a, b] = [[[1.0, 0.25, 0.10], [0.35, 0.05, 0.08]], [[0.25, 0.85, 1.0], [0.05, 0.12, 0.42]], [[1.0, 0.30, 0.65], [0.25, 0.05, 0.4]], [[1.0, 0.62, 0.22], [0.42, 0.10, 0.05]]][i % 4];
    return [...rng.pick(atlas.cells.board).rect, ...a, rng.next(), ...b];
  });

  let shot = 0;
  let shell = 0;
  let nextShell = 3;
  const api = {
    group,
    /** Called as a shell goes up, with how near it is, 0 to 1. */
    onFirework: null,
    /** @param at the ship's true position; origin where the drawing is centred */
    update(seed, time, at, origin, camera, dt) {
      clock.value = time;
      const cx = camera.position.x + origin.x;
      const cz = camera.position.z + origin.z;
      eye.value.set(at.x - origin.x, at.y, at.z - origin.z);
      for (const f of fleets) {
        const [side, o] = f.axis ? [cz, origin.z] : [cx, origin.x];
        const list = [];
        const rows = f.lights ? loops : 0;
        if (f.way) {
          const m0 = (side - (f.axis ? 1180 : -4)) / ROADS.gap;
          const ms = f.lights ? [Math.round(m0) - 1, Math.round(m0), Math.round(m0) + 1] : [Math.floor(m0), Math.floor(m0) + 1];
          for (const m of ms) for (let k = -rows; k <= rows; k++) list.push([expressway(seed, f.axis, m), k]);
          f.set(list, (u, i, [r, k]) => {
            u.uSlot.value[i].set(r.base - o, f.axis, k, r.y);
            u.uWave.value[i].set(...r.phase, 0);
            u.uSway.value[i].set(...r.sway);
          });
        } else {
          const i0 = blockIndex(seed, f.axis, side);
          const n = f.lights ? far : near;
          for (let i = i0 - n + 1; i <= i0 + n; i++) for (let k = -rows; k <= rows; k++) list.push([avenue(seed, f.axis, i), k]);
          f.set(list, (u, i, [r, k]) => u.uSlot.value[i].set(r.c - o, f.axis, k, r.half));
        }
      }

      const i0 = blockIndex(seed, 0, cx);
      const j0 = blockIndex(seed, 1, cz);
      const low = camera.position.y < 320;
      walkers.visible = low;
      if (low) {
        let n = 0;
        for (const axis of [0, 1]) {
          const base = axis ? j0 : i0;
          for (const i of [base, base + 1]) {
            const r = avenue(seed, axis, i);
            for (const k of [-1, 0, 1]) walkers.material.uniforms.uSlot.value[n++].set(r.c - (axis ? origin.z : origin.x), axis, k, r.half);
          }
        }
        walkers.geometry.instanceCount = n * PEOPLE;
      }
      const flocks = birds.material.uniforms.uFlock.value;
      for (let k = 0; k < FLOCKS; k++) {
        const i = i0 - 1 + (k % 3);
        const j = j0 - 1 + Math.floor(k / 3);
        const h = Math.abs(Math.sin(i * 12.9898 + j * 78.233 + seed % 100) * 43758.5453) % 1;
        flocks[k].set(avenue(seed, 0, i).c - origin.x, 66 + h * 130, avenue(seed, 1, j).c - origin.z, h);
      }

      // Fireworks go up somewhere ahead every few seconds, sometimes several at once.
      const u = fireworks.material.uniforms;
      nextShell -= dt;
      if (nextShell <= 0) {
        nextShell = Math.random() < 0.55 ? 0.35 + Math.random() * 0.5 : 3 + Math.random() * 6;
        if (!shot || Math.random() < 0.3) {
          camera.getWorldDirection(eyeAhead);
          const turn = Math.atan2(eyeAhead.x, -eyeAhead.z) + (Math.random() - 0.5) * 1.5;
          const far_ = 600 + Math.random() * 1100;
          show.set(camera.position.x + Math.sin(turn) * far_, 380 + Math.random() * 190, camera.position.z - Math.cos(turn) * far_);
          shot = 3 + Math.floor(Math.random() * 4);
        }
        shot--;
        u.uShell.value[shell].set(show.x + (Math.random() - 0.5) * 190, show.y + (Math.random() - 0.5) * 90, show.z + (Math.random() - 0.5) * 190, shared.uTime.value);
        const hue = [[2.6, 0.5, 0.18], [2.4, 1.3, 0.4], [0.4, 1.8, 2.4], [2.4, 0.4, 1.4], [0.6, 2.3, 0.9]][Math.floor(Math.random() * 5)];
        u.uHue.value[shell].set(...hue, Math.random() < 0.3 ? 1 : 0);
        shell = (shell + 1) % SHELLS;
        api.onFirework?.(Math.max(0, 1 - show.distanceTo(camera.position) / 1900));
      }

      trains.reset();
      const j1 = Math.round(cz / 320 / 4) * 4;
      for (let j = j1 - 8; j <= j1 + 8; j += 4) {
        const r = avenue(seed, 1, j);
        const s = j * 733 + TRAIN.speed * time;
        for (let k = -1; k <= 1; k++) {
          const mid = cx + ((((s - cx + TRAIN.loop / 2) % TRAIN.loop) + TRAIN.loop) % TRAIN.loop) - TRAIN.loop / 2 + k * TRAIN.loop;
          for (let c = 0; c < TRAIN.cars; c++) trains.add(mid + (c - (TRAIN.cars - 1) / 2) * TRAIN.car - origin.x, TRAIN.y, r.c - origin.z, 1, 1, 1, -Math.PI / 2, []);
        }
      }
      trains.commit();

      ships.reset();
      panels.reset();
      const a0 = Math.floor(cx / SHIP.tile);
      const b0 = Math.floor(cz / SHIP.tile);
      const p = {};
      for (let a = a0 - 2; a <= a0 + 2; a++) {
        for (let b = b0 - 2; b <= b0 + 2; b++) {
          airship(seed, a, b, time, p);
          const x = p.x - origin.x;
          const z = p.z - origin.z;
          ships.add(x, p.y, z, 1, 1, 1, p.yaw, []);
          const look = looks[(((a * 5 + b * 3) % 16) + 16) % 16];
          for (const s of [-1, 1]) {
            const off = s * (SHIP.fat / 2 + 1.35);
            panels.add(x + Math.cos(p.yaw) * off + Math.sin(p.yaw) * -4, p.y + 1, z - Math.sin(p.yaw) * off + Math.cos(p.yaw) * -4, 74, 19, 1, p.yaw + s * Math.PI / 2, look);
          }
        }
      }
      ships.commit();
      panels.commit();
    },
    rebase(dx, dz) { for (const s of fireworks.material.uniforms.uShell.value) { s.x += dx; s.z += dz; } show.x += dx; show.z += dz; },
  };
  return api;
}
const eyeAhead = new THREE.Vector3();
const show = new THREE.Vector3();
