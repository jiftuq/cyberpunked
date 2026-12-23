/**
 * The advertisements: one picture sheet, eight upright and eight wide, all for things nobody sells.
 * The pictures are public domain (see CREDITS.md). Every screen plays a loop of three.
 */
import * as THREE from 'three';
import sheet from './assets/ads.webp';

/** Loops keep to one mood, so a screen's light on the street suits whatever it is showing. */
const LOOPS = {
  tall: [[0, 7, 0], [1, 2, 1], [2, 6, 1], [3, 5, 3], [4, 3, 5], [6, 2, 6], [7, 0, 3], [5, 4, 3]],
  wide: [[0, 6, 2], [1, 3, 7], [2, 6, 0], [3, 7, 4], [4, 5, 1], [5, 4, 7], [6, 2, 6], [7, 3, 7]],
};

/** @param small halve the sheet, for phones */
export async function loadAds(small = false) {
  const img = new Image();
  img.src = sheet;
  await img.decode();
  const paint = (w, h) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: w < 100 });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return { canvas, ctx };
  };

  // What each one throws on the street: its average, a little purer than life.
  const { ctx } = paint(64, 32);
  const px = ctx.getImageData(0, 0, 64, 32).data;
  const average = (x, y, w, h) => {
    const c = [0, 0, 0];
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) for (let k = 0; k < 3; k++) c[k] += (px[(j * 64 + i) * 4 + k] / 255) ** 2.2 / (w * h);
    const grey = (c[0] + c[1] + c[2]) / 3;
    return c.map((v) => Math.max(0.01, grey + (v - grey) * 1.7));
  };
  const casts = {
    tall: Array.from({ length: 8 }, (_, i) => average(i * 8, 0, 8, 16)),
    wide: Array.from({ length: 8 }, (_, i) => average((i % 4) * 16, 16 + Math.floor(i / 4) * 8, 16, 8)),
  };

  const texture = small ? new THREE.CanvasTexture(paint(2048, 1024).canvas) : new THREE.Texture(img);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return {
    texture,
    /** Instance data for a screen w metres by h: aRect (shape, three pictures), aA (light cast, seed), aB. */
    pick(r, w, h) {
      const kind = w > h ? 'wide' : 'tall';
      const loop = r.pick(LOOPS[kind]);
      const cast = [0, 1, 2].map((k) => loop.reduce((s, i) => s + casts[kind][i][k], 0) * 0.9);
      return [kind === 'wide' ? 1 : 0, ...loop, ...cast, r.next(), 0, 0, 0];
    },
  };
}
