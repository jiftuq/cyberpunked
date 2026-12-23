/** The city's shaders. All write linear HDR; tone mapping happens at the end, in post.js. */
import * as THREE from 'three';
import { shared, HAZE, keepAlpha, additive } from './env.js';

const HASH = /* glsl */ `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;

/** Concrete, steel and ten thousand lit windows. aData: seed, lit share, warmth, style. */
export const buildingMaterial = (round = false) => new THREE.ShaderMaterial({
  uniforms: shared,
  defines: round ? { ROUND: 1 } : {},
  vertexShader: /* glsl */ `
    attribute vec4 aData;
    varying vec3 vWorld; varying vec3 vN; varying vec3 vNo; varying vec2 vWall; varying vec2 vSize; varying vec4 vData;
    void main() {
      vec3 dims = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      #ifdef ROUND
        vSize = vec2(3.14159 * dims.x, dims.y);
      #else
        vSize = vec2(abs(normal.x) > 0.5 ? dims.z : dims.x, abs(normal.y) > 0.5 ? dims.z : dims.y);
      #endif
      vWall = uv * vSize;
      vNo = normal;
      vData = aData;
      vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (normal / (dims * dims)));
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec3 vN; varying vec3 vNo; varying vec2 vWall; varying vec2 vSize; varying vec4 vData;
    uniform sampler2D uNoise; uniform float uTime;
    ${HAZE}
    ${HASH}
    vec3 lamps(vec2 g, float s, float seed, float lit, float warm) {
      vec2 q = g / s, id = floor(q), f = fract(q);
      float r = hash(id + seed * 517.0);
      // Whole floors and stairwells go dark together.
      float block = hash(floor(id / vec2(7.0, 3.0)) + seed * 131.0);
      float on = step(1.0 - lit * (0.12 + 1.5 * block * block * block), r);
      float shape = smoothstep(0.18, 0.26, f.x) * smoothstep(0.82, 0.74, f.x) * smoothstep(0.34, 0.40, f.y) * smoothstep(0.78, 0.72, f.y);
      // Glazing bars and a brighter ceiling line, seen only up close.
      shape *= mix(1.0, 0.35 + 0.9 * smoothstep(0.35, 0.8, f.y), step(s, 1.5)) * mix(1.0, smoothstep(0.02, 0.05, abs(f.x - 0.5)), step(s, 1.5));
      float k = hash(id.yx + seed * 77.0);
      vec3 c = mix(vec3(1.0, 0.46, 0.15), vec3(1.0, 0.74, 0.42), k);
      c = mix(c, vec3(0.55, 0.85, 1.0), step(0.80 + warm * 0.17, k));
      c = mix(c, vec3(1.0, 0.10, 0.06), step(0.965, hash(id + 9.7 + seed)));
      return c * on * shape * (0.22 + 4.4 * pow(hash(id + 3.3 + seed), 4.0));
    }
    void main() {
      float seed = vData.x, style = vData.w;
      vec3 v = vWorld - cameraPosition;
      vec4 grime = texture2D(uNoise, vWall * 0.013 + seed * 7.0);
      vec3 base = mix(vec3(0.013, 0.0165, 0.018), vec3(0.026, 0.0195, 0.0145), vData.z) * (0.30 + 1.35 * grime.r * grime.r);
      vec3 glow = vec3(0.0);
      float roof = step(0.5, vNo.y);

      vec2 cell = style > 0.5 && style < 1.5 ? vec2(3.1, 3.3) : vec2(1.75, 3.3);
      vec2 g = vWall / cell;
      vec2 fw = fwidth(g);
      float coarse = max(fw.x, fw.y);
      if (abs(vNo.y) < 0.5) {
        // Structure: floor slabs, piers, and a recess under each slab.
        float near = smoothstep(0.45, 0.12, coarse);
        vec2 f = fract(g);
        float slab = smoothstep(0.16, 0.10, f.y);
        float under = smoothstep(0.62, 1.0, f.y);
        float pier = smoothstep(0.80, 0.90, abs(fract(g.x * 0.25) - 0.5) * 2.0);
        base *= mix(1.0, (1.0 + 0.9 * slab) * (1.0 - 0.45 * under) * (1.0 + 0.7 * pier) * 0.9, near);
        // Cladding: no two bays quite match, and rain has streaked them all.
        base *= mix(1.0, 0.55 + 1.35 * hash(floor(g / vec2(5.0, 1.0)) + seed * 57.0), near * 0.8);
        base *= 0.72 + 0.56 * texture2D(uNoise, vec2(vWall.x * 0.045 + seed, vWall.y * 0.004)).b;
        if (style < 1.8) {
          // Windows coarsen with distance and never drop under a pixel, so far towers glitter instead of shimmer.
          float lod = max(log2(max(coarse * 2.1, 1.0)), 0.0), l = floor(lod);
          vec3 a = lamps(g, exp2(l), seed, vData.y, vData.z);
          vec3 b = lamps(g, exp2(l + 1.0), seed, vData.y, vData.z);
          glow += mix(a, b, smoothstep(0.3, 0.9, lod - l)) * (1.0 + 0.5 * min(lod, 2.0));
        }
      } else {
        base *= 0.8 + 0.8 * step(0.5, texture2D(uNoise, vWall * 0.06).g);
      }

      // Teal sky from above, orange street from below, a low sun ahead.
      float h = vWorld.y;
      vec3 light = mix(vec3(0.42, 0.44, 0.42), vec3(1.7, 2.35, 2.35), vN.y * 0.5 + 0.5);
      light += vec3(7.5, 2.7, 0.90) * exp(-max(h + 122.0, 0.0) / 26.0) * (0.35 + grime.g);
      float facing = max(dot(vN, uSun), 0.0);
      light += vec3(13.0, 6.6, 2.7) * facing * smoothstep(-40.0, 130.0, h);
      // Unseen signs tint patches of wall.
      vec4 spill = texture2D(uNoise, vec2(vWorld.x + vWorld.z, h * 1.3) * 0.0042 + seed);
      vec3 tint = mix(vec3(1.0, 0.12, 0.05), vec3(0.05, 0.55, 0.62), step(0.52, spill.g));
      light += tint * pow(spill.r, 5.0) * 19.0 * smoothstep(90.0, -60.0, h) * (1.0 - roof);

      vec3 c = base * light;
      // Edges facing the sun catch it.
      float edge = pow(1.0 - abs(dot(normalize(v), vN)), 5.0);
      c += vec3(0.75, 0.40, 0.17) * edge * pow(max(dot(normalize(v), uSun), 0.0), 3.0) * 0.30;
      c = applyHaze(c + glow, vWorld, 1.0 - 0.30 * clamp(dot(glow, vec3(0.4)), 0.0, 1.0));
      // The end of the built world is always lost in haze.
      vec3 dir = normalize(v);
      c = mix(c, hazeColor(dir), smoothstep(1050.0, 1380.0, length(v)) * 0.94);
      gl_FragColor = vec4(c, 1.0);
    }`,
});

/** Neon. aRect: atlas cell; aA and aB: tube and panel colours; aA.w: flicker seed. */
export const signMaterial = (texture) => new THREE.ShaderMaterial({
  uniforms: { ...shared, uMap: { value: texture } },
  vertexShader: /* glsl */ `
    attribute vec4 aRect; attribute vec4 aA; attribute vec3 aB;
    varying vec3 vWorld; varying vec2 vUv; varying vec3 vA; varying vec3 vB; varying float vOn;
    uniform float uTime;
    void main() {
      vUv = aRect.xy + uv * aRect.zw;
      vA = aA.rgb; vB = aB;
      float t = uTime * 9.0 + aA.w * 100.0;
      vOn = aA.w > 0.90 ? 0.35 + 0.65 * step(-0.35, sin(t) * sin(t * 2.7) + sin(t * 0.31)) : 1.0;
      vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vUv; varying vec3 vA; varying vec3 vB; varying float vOn;
    uniform sampler2D uMap;
    ${HAZE}
    void main() {
      vec2 m = texture2D(uMap, vUv).rg;
      vec3 c = vec3(0.008) + (vB * m.g * 0.85 + vA * m.r * 2.7) * vOn;
      float d = length(vWorld - cameraPosition);
      c = applyHaze(c, vWorld, 0.72);
      c = mix(c, hazeColor(normalize(vWorld - cameraPosition)), smoothstep(1050.0, 1380.0, d) * 0.94);
      gl_FragColor = vec4(c, 1.0);
    }`,
});

/** Solid light: strips, beacons, laser beams. aColor.w is a blink rate. */
export const glowMaterial = () => new THREE.ShaderMaterial({
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec4 aColor; varying vec3 vWorld; varying vec3 vC; uniform float uTime;
    void main() {
      // Positive rates blink, negative ones breathe.
      float wave = sin(uTime * aColor.w);
      vC = aColor.rgb * (aColor.w > 0.0 ? 0.25 + 0.75 * step(0.0, wave) : aColor.w < 0.0 ? 0.8 + 0.5 * wave : 1.0);
      vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec3 vC;
    ${HAZE}
    void main() {
      float d = length(vWorld - cameraPosition);
      vec3 c = applyHaze(vC, vWorld, 0.7);
      gl_FragColor = vec4(mix(c, hazeColor(normalize(vWorld - cameraPosition)), smoothstep(1050.0, 1380.0, d) * 0.94), 1.0);
    }`,
});

/** Wet elevated highway. uv.x runs across in metres, uv.y along. */
export const roadMaterial = () => new THREE.ShaderMaterial({
  uniforms: shared, side: THREE.DoubleSide,
  vertexShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vRoad;
    void main() { vRoad = uv; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vRoad;
    uniform sampler2D uNoise;
    ${HAZE}
    void main() {
      vec3 v = vWorld - cameraPosition;
      float x = vRoad.x, ax = abs(x);
      float wet = texture2D(uNoise, vRoad * vec2(0.020, 0.006)).r;
      vec3 c = vec3(0.014, 0.016, 0.018) * (0.6 + wet);
      // Sky and signs smeared down the wet surface toward the viewer.
      float graze = pow(1.0 - abs(normalize(v).y), 3.0);
      c += hazeColor(normalize(vec3(v.x, 0.02, v.z))) * graze * smoothstep(0.35, 0.8, wet) * 0.55;
      float fx = fwidth(x);
      float dash = step(0.55, fract(vRoad.y / 14.0));
      float lanes = 0.0;
      for (int i = 0; i < 3; i++) lanes += smoothstep(0.16 + fx, 0.10, abs(ax - 3.9 - 3.7 * float(i))) * dash;
      lanes += smoothstep(0.2 + fx, 0.12, abs(ax - 0.6));
      c += vec3(0.24, 0.18, 0.10) * min(lanes, 1.0) * 0.5;
      // Barrier: a dark lip with a lit rail.
      float edge = smoothstep(14.4, 14.7, ax);
      c = mix(c, vec3(0.018), edge);
      c += vec3(1.3, 0.62, 0.20) * smoothstep(14.7, 14.8, ax) * smoothstep(15.15, 15.05, ax) * 0.9 * step(0.12, fract(vRoad.y / 9.0));
      c = applyHaze(c, vWorld, 1.0);
      gl_FragColor = vec4(mix(c, hazeColor(normalize(v)), smoothstep(1050.0, 1380.0, length(v)) * 0.94), 1.0);
    }`,
});

/** The street level far below: blocks of dark roof with light leaking out between them. */
export const groundMaterial = (origin) => new THREE.ShaderMaterial({
  uniforms: { ...shared, uOrigin: { value: origin } },
  vertexShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vG; uniform vec2 uOrigin;
    void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; vG = position.xz + uOrigin; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vG; uniform sampler2D uNoise; uniform float uTime;
    ${HAZE}
    ${HASH}
    void main() {
      vec2 st = abs(fract(vG / vec2(74.0, 58.0)) - 0.5) * vec2(74.0, 58.0);
      float street = smoothstep(9.0, 0.0, min(37.0 - st.x, 29.0 - st.y));
      float n = texture2D(uNoise, vG * 0.0031).r;
      vec3 c = vec3(0.020, 0.018, 0.017) + vec3(0.85, 0.36, 0.11) * street * (0.12 + 0.75 * n * n);
      // Low roofs between the streets, picked out by the light around them.
      vec2 lot = floor(vG / vec2(18.5, 14.5));
      c *= 0.45 + 0.9 * hash(mod(lot, 613.0));
      c += vec3(0.30, 0.12, 0.04) * smoothstep(0.55, 0.85, texture2D(uNoise, vG * 0.0017 + 0.3).g) * 0.5;
      vec2 q = vG / 1.6;
      float fw = max(fwidth(q.x), fwidth(q.y));
      float s = exp2(floor(max(log2(max(fw * 1.7, 1.0)), 0.0)));
      vec2 id = floor(q / s);
      float r = hash(mod(id, 971.0));
      vec3 lamp = mix(vec3(1.0, 0.55, 0.20), vec3(0.9, 0.12, 0.10), step(0.6, hash(mod(id.yx, 733.0))));
      lamp = mix(lamp, vec3(0.3, 0.9, 0.85), step(0.93, hash(mod(id.yx, 733.0))));
      c += lamp * step(0.955, r) * (0.3 + 3.0 * pow(hash(mod(id + 5.0, 557.0)), 3.0)) * smoothstep(0.5, 0.2, length(fract(q / s) - 0.5));
      vec3 v = vWorld - cameraPosition;
      gl_FragColor = vec4(mix(applyHaze(c, vWorld, 0.92), hazeColor(normalize(v)), smoothstep(900.0, 1380.0, length(v))), 1.0);
    }`,
});

/** Hover cars. Vertex colour is paint, aLamp is what glows; aTint recolours the paint. */
export const carMaterial = () => new THREE.ShaderMaterial({
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec3 color; attribute vec3 aLamp; attribute vec4 aTint;
    varying vec3 vWorld; varying vec3 vN; varying vec3 vC; varying vec3 vL;
    void main() {
      vC = color * aTint.rgb; vL = aLamp * aTint.w;
      vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vWorld = w.xyz; vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec3 vN; varying vec3 vC; varying vec3 vL;
    ${HAZE}
    void main() {
      vec3 v = normalize(vWorld - cameraPosition);
      vec3 light = mix(vec3(0.30, 0.18, 0.11), vec3(0.42, 0.56, 0.56), vN.y * 0.5 + 0.5) + vec3(1.7, 0.95, 0.42) * max(dot(vN, uSun), 0.0);
      light += vec3(0.30, 0.28, 0.24) * max(-v.z * -vN.z, 0.0);
      vec3 r = reflect(v, vN);
      vec3 c = vC * light + hazeColor(r) * pow(1.0 - abs(dot(v, vN)), 4.0) * 0.6;
      gl_FragColor = vec4(applyHaze(c + vL, vWorld, 1.0 - 0.35 * step(0.01, dot(vL, vec3(1.0)))), 1.0);
    }`,
});

/** Steam: soft cards that rise, swell and thin out. aPuff: seed, size, rise, warmth. */
export const steamMaterial = () => new THREE.ShaderMaterial({
  ...keepAlpha,
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec4 aPuff; varying vec2 vQ; varying float vA; varying vec3 vWorld; varying vec2 vS; varying float vWarm;
    uniform float uTime;
    void main() {
      float life = fract(uTime * 0.085 + aPuff.x);
      vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      c.y += life * aPuff.z; c.x += life * life * aPuff.z * 0.22;
      float size = aPuff.y * (0.35 + 1.25 * life);
      vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      vec3 w = c.xyz + (right * position.x + up * position.y) * size;
      vQ = position.xy * 2.0; vWorld = w; vS = vec2(aPuff.x * 13.0, aPuff.x * 7.0 - life * 0.25); vWarm = aPuff.w;
      vA = smoothstep(0.0, 0.12, life) * smoothstep(1.0, 0.35, life) * smoothstep(8.0, 45.0, distance(w, cameraPosition));
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec2 vQ; varying float vA; varying vec3 vWorld; varying vec2 vS; varying float vWarm;
    uniform sampler2D uNoise;
    ${HAZE}
    void main() {
      float n = texture2D(uNoise, vQ * 0.16 + vS).r * 0.65 + texture2D(uNoise, vQ * 0.35 - vS).g * 0.35;
      float a = smoothstep(1.0, 0.1, length(vQ)) * smoothstep(0.32, 0.72, n) * vA;
      vec3 c = mix(vec3(0.185, 0.215, 0.210), vec3(0.55, 0.29, 0.14), vWarm) * (0.55 + 1.0 * n);
      gl_FragColor = vec4(applyHaze(c, vWorld, 1.0), a * 0.72);
    }`,
});

/** Additive soft dot, for lamps, engine bloom and sparks. aColor.w is size. */
export const flareMaterial = () => new THREE.ShaderMaterial({
  ...additive,
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec4 aColor; varying vec2 vQ; varying vec3 vC;
    void main() {
      vec4 c = viewMatrix * modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      vQ = position.xy * 2.0; vC = aColor.rgb;
      c.xy += position.xy * aColor.w;
      gl_Position = projectionMatrix * c;
    }`,
  fragmentShader: /* glsl */ `
    varying vec2 vQ; varying vec3 vC;
    void main() { float r = max(0.0, 1.0 - length(vQ)); gl_FragColor = vec4(vC * (r * r * r), 1.0); }`,
});
