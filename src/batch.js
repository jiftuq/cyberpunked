import * as THREE from 'three';

const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const scale = new THREE.Vector3();
const euler = new THREE.Euler();
const mat = new THREE.Matrix4();

/** A refillable instanced mesh: reset, add as many as you like, commit. */
export class Batch {
  /** @param attrs per-instance attributes as { name: itemSize } */
  constructor(geometry, material, capacity, attrs) {
    const geo = new THREE.BufferGeometry();
    geo.index = geometry.index;
    for (const [k, v] of Object.entries(geometry.attributes)) geo.setAttribute(k, v);
    this.attrs = Object.entries(attrs).map(([name, size]) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    });
    this.mesh = new THREE.InstancedMesh(geo, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.capacity = capacity;
    this.count = 0;
  }

  reset() { this.count = 0; }

  /** Adds one instance; `data` lists each attribute's values in order. */
  add(x, y, z, w, h, l, yaw, data, pitch = 0, roll = 0) {
    if (this.count >= this.capacity) return;
    mat.compose(pos.set(x, y, z), quat.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ')), scale.set(w, h, l));
    mat.toArray(this.mesh.instanceMatrix.array, this.count * 16);
    let k = 0;
    for (const a of this.attrs) {
      for (let i = 0; i < a.itemSize; i++) a.array[this.count * a.itemSize + i] = data[k++];
    }
    this.count++;
  }

  commit() {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    for (const a of [this.mesh.instanceMatrix, ...this.attrs]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
  }
}
