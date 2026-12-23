/** Sparks, wing vapour and the flecks of light that rush past. */
import * as THREE from 'three';
import { Batch } from './batch.js';
import { flareMaterial } from './materials.js';
import { additive, keepAlpha, shared } from './env.js';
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

/** Where the work is: a ring to fly through, on a column of light you can see from the far side of town. */
function createGoals() {
  const group = new THREE.Group();
  const material = (body) => new THREE.ShaderMaterial({
    ...additive, side: THREE.DoubleSide, uniforms: { uTime: shared.uTime, uTint: { value: new THREE.Vector3() } },
    vertexShader: `varying vec3 vP; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vP = position; vUv = uv; vec4 q = modelViewMatrix * vec4(position, 1.0); vV = q.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * q; }`,
    fragmentShader: `varying vec3 vP; varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uTime; uniform vec3 uTint; void main() { ${body} }`,
  });
  const column = new THREE.CylinderGeometry(9, 9, 1500, 20, 1, true).translate(0, 750, 0);
  const ring = new THREE.TorusGeometry(26, 0.9, 6, 56);
  const items = [0, 1, 2].map(() => {
    const g = new THREE.Group();
    const a = new THREE.Mesh(column, material(`
      float soft = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
      float rise = 0.55 + 0.45 * smoothstep(0.0, 0.3, abs(fract(vP.y / 90.0 - uTime * 0.7) - 0.5));
      gl_FragColor = vec4(uTint * soft * rise * smoothstep(1500.0, 200.0, vP.y) * smoothstep(20.0, 160.0, length(vV)) * 0.42, 1.0);`));
    const b = new THREE.Mesh(ring, material('gl_FragColor = vec4(uTint * (1.3 + 1.2 * step(0.5, fract(vUv.x * 14.0 - uTime * 0.8))), 1.0);'));
    const c = new THREE.Mesh(ring, b.material);
    c.scale.setScalar(0.72);
    for (const m of [a, b, c]) { m.frustumCulled = false; m.renderOrder = 8; }
    a.position.y = -80;
    g.add(a, b, c);
    group.add(g);
    return { g, b, c, tints: [a.material.uniforms.uTint.value, b.material.uniforms.uTint.value], column: a };
  });
  return {
    group,
    update(run, origin, clock) {
      const list = run.job ? [run.job.to] : run.offers;
      items.forEach((it, k) => {
        const t = list[k];
        it.g.visible = Boolean(t);
        if (!t) return;
        it.g.position.set(t.x - origin.x, t.y, t.z - origin.z);
        it.column.position.y = -t.y;
        it.b.rotation.y = clock * 0.8;
        it.c.rotation.y = -clock * 1.3;
        for (const c of it.tints) run.job ? c.set(0.28, 1.35, 1.2) : c.set(1.5, 0.78, 0.22);
      });
    },
  };
}

export function createEffects() {
  const goals = createGoals();
  const sparks = createSparks();
  const trails = createTrails();
  const flecks = createFlecks();
  const group = new THREE.Group();
  group.add(sparks.mesh, trails.group, flecks.mesh, goals.group);
  return { group, sparks, trails, flecks, goals };
}
