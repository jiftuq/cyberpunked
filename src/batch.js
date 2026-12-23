import * as THREE from 'three';

const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const scale = new THREE.Vector3();
const euler = new THREE.Euler();
const mat = new THREE.Matrix4();

/** A refillable instanced mesh: reset, add as many as you like, commit. It grows when it has to. */
export class Batch {
  /** @param attrs per-instance attributes as { name: itemSize } */
  constructor(geometry, material, capacity, attrs) {
    this.geo = new THREE.BufferGeometry();
    this.geo.index = geometry.index;
    for (const [k, v] of Object.entries(geometry.attributes)) this.geo.setAttribute(k, v);
    this.names = Object.entries(attrs);
    this.stride = this.names.reduce((n, [, size]) => n + size, 0);
    this.capacity = capacity;
    this.mats = new Float32Array(capacity * 16);
    this.data = this.names.map(([, size]) => new Float32Array(capacity * size));
    this.mesh = new THREE.InstancedMesh(this.geo, material, 0);
    this.mesh.frustumCulled = false;
    this.count = 0;
    this.#attach();
  }

  #attach() {
    this.held = this.capacity;
    this.mesh.instanceMatrix = new THREE.InstancedBufferAttribute(this.mats, 16);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.attrs = this.names.map(([name, size], i) => {
      const a = new THREE.InstancedBufferAttribute(this.data[i], size);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
      return a;
    });
  }

  #grow() {
    this.capacity = Math.ceil(this.capacity * 1.6) + 16;
    const more = (old, size) => { const a = new Float32Array(this.capacity * size); a.set(old); return a; };
    this.mats = more(this.mats, 16);
    this.data = this.data.map((d, i) => more(d, this.names[i][1]));
  }

  reset() { this.count = 0; }

  /** Adds one instance; `data` lists each attribute's values in order. */
  add(x, y, z, w, h, l, yaw, data, pitch = 0, roll = 0) {
    if (this.count >= this.capacity) this.#grow();
    const e = this.mats;
    const o = this.count * 16;
    if (pitch || roll) {
      mat.compose(pos.set(x, y, z), quat.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ')), scale.set(w, h, l));
      mat.toArray(e, o);
    } else {
      const c = yaw ? Math.cos(yaw) : 1;
      const s = yaw ? Math.sin(yaw) : 0;
      e[o] = w * c; e[o + 1] = 0; e[o + 2] = -w * s; e[o + 3] = 0;
      e[o + 4] = 0; e[o + 5] = h; e[o + 6] = 0; e[o + 7] = 0;
      e[o + 8] = l * s; e[o + 9] = 0; e[o + 10] = l * c; e[o + 11] = 0;
      e[o + 12] = x; e[o + 13] = y; e[o + 14] = z; e[o + 15] = 1;
    }
    let k = 0;
    for (let a = 0; a < this.data.length; a++) {
      const size = this.names[a][1];
      const d = this.data[a];
      for (let i = 0; i < size; i++) d[this.count * size + i] = data[k++];
    }
    this.count++;
  }

  commit() {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (this.held !== this.capacity) {
      this.mesh.dispose();
      this.geo.dispose();
      this.#attach();
      return;
    }
    for (const a of [this.mesh.instanceMatrix, ...this.attrs]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.dispose();
    this.geo.dispose();
  }
}
