/**
 * Eight 32 x 32 m panels of building skin, painted as height and material, then baked to
 * normals and shade on the GPU. Shaders tile and mix them, so towers carry detail down to a few centimetres.
 */
import * as THREE from 'three';
import { makeRng } from './rng.js';

const TILE = 32;
const F = 3.2; // storey
export const LAYERS = 8;

/** Draws in metres, y up, wrapping at the sides. z: 0 is the deepest recess, 1 the outermost edge. */
class Panel {
  constructor(size, seed) {
    this.k = size / TILE;
    this.size = size;
    this.r = makeRng(seed);
    [this.a, this.b] = [0, 1].map(() => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      return c.getContext('2d', { willReadFrequently: false });
    });
  }

  #each(x, w, draw) {
    for (const o of x < 0 ? [0, TILE] : x + w > TILE ? [0, -TILE] : [0]) draw((x + o) * this.k);
  }

  box(x, y, w, h, z, tone = 0.5, { glass = 0, metal = 0, lamp = 0 } = {}) {
    const { k, size } = this;
    const py = size - (y + h) * k;
    this.#each(x, w, (px) => {
      this.a.fillStyle = `rgb(${z * 255 | 0},${lamp * 255 | 0},0)`;
      this.a.fillRect(px, py, w * k, h * k);
      this.b.fillStyle = `rgb(${tone * 255 | 0},${glass * 255 | 0},${metal * 255 | 0})`;
      this.b.fillRect(px, py, w * k, h * k);
    });
  }

  /** A round pipe or duct, upright or level. */
  pipe(x, y, w, h, z, dz, tone, metal = 0.7) {
    const { k, size } = this;
    const up = h > w;
    const py = size - (y + h) * k;
    this.#each(x, w, (px) => {
      const g = up ? this.a.createLinearGradient(px, 0, px + w * k, 0) : this.a.createLinearGradient(0, py, 0, py + h * k);
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        g.addColorStop(t, `rgb(${(z + dz * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2))) * 255 | 0},0,0)`);
      }
      this.a.fillStyle = g;
      this.a.fillRect(px, py, w * k, h * k);
      this.b.fillStyle = `rgb(${tone * 255 | 0},0,${metal * 255 | 0})`;
      this.b.fillRect(px, py, w * k, h * k);
    });
    // Collars.
    const run = up ? h : w;
    for (let s = this.r.range(1, 4); s < run - 0.4; s += this.r.range(3, 6)) {
      if (up) this.box(x - 0.05, y + s, w + 0.1, 0.18, Math.min(1, z + dz + 0.05), tone * 0.8, { metal });
      else this.box(x + s, y - 0.05, 0.18, h + 0.1, Math.min(1, z + dz + 0.05), tone * 0.8, { metal });
    }
  }

  fan(x, y, r, z) {
    const { k, size } = this;
    this.box(x - r * 1.12, y - r * 1.12, r * 2.24, r * 2.24, z, 0.42, { metal: 0.8 });
    for (const [c, f] of [[this.a, [`rgb(${(z - 0.22) * 255 | 0},0,0)`, `rgb(${(z - 0.08) * 255 | 0},0,0)`]], [this.b, ['rgb(28,0,120)', 'rgb(90,0,200)']]]) {
      const [px, py] = [x * k, size - y * k];
      c.fillStyle = f[0];
      c.beginPath(); c.arc(px, py, r * k, 0, 7); c.fill();
      c.fillStyle = f[1];
      for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(px, py); c.arc(px, py, r * k * 0.94, i * 1.047, i * 1.047 + 0.5); c.fill(); }
      c.beginPath(); c.arc(px, py, r * k * 0.24, 0, 7); c.fill();
    }
  }

  louvre(x, y, w, h, z, tone = 0.4) {
    this.box(x, y, w, h, z - 0.12, tone * 0.5, { metal: 0.6 });
    for (let s = 0.08; s < h - 0.05; s += 0.22) this.box(x + 0.06, y + s, w - 0.12, 0.10, z, tone, { metal: 0.7 });
    this.box(x, y, 0.07, h, z + 0.03, tone); this.box(x + w - 0.07, y, 0.07, h, z + 0.03, tone);
  }

  ac(x, y, z) {
    const { r } = this;
    const t = r.range(0.45, 0.75);
    this.box(x, y, 0.95, 0.68, z + 0.26, t, { metal: 0.5 });
    this.box(x + 0.10, y + 0.10, 0.5, 0.48, z + 0.20, t * 0.5, { metal: 0.6 });
    for (let i = 0; i < 4; i++) this.box(x + 0.10, y + 0.14 + i * 0.12, 0.5, 0.04, z + 0.25, t * 0.8);
    this.box(x + 0.7, y - 0.5, 0.05, 0.5, z + 0.08, 0.2);
  }

  /** Glass with a frame round it, sunk `deep` into the wall at z. */
  window(x, y, w, h, z, deep, tone, bars = 1) {
    this.box(x - 0.09, y - 0.12, w + 0.18, h + 0.21, z + 0.05, tone * 1.08);
    this.box(x, y, w, h, z - deep, 0.12, { glass: 1 });
    for (let i = 1; i <= bars; i++) this.box(x + (w * i) / (bars + 1) - 0.035, y, 0.07, h, z - deep + 0.07, tone * 0.5);
    this.box(x - 0.14, y - 0.16, w + 0.28, 0.12, z + 0.14, tone * 0.9);
  }

  /** Stains, streaks and flaking, in the material map only. */
  weather(amount = 1) {
    const { b, r, size: S } = this;
    b.save();
    b.globalCompositeOperation = 'multiply';
    b.filter = `blur(${S / 340}px)`;
    for (let i = 0; i < 150 * amount; i++) {
      const x = r.range(0, S);
      const y = r.range(0, S);
      const l = r.range(0.03, 0.22) * S;
      const g = b.createLinearGradient(0, y, 0, y + l);
      const v = r.range(90, 190) | 0;
      g.addColorStop(0, `rgb(${v},255,255)`);
      g.addColorStop(1, 'rgb(255,255,255)');
      b.fillStyle = g;
      b.fillRect(x, y, r.range(0.002, 0.018) * S, l);
    }
    b.restore();
  }
}

const paint = [
  /** Flats: windows, balconies, washing, air conditioners. */
  (p) => {
    const { r } = p;
    p.box(0, 0, 32, 32, 0.52, 0.5);
    for (let c = 0; c < 8; c++) p.box(c * 4, 0, 4, 32, 0.52, r.range(0.42, 0.58));
    for (let c = 0; c <= 8; c++) p.box(c * 4 - 0.28, 0, 0.56, 32, 0.70, 0.46);
    const deep = Array.from({ length: 8 }, () => r.chance(0.45));
    for (let f = 0; f < 10; f++) {
      p.box(0, f * F, 32, 0.34, 0.66, 0.6);
      for (let c = 0; c < 16; c++) {
        const x = c * 2;
        const y = f * F;
        if (deep[c >> 1]) {
          if (c % 2) continue;
          p.box(x + 0.4, y + 0.34, 3.2, 2.7, 0.10, 0.30);
          p.box(x + 0.6, y + 0.4, 1.4, 2.3, 0.05, 0.12, { glass: 1 });
          p.box(x + 2.3, y + 0.9, 1.0, 1.5, 0.05, 0.12, { glass: 1 });
          p.box(x + 0.3, y + 0.16, 3.4, 0.26, 0.98, 0.55);
          p.box(x + 0.3, y + 1.2, 3.4, 0.09, 0.98, 0.35, { metal: 0.6 });
          if (r.chance(0.4)) p.box(x + 0.3, y + 0.4, 3.4, 0.85, 0.96, r.range(0.4, 0.85));
          else for (let i = 0; i < 12; i++) p.box(x + 0.35 + i * 0.28, y + 0.4, 0.05, 0.85, 0.97, 0.3, { metal: 0.6 });
          if (r.chance(0.35)) for (let i = 0; i < 4; i++) p.box(x + 0.5 + i * 0.7, y + 1.5 - r.range(0, 0.3), 0.5, r.range(0.5, 0.9), 0.86, r.range(0.3, 1));
          if (r.chance(0.4)) p.ac(x + r.range(0.4, 2.3), y + 2.1, 0.5);
        } else {
          p.window(x + 0.36, y + 0.95, 1.28, 1.5, 0.52, 0.30, 0.5);
          if (r.chance(0.34)) p.ac(x + 0.5, y + 0.36, 0.54);
          if (r.chance(0.10)) p.box(x + 0.30, y + 0.9, 1.4, r.range(0.5, 1.6), 0.60, r.range(0.4, 0.8));
          if (r.chance(0.12)) { p.box(x + 0.2, y + 2.55, 1.6, 0.12, 0.9, 0.7); p.box(x + 0.2, y + 2.42, 1.6, 0.12, 0.98, 0.6); }
        }
      }
    }
    for (let i = 0; i < 5; i++) p.pipe(r.int(0, 7) * 4 + r.pick([0.4, 3.3]), 0, 0.2, 32, 0.6, 0.2, r.range(0.25, 0.6));
  },

  /** Warren: patched, caged, extended and re-extended. */
  (p) => {
    const { r } = p;
    p.box(0, 0, 32, 32, 0.34, 0.42);
    for (let i = 0; i < 70; i++) p.box(r.range(0, 31), r.range(0, 30), r.range(1, 5), r.range(0.8, 3), r.range(0.3, 0.42), r.range(0.26, 0.66), { metal: r.chance(0.3) ? 0.6 : 0 });
    for (let f = 0; f < 10; f++) {
      p.box(0, f * F, 32, r.range(0.2, 0.4), 0.55, 0.5);
      for (let c = 0; c < 16; c++) {
        const x = c * 2;
        const y = f * F;
        const k = r.next();
        if (k < 0.42) p.window(x + 0.25, y + r.range(0.7, 1.0), r.range(1.2, 1.5), r.range(1.2, 1.7), 0.40, 0.26, r.range(0.35, 0.6), r.int(0, 2));
        else if (k < 0.76) {
          // A caged extension hanging off the wall.
          const z = r.range(0.7, 1);
          p.box(x + 0.1, y + 0.5, 1.8, 2.3, z, r.range(0.3, 0.75), { metal: r.chance(0.5) ? 0.6 : 0 });
          p.box(x + 0.25, y + 1.05, 1.5, 1.35, z - 0.12, 0.12, { glass: 1 });
          for (let i = 0; i < 6; i++) p.box(x + 0.28 + i * 0.27, y + 1.05, 0.05, 1.35, z - 0.02, 0.3, { metal: 0.7 });
          p.box(x + 0.05, y + 2.75, 1.9, 0.14, Math.min(1, z + 0.02), r.range(0.4, 0.8), { metal: 0.6 });
        } else if (k < 0.9) { p.louvre(x + 0.2, y + 0.6, 1.6, 1.9, 0.5); } else { p.box(x + 0.1, y + 0.4, 1.8, 2.5, 0.16, 0.2); p.box(x + 0.4, y + 0.4, 1.0, 2.1, 0.12, 0.1, { glass: 1 }); }
        if (r.chance(0.45)) p.ac(x + r.range(0, 1), y + r.range(0, 2.2), r.range(0.45, 0.7));
      }
    }
    for (let i = 0; i < 9; i++) { const y0 = r.range(0, 14); p.pipe(r.range(0, 31), y0, r.range(0.12, 0.4), r.range(8, 18), 0.6, 0.3, r.range(0.2, 0.6)); }
    for (let i = 0; i < 5; i++) p.pipe(r.range(0, 12), r.int(0, 9) * F + 0.1, r.range(6, 16), r.range(0.14, 0.34), 0.62, 0.3, r.range(0.2, 0.6));
  },

  /** Ribbon: bands of glass between deep sills. */
  (p) => {
    const { r } = p;
    p.box(0, 0, 32, 32, 0.6, 0.5);
    for (let f = 0; f < 10; f++) {
      const y = f * F;
      p.box(0, y, 32, 1.05, 0.72, 0.56);
      for (let c = 0; c < 16; c++) p.box(c * 2 + 0.04, y + 0.06, 1.92, 0.92, 0.76, r.range(0.46, 0.64));
      p.box(0, y + 1.05, 32, 2.0, 0.34, 0.12, { glass: 1 });
      for (let c = 0; c < 16; c++) {
        p.box(c * 2 - 0.09, y + 1.05, 0.18, 2.0, 0.62, 0.34, { metal: 0.6 });
        p.box(c * 2 + 0.96, y + 1.05, 0.08, 2.0, 0.42, 0.3, { metal: 0.6 });
        if (r.chance(0.09)) p.louvre(c * 2 + 0.1, y + 1.08, 1.8, 1.9, 0.52);
      }
      p.box(0, y + 3.02, 32, 0.18, 0.98, 0.62);
      p.box(0, y + 1.0, 32, 0.1, 0.9, 0.5, { metal: 0.4 });
    }
    for (let c = 0; c < 4; c++) p.box(c * 8 - 0.5, 0, 1, 32, 0.92, 0.44);
  },

  /** Fins: deep ribs from pavement to crown. */
  (p) => {
    const { r } = p;
    p.box(0, 0, 32, 32, 0.30, 0.4);
    for (let f = 0; f < 10; f++) {
      const y = f * F;
      p.box(0, y, 32, 0.9, 0.42, 0.42);
      for (let c = 0; c < 16; c++) {
        p.box(c * 2 + 0.45, y + 0.9, 1.1, 2.05, 0.08, 0.12, { glass: 1 });
        p.box(c * 2 + 0.45, y + 1.95, 1.1, 0.07, 0.16, 0.3);
        if (r.chance(0.06)) p.ac(c * 2 + 0.52, y + 0.2, 0.42);
      }
    }
    for (let c = 0; c < 16; c++) {
      const major = c % 4 === 0;
      p.box(c * 2 - (major ? 0.45 : 0.24), 0, major ? 0.9 : 0.48, 32, major ? 1 : 0.8, major ? 0.62 : 0.52);
      p.box(c * 2 - 0.05, 0, 0.1, 32, major ? 0.86 : 0.7, 0.36);
    }
    p.box(0, 0, 32, 0.6, 0.94, 0.6);
    p.box(0, 0.7, 32, 0.14, 0.5, 0.5, { lamp: 0.55 });
  },

  /** Plant: ducts, fans, ladders and patched steel. */
  (p) => {
    const { r } = p;
    p.box(0, 0, 32, 32, 0.4, 0.4, { metal: 0.6 });
    for (let y = 0; y < 32; y += 3.2) for (let x = 0; x < 32; x += 4) {
      p.box(x + 0.05, y + 0.05, 3.9, 3.1, r.range(0.40, 0.46), r.range(0.28, 0.56), { metal: r.range(0.3, 0.8) });
      for (let i = 0; i < 4; i++) p.box(x + 0.15 + i * 1.2, y + 0.15, 0.08, 0.08, 0.5, 0.3);
    }
    for (let i = 0; i < 16; i++) p.louvre(r.int(0, 14) * 2 + 0.2, r.int(0, 9) * F + 0.3, r.pick([1.6, 3.6]), r.range(1.2, 2.6), 0.56);
    for (let i = 0; i < 8; i++) p.fan(r.range(2, 30), r.range(2, 30), r.range(0.7, 1.5), 0.66);
    for (let i = 0; i < 14; i++) p.window(r.int(0, 15) * 2 + 0.5, r.int(0, 9) * F + 1.2, 1.0, 1.0, 0.5, 0.3, 0.4, 0);
    for (let i = 0; i < 10; i++) p.pipe(r.range(0, 31), 0, r.range(0.25, 1.0), 32, 0.5, r.range(0.25, 0.5), r.range(0.25, 0.65));
    for (let i = 0; i < 6; i++) p.pipe(0, r.int(0, 9) * F + r.range(0, 1.5), 32, r.range(0.25, 0.8), 0.52, r.range(0.25, 0.48), r.range(0.25, 0.6));
    for (const x of [7.2, 23.4]) { for (const o of [0, 0.5]) p.box(x + o, 0, 0.06, 32, 0.9, 0.6, { metal: 0.8 }); for (let y = 0.2; y < 32; y += 0.4) p.box(x, y, 0.56, 0.06, 0.88, 0.6, { metal: 0.8 }); }
    for (let i = 0; i < 7; i++) p.box(r.range(0, 30), r.range(1, 31), 0.5, 0.14, 0.8, 0.8, { lamp: 1 });
  },

  /** Mega: plates and trenches, the skin of something much too large. */
  (p) => {
    const { r } = p;
    p.box(0, 0, 32, 32, 0.12, 0.26);
    const cut = (x, y, w, h, d) => {
      if (d > 5 || (w < 5 && h < 5) || (d > 2 && r.chance(0.2))) {
        const z = r.range(0.42, 0.94);
        const t = r.range(0.32, 0.56);
        p.box(x + 0.14, y + 0.14, w - 0.28, h - 0.28, z, t);
        p.box(x + 0.3, y + 0.3, w - 0.6, h - 0.6, Math.min(1, z + 0.05), t * r.range(0.9, 1.1));
        if (w > 3 && h > 3 && r.chance(0.6)) {
          const q = r.next();
          if (q < 0.4) for (let u = 0; u + 1 < w - 1.4; u += 1.0) for (let v = 0; v + 0.7 < h - 1.4; v += 1.066) p.box(x + 0.8 + u, y + 0.8 + v, 0.6, 0.5, z - 0.16, 0.12, { glass: 1 });
          else if (q < 0.7) p.louvre(x + w * 0.2, y + h * 0.2, w * 0.6, h * 0.6, z + 0.03);
          else for (let i = r.int(4, 10); i > 0; i--) p.box(x + r.range(0.5, w - 1.4), y + r.range(0.5, h - 1.2), r.range(0.3, 1.2), r.range(0.2, 0.9), Math.min(1, z + r.range(0.05, 0.2)), r.range(0.3, 0.6), { metal: 0.6 });
        }
        return;
      }
      const t = r.pick([0.25, 0.5, 0.5, 0.75]);
      if (w > h) { cut(x, y, w * t, h, d + 1); cut(x + w * t, y, w * (1 - t), h, d + 1); } else { cut(x, y, w, h * t, d + 1); cut(x, y + h * t, w, h * (1 - t), d + 1); }
    };
    cut(0, 0, 32, 32, 0);
    for (let i = 0; i < 6; i++) { const y = r.int(0, 7) * 4; p.box(r.int(0, 5) * 4, y - 0.05, r.int(1, 3) * 4, 0.1, 0.2, 0.8, { lamp: r.range(0.5, 1) }); }
    for (let i = 0; i < 4; i++) p.pipe(r.int(0, 7) * 4 - 0.12, 0, 0.24, 32, 0.2, 0.3, 0.4);
  },

  /** Service floors: louvres, trusses, tanks behind mesh. */
  (p) => {
    const { r } = p;
    p.box(0, 0, 32, 32, 0.2, 0.3);
    for (let f = 0; f < 5; f++) {
      const y = f * 2 * F;
      p.box(0, y, 32, 0.7, 1, 0.55);
      p.box(0, y + 5.7, 32, 0.4, 0.8, 0.5);
      for (let c = 0; c < 8; c++) {
        const x = c * 4;
        const k = r.next();
        if (k < 0.4) p.louvre(x + 0.3, y + 0.9, 3.4, 4.6, 0.6);
        else if (k < 0.65) p.fan(x + 2, y + 3.2, 1.6, 0.6);
        else if (k < 0.85) for (let i = 0; i < 3; i++) p.pipe(x + 0.5 + i * 1.1, y + 0.7, 0.8, 5, 0.3, 0.4, r.range(0.3, 0.6));
        else { p.box(x + 0.3, y + 0.8, 3.4, 4.8, 0.1, 0.14, { glass: 1 }); p.box(x + 0.3, y + 3.1, 3.4, 0.2, 0.5, 0.4); }
        p.box(x - 0.2, y, 0.4, 6.4, 0.9, 0.46);
      }
    }
    for (let i = 0; i < 6; i++) p.box(r.range(0, 30), r.int(0, 4) * 6.4 + 5.5, 1.2, 0.12, 0.85, 0.8, { lamp: 0.9 });
  },

  /** Roof, seen from above: felt, ducts, fans, hatches, puddles of light. */
  (p) => {
    const { r } = p;
    p.box(0, 0, 32, 32, 0.22, 0.40);
    for (let y = 0; y < 32; y += 4) for (let x = 0; x < 32; x += 8) p.box(x + 0.04, y + 0.04, 7.92, 3.92, r.range(0.22, 0.26), r.range(0.30, 0.56));
    for (let i = 0; i < 10; i++) p.box(r.range(0, 26), r.range(0, 26), r.range(3, 8), r.range(3, 8), r.range(0.26, 0.38), r.range(0.3, 0.6));
    for (let i = 0; i < 6; i++) {
      const x = r.range(1, 20); const y = r.range(1, 28); const w = r.range(6, 14);
      p.box(x, y, w, 1.1, 0.6, 0.6, { metal: 0.7 });
      for (let s = 0.6; s < w; s += 1.6) p.box(x + s, y - 0.06, 0.12, 1.22, 0.66, 0.5, { metal: 0.7 });
      if (r.chance(0.6)) p.box(x + w - 1.1, y - 5 < 0 ? y : y - 5, 1.1, 6, 0.62, 0.58, { metal: 0.7 });
    }
    for (let i = 0; i < 9; i++) { const x = r.range(3, 26); const y = r.range(3, 28); const n = r.int(1, 3); for (let k = 0; k < n; k++) p.fan(x + k * 2.4, y, 1.0, 0.74); }
    for (let i = 0; i < 14; i++) p.box(r.range(1, 30), r.range(1, 30), r.range(0.6, 2.4), r.range(0.6, 2), r.range(0.4, 0.8), r.range(0.3, 0.75), { metal: 0.5 });
    for (let i = 0; i < 4; i++) p.box(r.range(1, 28), r.range(1, 28), r.range(1.4, 3), r.range(1.4, 3), 0.45, 0.5, { glass: 1, lamp: 0.6 });
    for (let i = 0; i < 8; i++) p.pipe(r.range(0, 12), r.range(1, 31), r.range(8, 20), 0.22, 0.3, 0.2, 0.4);
  },
];

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function bakeFacades(renderer, size) {
  const make = () => {
    const t = new THREE.WebGLArrayRenderTarget(size, size, LAYERS, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    t.texture.anisotropy = 8;
    return t;
  };
  const [shape, stuff] = [make(), make()];
  const uniforms = { tA: { value: null }, tB: { value: null }, uPx: { value: 1 / size } };
  const shapeMat = new THREE.ShaderMaterial({
    uniforms, vertexShader: VERT, depthTest: false,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform sampler2D tA; uniform float uPx;
      const float DEEP = 1.7, TILE = 32.0;
      float H(vec2 o) { return texture2D(tA, vUv + o).r; }
      void main() {
        float h = H(vec2(0.0));
        float m = TILE * uPx; // metres per texel
        vec2 g = vec2(H(vec2(uPx, 0.0)) - H(vec2(-uPx, 0.0)), H(vec2(0.0, uPx)) - H(vec2(0.0, -uPx)));
        vec2 g2 = vec2(H(vec2(2.5 * uPx, 0.0)) - H(vec2(-2.5 * uPx, 0.0)), H(vec2(0.0, 2.5 * uPx)) - H(vec2(0.0, -2.5 * uPx)));
        vec3 n = normalize(vec3(-(g * 0.30 + g2 * 0.14) * DEEP / (2.0 * m), 1.0));
        // Whatever sticks out above keeps the sky off what is below it.
        float over = 0.0;
        for (int i = 1; i <= 14; i++) { float d = float(i) * 0.14; over = max(over, (H(vec2(0.0, d / TILE)) - h) * DEEP / (d + 0.12)); }
        float ao = 0.0;
        for (int i = 0; i < 20; i++) { float a = float(i) * 2.399, d = 0.10 + 0.055 * float(i); ao += max(0.0, H(vec2(cos(a), sin(a)) * d / TILE) - h) / (d + 0.3); }
        float occ = 1.0 / (1.0 + over * 0.85) / (1.0 + ao * 0.16 * DEEP);
        gl_FragColor = vec4(n.xy * 0.5 + 0.5, h, occ);
      }`,
  });
  const stuffMat = new THREE.ShaderMaterial({
    uniforms, vertexShader: VERT, depthTest: false,
    fragmentShader: `varying vec2 vUv; uniform sampler2D tA; uniform sampler2D tB; void main() { gl_FragColor = vec4(texture2D(tB, vUv).rgb, texture2D(tA, vUv).g); }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), shapeMat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.Camera();
  paint.forEach((draw, layer) => {
    const p = new Panel(size, 500 + layer * 17);
    draw(p);
    p.weather();
    const [a, b] = [p.a, p.b].map((c) => {
      const t = new THREE.CanvasTexture(c.canvas);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      t.colorSpace = THREE.NoColorSpace;
      return t;
    });
    uniforms.tA.value = a;
    uniforms.tB.value = b;
    for (const [mat, target] of [[shapeMat, shape], [stuffMat, stuff]]) {
      quad.material = mat;
      renderer.setRenderTarget(target, layer);
      renderer.render(scene, camera);
    }
    a.dispose();
    b.dispose();
  });
  renderer.setRenderTarget(null);
  shapeMat.dispose();
  stuffMat.dispose();
  return { shape: shape.texture, stuff: stuff.texture };
}
