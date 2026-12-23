import * as THREE from 'three';
import { shared, HAZE, SUN } from './env.js';

const QUAD_VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Paints the whole sky once, as an equirectangular HDR map. */
function bakeSky(renderer) {
  const target = new THREE.WebGLRenderTarget(2048, 1024, {
    type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter,
  });
  target.texture.mapping = THREE.EquirectangularReflectionMapping;
  target.texture.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.ShaderMaterial({
    uniforms: shared, depthTest: false, depthWrite: false, vertexShader: QUAD_VERT,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D uNoise;
      ${HAZE}
      float fbm(vec2 p) {
        float a = 0.0, w = 0.5;
        for (int i = 0; i < 5; i++) { a += w * textureLod(uNoise, p, 0.0).r; p = mat2(1.62, 1.17, -1.17, 1.62) * p + 0.17; w *= 0.52; }
        return a;
      }
      void main() {
        float lon = (vUv.x - 0.5) * 6.2831853, lat = (vUv.y - 0.5) * 3.14159265;
        // Matches three's equirectangular lookup: u = atan(z, x) / 2pi + 0.5
        vec3 dir = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
        float s = max(dot(dir, uSun), 0.0);
        float up = max(dir.y, 0.0);

        vec3 zenith = vec3(0.085, 0.165, 0.200);
        vec3 mid = vec3(0.205, 0.290, 0.275);
        vec3 col = mix(mid, zenith, smoothstep(0.02, 0.62, up));
        vec3 horizon = mix(vec3(0.200, 0.235, 0.215), vec3(0.74, 0.55, 0.36), pow(s, 6.0));
        col = mix(col, horizon, exp(-up * 6.5));
        col += vec3(1.0, 0.66, 0.36) * pow(s, 70.0) * 0.30 + vec3(1.0, 0.74, 0.42) * pow(s, 1400.0) * 5.0;

        // Broken cloud on a flat layer, lit from below and behind by the sun.
        vec2 p = dir.xz / (up + 0.10) * 0.058;
        float warp = fbm(p * 0.9 + 3.1);
        float d = fbm(p * vec2(1.0, 1.7) + warp * 0.24);
        float toSun = fbm((p - uSun.xz * 0.012) * vec2(1.0, 1.7) + warp * 0.24);
        float cover = smoothstep(0.485, 0.62, d) * smoothstep(0.02, 0.10, up);
        float edge = clamp((d - toSun) * 5.0 + 0.42, 0.0, 1.0);
        vec3 lit = mix(vec3(0.42, 0.43, 0.37), vec3(1.70, 1.05, 0.52), pow(s, 2.4));
        vec3 dark = mix(vec3(0.150, 0.190, 0.200), vec3(0.42, 0.29, 0.19), pow(s, 3.0));
        col = mix(col, mix(dark, lit, edge), cover * 0.82);

        // Below the horizon: haze over a lit city, which is what the hull and engine bells reflect.
        if (dir.y < 0.0) {
          vec3 deep = hazeColor(dir);
          float specks = pow(textureLod(uNoise, dir.xz / (-dir.y + 0.2) * 1.7, 0.0).a, 9.0);
          deep += vec3(1.0, 0.45, 0.16) * specks * 1.4;
          col = mix(horizon, deep, smoothstep(0.0, -0.10, dir.y));
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  renderer.setRenderTarget(target);
  renderer.render(scene, new THREE.Camera());
  renderer.setRenderTarget(null);
  mat.dispose();
  return target.texture;
}

export function createSky(renderer) {
  const map = bakeSky(renderer);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(map).texture;
  pmrem.dispose();

  const group = new THREE.Group();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(9000, 48, 24),
    new THREE.ShaderMaterial({
      uniforms: { uMap: { value: map } }, side: THREE.BackSide, depthWrite: false,
      vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir; uniform sampler2D uMap;
        void main() {
          vec3 d = normalize(vDir);
          vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
          gl_FragColor = vec4(textureLod(uMap, uv, 0.0).rgb, 1.0);
        }`,
    }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  group.add(dome);
  shared.uSky.value = map;

  return {
    group, environment, sun: SUN,
    update(camera) {
      group.position.copy(camera.position);
    },
  };
}
