import * as THREE from 'three';
import { shared, HAZE, SUN } from './env.js';
import { makeRng } from './rng.js';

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
        vec3 horizon = mix(vec3(0.200, 0.235, 0.215), vec3(0.90, 0.56, 0.27), pow(s, 6.0));
        col = mix(col, horizon, exp(-up * 6.5));
        col += vec3(1.0, 0.55, 0.22) * pow(s, 22.0) * 0.55 + vec3(1.0, 0.70, 0.36) * pow(s, 260.0) * 2.6;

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

/** Things on the skyline are lit by haze more than by anything else. */
const skylineMaterial = () => new THREE.ShaderMaterial({
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec2 aLook;
    varying vec3 vWorld; varying vec3 vN; varying vec2 vWall; varying vec2 vLook;
    void main() {
      vec4 local = vec4(position, 1.0);
      vec3 n = normal;
      vWall = uv;
      vLook = aLook;
      #ifdef USE_INSTANCING
        local = instanceMatrix * local;
        n = normalize(mat3(instanceMatrix) * n);
        vWall = uv * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
      #endif
      vec4 w = modelMatrix * local;
      vWorld = w.xyz; vN = normalize(mat3(modelMatrix) * n);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec3 vN; varying vec2 vWall; varying vec2 vLook;
    ${HAZE}
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main() {
      vec3 dir = normalize(vWorld - cameraPosition);
      vec3 air = hazeColor(vec3(dir.x, max(dir.y, 0.0), dir.z));
      float rim = pow(max(dot(vN, uSun), 0.0), 2.0);
      vec3 c = vec3(0.022, 0.032, 0.036) + vec3(0.9, 0.5, 0.22) * rim * 0.5;
      vec2 g = vWall / vec2(9.0, 11.0), id = floor(g), f = fract(g);
      float lamp = step(0.93, hash(id + vLook.x * 91.0)) * step(0.25, f.x) * step(f.x, 0.75) * step(0.3, f.y) * step(f.y, 0.7);
      c += mix(vec3(1.0, 0.6, 0.28), vec3(0.6, 0.85, 1.0), step(0.8, hash(id.yx))) * lamp * 1.9;
      // Lowest storeys sink into the murk.
      float sink = smoothstep(320.0, -60.0, vWorld.y);
      gl_FragColor = vec4(mix(c, air, clamp(vLook.y + sink * 0.30, 0.0, 0.97)), 1.0);
    }`,
});

/** The far city: spires and the great disc. It keeps its distance, like mountains do. */
function buildSkyline() {
  const group = new THREE.Group();
  const rng = makeRng(2049);
  const mat = skylineMaterial();
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const spire = new THREE.CylinderGeometry(0.16, 0.6, 1, 6).translate(0, 0.5, 0);
  const lots = { box: [], spire: [] };
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const put = (kind, x, z, y, w, h, l, seed, air) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), seed * 2);
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, h, l));
    lots[kind].push([m.clone(), seed, air]);
  };
  for (let i = 0; i < 230; i++) {
    const a = rng.range(-1.45, 1.45);
    const dist = rng.range(1750, 3400);
    const far = (dist - 1750) / 1650;
    const x = Math.sin(a) * dist;
    const z = -Math.cos(a) * dist;
    const tall = Math.pow(rng.next(), 2.6);
    const h = 170 + tall * 640 + far * 130;
    const w = rng.range(60, 130) * (1 - tall * 0.35);
    const seed = rng.next();
    const air = 0.55 + far * 0.32;
    put('box', x, z, -160, w, h, w * rng.range(0.7, 1.2), seed, air);
    // Stepped shoulders, then a mast; only the giants get a true spire.
    let top = -160 + h;
    let tw = w;
    for (let k = rng.int(1, 3); k > 0; k--) {
      const th = h * rng.range(0.05, 0.16);
      tw *= rng.range(0.6, 0.85);
      put('box', x + rng.range(-0.12, 0.12) * w, z, top - 1, tw, th, tw, seed, air);
      top += th;
    }
    if (tall > 0.42) put('spire', x, z, top - 1, tw * 0.9, h * rng.range(0.12, 0.26), tw * 0.9, seed, air);
    if (tall > 0.12) put('box', x, z, top - 1, 4, h * rng.range(0.1, 0.32), 4, seed, air);
  }
  for (const [geo, list] of [[box, lots.box], [spire, lots.spire]]) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    const look = new Float32Array(list.length * 2);
    list.forEach(([mm, seed, air], i) => { mesh.setMatrixAt(i, mm); look.set([seed, air], i * 2); });
    mesh.geometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 2));
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  const profile = [
    [0, 118], [60, 116], [70, 96], [150, 84], [262, 52], [300, 34], [303, 24], [290, 16], [210, -8],
    [120, -30], [70, -48], [42, -90], [34, -190], [44, -330], [74, -440], [90, -520],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const disc = new THREE.LatheGeometry(profile.reverse(), 72);
  const uv = disc.attributes.uv;
  const pos = disc.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1900, (pos.getY(i) + Math.hypot(pos.getX(i), pos.getZ(i))) * 0.9);
  const n = uv.count;
  const look = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) look.set([0.37, 0.50], i * 2);
  disc.setAttribute('aLook', new THREE.BufferAttribute(look, 2));
  const mesh = new THREE.Mesh(disc, mat);
  mesh.position.set(170, 290, -2100);
  mesh.frustumCulled = false;
  group.add(mesh);
  return group;
}

export function createSky(renderer) {
  const map = bakeSky(renderer);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(map).texture;
  pmrem.dispose();

  const group = new THREE.Group();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(6000, 48, 24),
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
  group.add(dome, buildSkyline());

  return {
    group, environment, sun: SUN,
    update(camera) {
      group.position.set(camera.position.x, camera.position.y * 0.35, camera.position.z);
    },
  };
}
