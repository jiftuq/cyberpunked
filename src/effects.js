/** Sparks, wing vapour and the flecks of light that rush past. */
import * as THREE from 'three';
import { Batch } from './batch.js';
import { flareMaterial } from './materials.js';
import { additive, keepAlpha } from './env.js';
import { WINGTIPS } from './ship.js';
import { smoothstep } from './rng.js';

function createSparks(max = 320) {
  const batch = new Batch(new THREE.PlaneGeometry(1, 1), flareMaterial(), max, { aColor: 4 });
  batch.mesh.renderOrder = 9;
  const live = [];
  return {
    mesh: batch.mesh,
    burst(at, n, { color = [3, 1.3, 0.4], speed = 30, size = 1, life = 0.8, drift = [0, 0, 0] } = {}) {
      for (let i = 0; i < n && live.length < max; i++) {
        const a = Math.random() * Math.PI * 2;
        const u = Math.random() * 2 - 1;
        const s = Math.sqrt(1 - u * u);
        const v = speed * (0.25 + Math.random());
        live.push({
          x: at.x, y: at.y, z: at.z, vx: Math.cos(a) * s * v + drift[0], vy: u * v + drift[1], vz: Math.sin(a) * s * v + drift[2],
          t: 0, life: life * (0.4 + Math.random() * 0.8), size: size * (0.4 + Math.random()), color,
        });
      }
    },
    clear() { live.length = 0; },
    update(dt, camera) {
      batch.mesh.position.copy(camera.position);
      batch.reset();
      for (let i = live.length - 1; i >= 0; i--) {
        const p = live[i];
        p.t += dt;
        if (p.t >= p.life) { live.splice(i, 1); continue; }
        p.vy -= 22 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const k = 1 - p.t / p.life;
        batch.add(p.x - camera.position.x, p.y - camera.position.y, p.z - camera.position.z, 1, 1, 1, 0, [p.color[0] * k, p.color[1] * k * k, p.color[2] * k * k, p.size * (0.5 + 0.5 * k)]);
      }
      batch.commit();
    },
  };
}

function createTrails(length = 44) {
  const group = new THREE.Group();
  const material = new THREE.ShaderMaterial({
    ...keepAlpha, side: THREE.DoubleSide,
    vertexShader: `attribute float aA; varying float vA; void main() { vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying float vA; void main() { gl_FragColor = vec4(vec3(0.52, 0.47, 0.40), vA); }`,
  });
  const tips = WINGTIPS.map((tip) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(length * 6), 3));
    geo.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(length * 2), 1));
    const idx = [];
    for (let i = 0; i < length - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    group.add(mesh);
    return { tip, geo, points: [] };
  });
  const v = new THREE.Vector3();
  return {
    group,
    clear() { for (const t of tips) t.points.length = 0; },
    update(ship, camera, strength) {
      group.position.copy(camera.position);
      for (const t of tips) {
        v.copy(t.tip).applyMatrix4(ship.matrixWorld);
        t.points.unshift({ x: v.x, y: v.y, z: v.z, a: strength });
        if (t.points.length > length) t.points.pop();
        const p = t.geo.attributes.position;
        const a = t.geo.attributes.aA;
        for (let i = 0; i < length; i++) {
          const q = t.points[Math.min(i, t.points.length - 1)];
          const age = i / length;
          const w = 0.02 + age * 0.09;
          const x = q.x - camera.position.x;
          const y = q.y - camera.position.y;
          const z = q.z - camera.position.z;
          p.setXYZ(i * 2, x - w * 0.5, y - w, z);
          p.setXYZ(i * 2 + 1, x + w * 0.5, y + w, z);
          const alpha = q.a * (1 - age) ** 1.5 * 0.26 * smoothstep(3, 11, Math.hypot(x, y, z));
          a.setX(i * 2, alpha);
          a.setX(i * 2 + 1, alpha);
        }
        p.needsUpdate = a.needsUpdate = true;
      }
    },
  };
}

/** A box of flecks that wraps around the camera, each drawn as a short streak. */
function createFlecks(count = 520) {
  const seed = new Float32Array(count * 6);
  const end = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const r = [Math.random(), Math.random(), Math.random()];
    seed.set([...r, ...r], i * 6);
    end[i * 2 + 1] = 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(seed, 3));
  geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const uniforms = { uCam: { value: new THREE.Vector3() }, uMove: { value: new THREE.Vector3() }, uGain: { value: 1 } };
  const mesh = new THREE.LineSegments(geo, new THREE.ShaderMaterial({
    ...additive, uniforms,
    vertexShader: /* glsl */ `
      attribute float aEnd; uniform vec3 uCam; uniform vec3 uMove; uniform float uGain; varying vec3 vC;
      const vec3 BOX = vec3(110.0, 70.0, 190.0);
      void main() {
        vec3 p = (fract(position - uCam) - 0.5) * BOX;
        vec3 w = p + uMove * aEnd * (0.5 + position.x);
        float d = length(p);
        vec3 tone = mix(vec3(1.0, 0.72, 0.42), vec3(0.6, 0.85, 0.85), step(0.72, fract(position.y * 37.0)));
        vC = tone * (0.10 + 0.55 * pow(fract(position.x * 53.0), 5.0)) * smoothstep(95.0, 40.0, d) * smoothstep(7.0, 22.0, d) * uGain * (1.0 - 0.7 * aEnd);
        gl_Position = projectionMatrix * viewMatrix * vec4(w + cameraPosition, 1.0);
      }`,
    fragmentShader: `varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  const fold = (v, n) => (((v / n) % 1) + 1) % 1;
  return {
    mesh,
    update(camera, velocity, gain) {
      uniforms.uCam.value.set(fold(camera.position.x, 110), fold(camera.position.y, 70), fold(camera.position.z, 190));
      uniforms.uMove.value.copy(velocity).multiplyScalar(-0.022);
      uniforms.uGain.value = gain;
    },
  };
}

export function createEffects() {
  const sparks = createSparks();
  const trails = createTrails();
  const flecks = createFlecks();
  const group = new THREE.Group();
  group.add(sparks.mesh, trails.group, flecks.mesh);
  return { group, sparks, trails, flecks };
}
