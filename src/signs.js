/**
 * Every neon sign in the city, drawn into one texture.
 * Red channel: tubes and lettering. Green channel: the lit panel behind them.
 * Each sign then picks its own two colours, so 40 drawings read as hundreds.
 */
import * as THREE from 'three';
import { makeRng } from './rng.js';

const SIZE = 2048;
const WORDS = ['NOODLE', 'HOTEL', 'OXYGEN', 'ARCADE', 'CLINIC', 'PAWN', 'BAR 77', 'SYNTH', 'LUCKY 9', 'CURRY', 'DENTIST', 'OPTICS', 'KARAOKE', 'SLEEP', 'TEA', 'REPAIR'];

export const PALETTE = [
  // tube colour, panel colour; listed by how often the clip shows them
  [[1.0, 0.13, 0.06], [0.55, 0.03, 0.02]],
  [[1.0, 0.13, 0.06], [0.42, 0.05, 0.02]],
  [[1.0, 0.42, 0.10], [0.62, 0.12, 0.03]],
  [[1.0, 0.72, 0.28], [0.60, 0.24, 0.05]],
  [[0.35, 0.92, 1.0], [0.03, 0.24, 0.36]],
  [[1.0, 0.30, 0.12], [0.30, 0.02, 0.01]],
  [[1.0, 0.30, 0.42], [0.34, 0.03, 0.08]],
  [[1.0, 0.95, 0.80], [0.70, 0.06, 0.03]],
  [[0.32, 1.0, 0.62], [0.02, 0.26, 0.14]],
  [[1.0, 0.95, 0.85], [0.10, 0.34, 0.50]],
];

/** An invented character: a few strokes on a grid, balanced enough to read as writing. */
function glyph(ctx, rng, x, y, s, depth = 0, sx = 1, sy = 1) {
  const p = (gx, gy) => [x + (0.12 + gx * 0.19) * s * sx, y + (0.12 + gy * 0.19) * s * sy];
  const line = (...pts) => {
    ctx.beginPath();
    pts.forEach(([a, b], i) => (i ? ctx.lineTo(...p(a, b)) : ctx.moveTo(...p(a, b))));
    ctx.stroke();
  };
  // Half are two smaller figures side by side or stacked, which is what makes a script look like one.
  if (depth === 0 && rng.chance(0.55)) {
    const w = ctx.lineWidth;
    ctx.lineWidth = w * 0.8;
    if (rng.chance(0.5)) { half(ctx, rng, x, y, s, 0.46, 1, 0, 0); half(ctx, rng, x, y, s, 0.54, 1, 0.46, 0); }
    else { half(ctx, rng, x, y, s, 1, 0.48, 0, 0); half(ctx, rng, x, y, s, 1, 0.52, 0, 0.48); }
    ctx.lineWidth = w;
    return;
  }
  const parts = [
    () => { line([0, 0], [4, 0]); line([2, 0], [2, 4]); line([0, 2], [4, 2]); },
    () => { line([0, 1], [4, 1], [4, 4], [0, 4], [0, 1]); line([0, 2.5], [4, 2.5]); line([2, 0], [2, 1]); },
    () => { line([0, 0], [4, 0]); line([2, 0], [0, 4]); line([2, 1.6], [4, 4]); line([0.8, 2], [3.2, 2]); },
    () => { line([1, 0], [1, 4]); line([0, 1], [2, 1]); line([3, 0], [3, 3], [4, 4]); line([2, 2], [4, 2]); },
    () => { line([0, 0.6], [4, 0.6]); line([0.5, 2.2], [3.5, 2.2]); line([0, 4], [4, 4]); line([2, 0.6], [2, 4]); },
    () => { line([0.5, 0], [0, 1.5]); line([0, 1], [4, 1]); line([2, 1], [2, 4], [1, 3.6]); line([0.6, 2.4], [0.2, 3.6]); line([3.4, 2.4], [3.9, 3.6]); },
    () => { line([0, 0], [1.6, 0], [1.6, 4], [0, 4], [0, 0]); line([0, 2], [1.6, 2]); line([2.6, 0.4], [4, 0.4], [3.2, 2], [4, 4]); line([3.2, 2], [2.5, 4]); },
    () => { line([0, 1.2], [4, 1.2]); line([1.2, 0], [1.2, 2.2]); line([2.8, 0], [2.8, 2.2]); line([0.6, 2.6], [3.4, 2.6], [3.4, 4], [0.6, 4], [0.6, 2.6]); },
  ];
  rng.pick(parts)();
}
const half = (ctx, rng, x, y, s, sx, sy, ox, oy) => glyph(ctx, rng, x + ox * s, y + oy * s, s, 1, sx, sy);

export function createSignAtlas() {
  const rng = makeRng(77);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = ctx.lineJoin = 'round';
  const TUBE = '#f00';
  const panel = (v) => `rgb(0,${Math.round(v * 255)},0)`;
  const cells = { tall: [], wide: [], board: [], hazard: [], solid: null };
  const cell = (list, x, y, w, h) => {
    const pad = 3;
    list.push({ rect: [(x + pad) / SIZE, 1 - (y + h - pad) / SIZE, (w - 2 * pad) / SIZE, (h - 2 * pad) / SIZE], aspect: w / h });
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
  };
  const frame = (w, h, inset, width) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = TUBE;
    ctx.beginPath();
    ctx.roundRect(inset, inset, w - inset * 2, h - inset * 2, 14);
    ctx.stroke();
  };

  // 16 upright blades, 128 x 512.
  for (let i = 0; i < 16; i++) {
    cell(cells.tall, i * 128, 0, 128, 512);
    const style = i % 4;
    ctx.fillStyle = panel(style === 0 ? 0.95 : style === 1 ? 0.35 : style === 2 ? 0.1 : 0.6);
    ctx.fillRect(8, 8, 112, 496);
    if (style !== 2) frame(128, 512, 11, style === 1 ? 8 : 5);
    ctx.strokeStyle = TUBE;
    ctx.fillStyle = TUBE;
    if (i % 5 === 3) {
      const word = ['HOTEL', 'NOODLE', 'BAR77'][(i - 3) / 5];
      ctx.font = '700 66px "Saira Semi Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      [...word].forEach((c, k) => ctx.fillText(c, 64, 256 + (k - (word.length - 1) / 2) * 70));
    } else {
      ctx.lineWidth = 9;
      const n = 4 + (i % 2);
      const s = Math.min(92, 440 / n);
      for (let k = 0; k < n; k++) glyph(ctx, rng, 64 - s / 2, 256 + (k - n / 2) * s, s);
    }
    ctx.restore();
  }

  // 16 shop fascias, 512 x 128.
  for (let i = 0; i < 16; i++) {
    cell(cells.wide, (i % 4) * 512, 512 + Math.floor(i / 4) * 128, 512, 128);
    ctx.fillStyle = panel([0.9, 0.25, 0.5][i % 3]);
    ctx.fillRect(8, 8, 496, 112);
    if (i % 3) frame(512, 128, 12, 6);
    ctx.fillStyle = ctx.strokeStyle = TUBE;
    if (i % 2) {
      ctx.font = '700 84px "Saira Semi Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(WORDS[i], 256, 68);
    } else {
      ctx.lineWidth = 9;
      for (let k = 0; k < 5; k++) glyph(ctx, rng, 38 + k * 88, 22, 84);
    }
    ctx.restore();
  }

  // 8 picture billboards, 512 x 384.
  for (let i = 0; i < 8; i++) {
    cell(cells.board, (i % 4) * 512, 1024 + Math.floor(i / 4) * 384, 512, 384);
    const g = ctx.createLinearGradient(0, 0, i % 2 ? 512 : 0, 384);
    g.addColorStop(0, panel(0.95));
    g.addColorStop(1, panel(0.2));
    ctx.fillStyle = g;
    ctx.fillRect(6, 6, 500, 372);
    ctx.fillStyle = ctx.strokeStyle = TUBE;
    ctx.lineWidth = 12;
    if (i % 4 === 0) { // rising sun over waves
      ctx.beginPath(); ctx.arc(256, 210, 96, Math.PI, 0); ctx.fill();
      for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.moveTo(90 + k * 14, 240 + k * 30); ctx.lineTo(422 - k * 14, 240 + k * 30); ctx.stroke(); }
    } else if (i % 4 === 1) { // koi
      ctx.beginPath(); ctx.ellipse(230, 180, 120, 52, -0.25, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.moveTo(330, 150); ctx.lineTo(430, 90); ctx.lineTo(410, 200); ctx.fill();
      for (let k = 0; k < 3; k++) glyph(ctx, rng, 60 + k * 74, 280, 70);
    } else if (i % 4 === 2) { // bowl and steam
      ctx.beginPath(); ctx.arc(256, 190, 120, 0, Math.PI); ctx.fill();
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(196 + k * 60, 160); ctx.bezierCurveTo(166 + k * 60, 120, 226 + k * 60, 90, 196 + k * 60, 46); ctx.stroke(); }
      ctx.fillRect(196, 316, 120, 18);
    } else { // characters
      ctx.lineWidth = 18;
      glyph(ctx, rng, 40, 80, 210);
      glyph(ctx, rng, 262, 80, 210);
    }
    ctx.restore();
  }

  // Warning stripes, worn only by things that can hit you.
  cell(cells.hazard, 512, 1800, 512, 64);
  ctx.fillStyle = TUBE;
  for (let x = -64; x < 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 64); ctx.lineTo(x + 32, 64); ctx.lineTo(x + 96, 0); ctx.lineTo(x + 64, 0);
    ctx.fill();
  }
  ctx.restore();

  // Plain panel, for light strips.
  ctx.fillStyle = '#f00';
  ctx.fillRect(0, 1920, 128, 128);
  cells.solid = { rect: [32 / SIZE, 32 / SIZE, 64 / SIZE, 64 / SIZE], aspect: 1 };

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return { texture, cells };
}
