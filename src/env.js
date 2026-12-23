/** Light and air shared by every material: one sun, one haze, one clock. */
import * as THREE from 'three';
import { makeRng } from './rng.js';

const az = THREE.MathUtils.degToRad(-13);
const el = THREE.MathUtils.degToRad(6.2);
export const SUN = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));

/** Tileable value noise in four independent channels. */
function noiseTexture(size = 256) {
  const rng = makeRng(41);
  const data = new Uint8Array(size * size * 4);
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(size * size);
    for (let o = 0, cells = 8 * (c + 1), amp = 1; o < 4; o++, cells *= 2, amp *= 0.55) {
      const grid = Float32Array.from({ length: cells * cells }, () => rng.next());
      const at = (x, y) => grid[(y % cells) * cells + (x % cells)];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const u = (x / size) * cells;
          const v = (y / size) * cells;
          const i = Math.floor(u);
          const j = Math.floor(v);
          const s = (u - i) ** 2 * (3 - 2 * (u - i));
          const t = (v - j) ** 2 * (3 - 2 * (v - j));
          const top = at(i, j) + (at(i + 1, j) - at(i, j)) * s;
          const low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * s;
          sum[y * size + x] += (top + (low - top) * t) * amp;
        }
      }
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of sum) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let i = 0; i < sum.length; i++) data[i * 4 + c] = ((sum[i] - lo) / (hi - lo)) * 255;
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const dot = (v) => {
  const t = new THREE.DataTexture(new Uint8Array(v), 1, 1);
  t.needsUpdate = true;
  return t;
};

/** Uniform objects are shared by reference, so setting a value here reaches every shader. */
export const shared = {
  uTime: { value: 0 },
  uSun: { value: SUN },
  uNoise: { value: noiseTexture() },
  /** Distance at which the built world has faded out. */
  uEdge: { value: 6400 },
  uSky: { value: dot([40, 60, 66, 255]) },
  /** Facade panels: see facade.js. */
  uShape: { value: null },
  uStuff: { value: null },
  /** Maps from above, centred near the player: see topo.js. */
  uTopo: { value: dot([0, 0, 0, 0]) },
  uGlow: { value: dot([0, 0, 0, 0]) },
  uTopoBox: { value: new THREE.Vector3(1e7, 1e7, 1 / 5120) },
};

export const HASH = /* glsl */ `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;

export const HAZE = /* glsl */ `
uniform vec3 uSun; uniform float uEdge; uniform sampler2D uSky;
vec3 skyIn(vec3 d, float lod) { return textureLod(uSky, vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5), lod).rgb; }
/** Dimmer than the sky behind it, so towers stand out dark against the evening. */
vec3 hazeColor(vec3 dir) {
  float s = max(dot(normalize(vec3(dir.x, max(dir.y, 0.0) * 0.8, dir.z)), uSun), 0.0);
  vec3 c = mix(vec3(0.050, 0.076, 0.084), vec3(0.142, 0.130, 0.114), pow(s, 3.0));
  c = mix(c, vec3(0.44, 0.29, 0.18), pow(s, 36.0) * 0.55);
  // Looking down it is the city's own light that fills the air.
  float low = smoothstep(-0.02, -0.55, dir.y);
  return mix(c, vec3(0.056, 0.038, 0.028), low * 0.80);
}
/** Optical depth to a point: air that thins with height, over a thin even haze. */
float hazeDepth(vec3 v) {
  const float H = 130.0;
  float y0 = max(cameraPosition.y, 0.0) / H, y1 = max(cameraPosition.y + v.y, 0.0) / H;
  float e0 = exp(-y0), e1 = exp(-y1), dy = y1 - y0;
  float m = abs(dy) < 0.02 ? 0.5 * (e0 + e1) : (e0 - e1) / dy;
  return length(v) * (m * 0.00078 + 0.000150);
}
float hazeAmount(vec3 v) { return 1.0 - exp(-hazeDepth(v)); }
/** The built world ends by melting into the sky. */
float hazeEdge(vec3 v) { return smoothstep(uEdge * 0.62, uEdge * 0.97, length(v.xz)); }
vec3 applyHaze(vec3 c, vec3 world, float through) {
  vec3 v = world - cameraPosition;
  vec3 dir = normalize(v);
  float edge = hazeEdge(v);
  c = mix(c, hazeColor(dir), hazeAmount(v) * through);
  return edge > 0.0 ? mix(c, skyIn(dir, 0.0), edge) : c;
}
`;

/** What the maps from above know about a point: sun, open sky and the neon nearby. */
export const LIGHT = /* glsl */ `
uniform sampler2D uTopo; uniform sampler2D uGlow; uniform vec3 uTopoBox;
vec2 topoUv(vec2 xz) { vec2 q = (xz - uTopoBox.xy) * uTopoBox.z; return vec2(q.x + 0.5, 0.5 - q.y); }
float topoIn(vec2 t) { vec2 e = abs(t - 0.5); return smoothstep(0.5, 0.45, max(e.x, e.y)); }
float sunAt(vec3 p) {
  vec2 t = topoUv(p.xz);
  float s = textureLod(uTopo, t, 0.0).r;
  return mix(smoothstep(40.0, 200.0, p.y), smoothstep(s - 4.0, s + 16.0, p.y), topoIn(t));
}
float skyAt(vec3 p) {
  vec2 t = topoUv(p.xz);
  vec4 h = textureLod(uTopo, t, 0.0);
  return mix(smoothstep(-60.0, 120.0, p.y), 0.55 * exp(-max(h.g - p.y, 0.0) / 46.0) + 0.45 * exp(-max(h.b - p.y, 0.0) / 80.0), topoIn(t));
}
vec3 neonAt(vec3 p) {
  vec2 t = topoUv(p.xz);
  vec4 g = textureLod(uGlow, t, 0.0) * topoIn(t);
  float k = (p.y - g.a / (g.r + g.g + g.b + 1e-4)) / 24.0;
  return g.rgb / (1.0 + k * k);
}
`;

/** Alpha in the scene buffer means "blurs with camera motion"; see-through things must not touch it. */
export const keepAlpha = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};
export const additive = { ...keepAlpha, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
