/** Light and air shared by every material: one sun, one haze, one clock. */
import * as THREE from 'three';
import { makeRng } from './rng.js';

const az = THREE.MathUtils.degToRad(-13);
const el = THREE.MathUtils.degToRad(4.2);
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

/** Uniform objects are shared by reference, so setting a value here reaches every shader. */
export const shared = {
  uTime: { value: 0 },
  uSun: { value: SUN },
  uNoise: { value: noiseTexture() },
};

export const HAZE = /* glsl */ `
uniform vec3 uSun;
vec3 hazeColor(vec3 dir) {
  float s = max(dot(normalize(vec3(dir.x, max(dir.y, 0.0) * 0.8, dir.z)), uSun), 0.0);
  vec3 c = mix(vec3(0.070, 0.122, 0.130), vec3(0.205, 0.205, 0.168), pow(s, 6.0));
  c = mix(c, vec3(0.84, 0.50, 0.235), pow(s, 34.0) * 0.70);
  float low = smoothstep(0.0, -0.42, dir.y);
  return mix(c, vec3(0.105, 0.058, 0.034), low * 0.88);
}
/** Aerial haze, thicker toward the streets. */
float hazeAmount(vec3 v) {
  float d = length(v);
  float low = 1.0 + 0.9 * smoothstep(20.0, -110.0, cameraPosition.y + v.y);
  return 1.0 - exp(-pow(d * 0.00128 * low, 1.18));
}
vec3 applyHaze(vec3 c, vec3 world, float through) {
  vec3 v = world - cameraPosition;
  float a = hazeAmount(v);
  return mix(c, hazeColor(normalize(v)), a * through);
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
