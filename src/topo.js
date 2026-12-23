/**
 * What the city looks like from straight above, drawn into two small maps around the player.
 * From them any shader can ask, in one or two texture reads: does the sun reach here, how much
 * sky is open, and what colour is the neon round about?
 */
import * as THREE from 'three';
import { shared, SUN } from './env.js';

export const LAYER = { solid: 1, neon: 2 };
const SPAN = 5120;
const N = 1024;
const TOP = 900;
const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function createTopo(renderer, scene) {
  const target = (n, type = THREE.HalfFloatType, extra = {}) => new THREE.WebGLRenderTarget(n, n, { type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...extra });
  const height = target(N, THREE.HalfFloatType, { depthBuffer: true });
  let [a, b] = [target(N), target(N)];
  const [mean, mean2, wide, wide2] = [target(256), target(256), target(128), target(128)];
  const out = target(N);
  const glow = target(512);

  const down = new THREE.OrthographicCamera(-SPAN / 2, SPAN / 2, SPAN / 2, -SPAN / 2, 1, TOP + 10);
  down.rotation.x = -Math.PI / 2;
  const heights = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: `varying float vY; void main() { vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying float vY; void main() { gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }`,
  });
  // Each sign becomes a soft pool of its own light, a little way out from its face. Alpha carries height.
  const pools = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      attribute vec4 aA; attribute vec3 aB; varying vec2 vQ; varying vec3 vC; varying float vY; varying float vR;
      void main() {
        vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 n = normalize(mat3(modelMatrix) * instanceMatrix[2].xyz);
        float area = length(instanceMatrix[0].xyz) * length(instanceMatrix[1].xyz);
        float r0 = 7.0 + sqrt(area) * 0.6;
        vR = r0; vY = c.y;
        vC = (aA.rgb * 0.75 + aB * 0.8) * min(area, 700.0) * 0.62;
        float reach = r0 * 5.0;
        c.xyz += n * r0;
        vQ = position.xy * 2.0 * reach;
        c.x += position.x * 2.0 * reach; c.z += position.y * 2.0 * reach;
        gl_Position = projectionMatrix * viewMatrix * c;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vQ; varying vec3 vC; varying float vY; varying float vR;
      void main() {
        float d = length(vQ), fade = smoothstep(vR * 5.0, vR * 1.5, d);
        vec3 c = vC / (d * d + vR * vR) * fade;
        gl_FragColor = vec4(c, (c.r + c.g + c.b) * vY);
      }`,
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const stage = new THREE.Scene();
  stage.add(quad);
  const flat = new THREE.Camera();
  const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const draw = (material, to) => { quad.material = material; renderer.setRenderTarget(to); renderer.render(stage, flat); };

  // Shadow height: how high you must be, at each spot, to see the sun. Doubling the reach each time.
  const flatSun = new THREE.Vector2(SUN.x, SUN.z);
  const slope = SUN.y / flatSun.length();
  flatSun.normalize();
  const first = pass(`varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uStep; uniform float uDrop;
    void main() { gl_FragColor = vec4(max(texture2D(tMap, vUv + uStep).r - uDrop, 0.0), 0.0, 0.0, 1.0); }`,
  { tMap: { value: height.texture }, uStep: { value: new THREE.Vector2() }, uDrop: { value: 0 } });
  const reach = pass(`varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uStep; uniform float uDrop;
    void main() {
      vec2 q = vUv + uStep;
      float far = max(abs(q.x - 0.5), abs(q.y - 0.5)) < 0.5 ? texture2D(tMap, q).r - uDrop : 0.0;
      gl_FragColor = vec4(max(texture2D(tMap, vUv).r, far), 0.0, 0.0, 1.0);
    }`, { tMap: { value: null }, uStep: { value: new THREE.Vector2() }, uDrop: { value: 0 } });
  const soften = pass(`varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uStep;
    void main() {
      float s = 0.0, w = 0.0;
      for (int i = -4; i <= 4; i++) { float k = exp(-float(i * i) / 9.0); s += texture2D(tMap, vUv + uStep * float(i)).r * k; w += k; }
      gl_FragColor = vec4(s / w, 0.0, 0.0, 1.0);
    }`, { tMap: { value: null }, uStep: { value: new THREE.Vector2() } });
  const join = pass(`varying vec2 vUv; uniform sampler2D tSun; uniform sampler2D tMean; uniform sampler2D tWide; uniform sampler2D tHeight;
    void main() { gl_FragColor = vec4(texture2D(tSun, vUv).r, texture2D(tMean, vUv).r, texture2D(tWide, vUv).r, texture2D(tHeight, vUv).r); }`,
  { tSun: { value: null }, tMean: { value: mean.texture }, tWide: { value: wide.texture }, tHeight: { value: height.texture } });

  const at = new THREE.Vector2(NaN, NaN);
  const clear = new THREE.Color();
  shared.uTopo.value = out.texture;
  shared.uGlow.value = glow.texture;

  return {
    /** Distance the player has moved since the last redraw. */
    stale: (x, z) => (Number.isNaN(at.x) ? Infinity : Math.max(Math.abs(at.x - x), Math.abs(at.y - z))),
    forget() { at.set(NaN, NaN); },
    render(x, z) {
      const texel = SPAN / N;
      at.set(Math.round(x / 80) * 80, Math.round(z / 80) * 80);
      down.position.set(at.x, TOP, at.y);
      down.updateMatrixWorld();
      renderer.getClearColor(clear);
      const alpha = renderer.getClearAlpha();
      renderer.setClearColor(0, 0);

      down.layers.set(LAYER.solid);
      scene.overrideMaterial = heights;
      renderer.setRenderTarget(height);
      renderer.render(scene, down);
      down.layers.set(LAYER.neon);
      scene.overrideMaterial = pools;
      renderer.setRenderTarget(glow);
      renderer.render(scene, down);
      scene.overrideMaterial = null;

      let len = texel * 1.6;
      const step = (m, l) => { m.uniforms.uStep.value.set(flatSun.x, -flatSun.y).multiplyScalar(l / SPAN); m.uniforms.uDrop.value = l * slope; };
      step(first, len);
      draw(first, a);
      for (let i = 0; i < 9; i++) {
        reach.uniforms.tMap.value = a.texture;
        step(reach, len);
        draw(reach, b);
        [a, b] = [b, a];
        len *= 2;
      }
      const blur = (from, via, to, k) => {
        soften.uniforms.tMap.value = from.texture;
        soften.uniforms.uStep.value.set(k / to.width, 0);
        draw(soften, via);
        soften.uniforms.tMap.value = via.texture;
        soften.uniforms.uStep.value.set(0, k / to.width);
        draw(soften, to);
      };
      blur(height, mean2, mean, 0.55);
      blur(mean, wide2, wide, 1.1);
      join.uniforms.tSun.value = a.texture;
      draw(join, out);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clear, alpha);
      shared.uTopoBox.value.set(at.x, at.y, 1 / SPAN);
    },
    maps: { height, out, glow },
  };
}
