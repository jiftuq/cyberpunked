/**
 * From scene to screen: light in the air, camera motion blur, bloom, then a filmic grade.
 * The scene buffer's alpha marks what blurs. The ship writes 0 and stays sharp.
 */
import * as THREE from 'three';
import { shared, LIGHT } from './env.js';

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const LEVELS = 6;

const pass = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({
  vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra,
});

export function createPost(renderer, samples) {
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(tri);
  quad.frustumCulled = false;
  scene.add(quad);
  const draw = (material, target) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  };

  const hdr = (opts = {}) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, ...opts });
  const main = hdr({ depthBuffer: true, samples });
  main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  const blurred = hdr();
  const [fog, fog2] = [hdr(), hdr()];
  const mips = Array.from({ length: LEVELS }, () => hdr());

  // Walks each view ray through the maps from above: shafts of sun between towers, and neon hanging in the damp.
  const air = pass(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tDepth; uniform mat4 uUnproject; uniform float uShift; uniform vec3 uSun; uniform vec3 uFrom; uniform sampler2D uNoise; uniform float uTime;
    ${LIGHT}
    float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
    void main() {
      vec4 far = uUnproject * vec4(vec3(vUv, texture2D(tDepth, vUv).x) * 2.0 - 1.0, 1.0);
      vec3 ray = far.xyz / far.w;
      float len = length(ray);
      vec3 dir = ray / len;
      len = min(len, 1500.0);
      float s = max(dot(dir, uSun), 0.0);
      vec3 sun = vec3(1.0, 0.66, 0.38) * (0.04 + 0.15 * pow(s, 4.0) + 0.36 * pow(s, 24.0));
      float j = noise(gl_FragCoord.xy + uShift);
      vec3 sum = vec3(0.0);
      float thick = 0.0, was = 0.0;
      const int STEPS = 20;
      for (int i = 0; i < STEPS; i++) {
        float t = (float(i) + 0.3 + 0.7 * j) / float(STEPS);
        float d = len * t * (0.35 + 0.65 * t), step_ = d - was;
        was = d;
        vec3 p = uFrom + dir * d;
        float smoke = 0.55 + 0.9 * textureLod(uNoise, p.xz / 512.0 + vec2(uTime * 0.004, p.y * 0.004), 1.0).r;
        float rho = (exp(-max(p.y, 0.0) / 150.0) * 0.00125 + 0.00006) * smoke;
        thick += rho * step_;
        sum += (sun * sunAt(p) + neonAt(p) * 0.34) * rho * step_ * exp(-thick);
      }
      gl_FragColor = vec4(sum, 1.0);
    }`, {
    tDepth: { value: main.depthTexture }, uUnproject: { value: new THREE.Matrix4() }, uShift: { value: 0 }, uFrom: { value: new THREE.Vector3() },
    uSun: shared.uSun, uNoise: shared.uNoise, uTime: shared.uTime, uTopo: shared.uTopo, uGlow: shared.uGlow, uTopoBox: shared.uTopoBox,
  });
  const smooth = pass(/* glsl */ `
    varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel;
    void main() {
      vec3 c = vec3(0.0);
      for (int x = -1; x <= 2; x++) for (int y = -1; y <= 2; y++) c += texture2D(tMap, vUv + (vec2(x, y) - 0.5) * uTexel).rgb;
      gl_FragColor = vec4(c / 16.0, 1.0);
    }`, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } });

  const blur = pass(/* glsl */ `
    varying vec2 vUv; uniform sampler2D tAir;
    uniform sampler2D tColor; uniform sampler2D tDepth; uniform mat4 uReproject; uniform float uAmount; uniform float uShift;
    float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
    void main() {
      vec4 c = texture2D(tColor, vUv);
      float z = texture2D(tDepth, vUv).x;
      vec4 was = uReproject * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0);
      vec2 vel = (vUv - (was.xy / was.w * 0.5 + 0.5)) * uAmount * c.a;
      float len = length(vel);
      vel *= min(1.0, 0.055 / max(len, 1e-5));
      vec3 glow = texture2D(tAir, vUv).rgb;
      if (len < 0.0008) { gl_FragColor = vec4(c.rgb + glow, 1.0); return; }
      vec3 sum = c.rgb; float w = 1.0;
      float j = noise(gl_FragCoord.xy + uShift) - 0.5;
      for (int i = 0; i < 14; i++) {
        vec2 uv = vUv + vel * ((float(i) + 0.5 + j) / 14.0 - 0.5);
        vec4 s = texture2D(tColor, uv);
        // Skip the ship, so its hull never smears into the city.
        sum += s.rgb * s.a; w += s.a;
      }
      gl_FragColor = vec4(sum / w + glow, 1.0);
    }`, { tAir: { value: null }, tColor: { value: main.texture }, tDepth: { value: main.depthTexture }, uReproject: { value: new THREE.Matrix4() }, uAmount: { value: 1 }, uShift: { value: 0 } });

  const down = pass(/* glsl */ `
    varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel; uniform float uFirst;
    vec3 tap(vec2 o) {
      vec3 c = min(texture2D(tMap, vUv + o * uTexel).rgb, vec3(40.0));
      return mix(c, c / (1.0 + max(c.r, max(c.g, c.b)) * 0.35), uFirst);
    }
    void main() {
      vec3 c = tap(vec2(0.0)) * 0.125;
      c += (tap(vec2(-1, -1)) + tap(vec2(1, -1)) + tap(vec2(-1, 1)) + tap(vec2(1, 1))) * 0.125;
      c += (tap(vec2(-2, 0)) + tap(vec2(2, 0)) + tap(vec2(0, -2)) + tap(vec2(0, 2))) * 0.0625;
      c += (tap(vec2(-2, -2)) + tap(vec2(2, -2)) + tap(vec2(-2, 2)) + tap(vec2(2, 2))) * 0.03125;
      // Only light above mid grey blooms, with a soft shoulder.
      float l = max(c.r, max(c.g, c.b));
      gl_FragColor = vec4(mix(c, c * smoothstep(0.30, 1.30, l), uFirst), 1.0);
    }`, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });

  const up = pass(/* glsl */ `
    varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel;
    void main() {
      vec3 c = texture2D(tMap, vUv).rgb * 4.0;
      for (int x = -1; x <= 1; x += 2) {
        c += texture2D(tMap, vUv + vec2(x, 0) * uTexel).rgb * 2.0 + texture2D(tMap, vUv + vec2(0, x) * uTexel).rgb * 2.0;
        c += texture2D(tMap, vUv + vec2(x, 1) * uTexel).rgb + texture2D(tMap, vUv + vec2(x, -1) * uTexel).rgb;
      }
      gl_FragColor = vec4(c / 16.0 * 0.92, 1.0);
    }`, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } },
  { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });

  const grade = pass(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tColor; uniform sampler2D tBloom;
    uniform float uTime; uniform float uFringe; uniform float uHurt; uniform float uFade; uniform float uAspect;
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    vec3 film(vec3 x) {
      // ACES fit (Hill).
      x = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * x;
      x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081);
      return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * x, 0.0, 1.0);
    }
    void main() {
      vec2 q = vUv - 0.5;
      float r2 = dot(q * vec2(uAspect / 1.6, 1.0), q * vec2(uAspect / 1.6, 1.0));
      vec2 o = q * r2 * uFringe;
      vec3 c = vec3(texture2D(tColor, vUv - o).r, texture2D(tColor, vUv).g, texture2D(tColor, vUv + o).b);
      c += texture2D(tBloom, vUv).rgb * vec3(0.115, 0.100, 0.092);
      c *= 1.0 - 0.95 * smoothstep(0.12, 0.62, r2);
      c = film(c * 1.42);
      c = pow(c, vec3(1.0 / 2.2));
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.30);
      // Teal in the shadows, amber in the lights.
      float l = dot(c, vec3(0.30, 0.59, 0.11));
      c += mix(vec3(-0.004, 0.012, 0.016), vec3(0.020, 0.006, -0.016), smoothstep(0.1, 0.8, l));
      c = mix(vec3(l), c, 0.96);
      c = mix(c, vec3(0.62, 0.05, 0.02), uHurt * smoothstep(0.03, 0.36, r2));
      c += (hash(gl_FragCoord.xy + fract(uTime) * 511.0) - 0.5) * 0.030;
      gl_FragColor = vec4(c * uFade, 1.0);
    }`, {
    tColor: { value: blurred.texture }, tBloom: { value: mips[0].texture }, uTime: { value: 0 }, uFringe: { value: 0 },
    uHurt: { value: 0 }, uFade: { value: 1 }, uAspect: { value: 1.6 },
  });

  const viewProj = new THREE.Matrix4();
  const last = new THREE.Matrix4();
  const still = new THREE.Matrix4();
  let primed = false;

  return {
    uniforms: grade.uniforms,
    resize(w, h) {
      main.setSize(w, h);
      blurred.setSize(w, h);
      for (const f of [fog, fog2]) f.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
      mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
      grade.uniforms.uAspect.value = w / h;
      primed = false;
    },
    /** Forget the previous camera, after a cut. */
    cut() { primed = false; },
    /** @param shutter exposure as a multiple of this frame's length; 0 turns the blur off */
    render(world, view, shutter) {
      renderer.setRenderTarget(main);
      renderer.render(world, view);
      viewProj.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse);
      if (!primed) { last.copy(viewProj); primed = true; }
      // Done in double precision here, so distance travelled never costs accuracy.
      blur.uniforms.uReproject.value.copy(viewProj).invert().premultiply(last);
      blur.uniforms.uAmount.value = shutter;
      blur.uniforms.uShift.value = (blur.uniforms.uShift.value + 5.588) % 64;
      last.copy(viewProj);

      // Rays from the camera itself, so nothing here grows with distance travelled.
      const u = air.uniforms;
      still.copy(view.matrixWorld).setPosition(0, 0, 0);
      u.uUnproject.value.copy(still).multiply(view.projectionMatrixInverse);
      u.uFrom.value.setFromMatrixPosition(view.matrixWorld);
      u.uShift.value = blur.uniforms.uShift.value;
      draw(air, fog);
      smooth.uniforms.tMap.value = fog.texture;
      smooth.uniforms.uTexel.value.set(1 / fog.width, 1 / fog.height);
      draw(smooth, fog2);
      blur.uniforms.tAir.value = fog2.texture;
      draw(blur, blurred);

      let src = blurred;
      mips.forEach((m, i) => {
        down.uniforms.tMap.value = src.texture;
        down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        down.uniforms.uFirst.value = i === 0 ? 1 : 0;
        draw(down, m);
        src = m;
      });
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      for (let i = LEVELS - 1; i > 0; i--) {
        up.uniforms.tMap.value = mips[i].texture;
        up.uniforms.uTexel.value.set(1 / mips[i].width, 1 / mips[i].height);
        draw(up, mips[i - 1]);
      }
      renderer.autoClear = auto;
      draw(grade, null);
    },
  };
}
