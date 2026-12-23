/**
 * Every neon sign in the city, drawn into one texture.
 * Red channel: tubes and lettering. Green channel: the lit panel behind them.
 * Each sign then picks its own two colours, so 48 drawings read as hundreds.
 */
import * as THREE from 'three';

const SIZE = 2048;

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

/** Upright signs, then shop fronts. The characters are the ones in assets/signs.woff2 and no others. */
const UPRIGHT = [
  '居酒屋', '電脳診所', 'ラーメン', 'HOTEL', '義体修理', '天国湯', '終夜営業', '薬局', 'NOODLE', '記憶買取', '焼肉', '横丁百八番', '夢見堂', 'BAR77', '金魚屋', '雨宿',
  '寿司処', '質屋', '酸素', 'カレー', '眼科', '龍麺', '中古義体', 'SLEEP', '喫茶', '占師', '空車', '極楽旅館', '歌声', 'SYNTH', '安全第一', '影法師',
];
const FRONTS = ['中古部品', 'HOTEL', '電脳義体', 'ARCADE', '終夜営業中', 'PAWN', '寿司', 'SYNTH', '眼科歯科', 'CURRY', '喫茶珈琲', 'OPTICS', '旅館荒川', 'SLEEP', 'ラーメン', 'REPAIR'];
const JAPANESE = '"Signs", sans-serif';
const LATIN = '"Saira Semi Condensed", sans-serif';
const latin = (word) => /^[A-Z0-9 ]+$/.test(word);

export function createSignAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = ctx.lineJoin = 'round';
  const TUBE = '#f00';
  const panel = (v) => `rgb(0,${Math.round(v * 255)},0)`;
  const cells = { tall: [], wide: [], solid: null };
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

  // 32 upright blades, 128 x 512.
  UPRIGHT.forEach((word, i) => {
    cell(cells.tall, (i % 16) * 128, i < 16 ? 0 : 1024, 128, 512);
    const style = i % 4;
    ctx.fillStyle = panel([0.95, 0.35, 0.1, 0.6][style]);
    ctx.beginPath();
    ctx.roundRect(6, 6, 116, 500, 16);
    ctx.fill();
    if (style !== 2) frame(128, 512, 11, style === 1 ? 8 : 5);
    ctx.fillStyle = TUBE;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const step = Math.min(latin(word) ? 74 : 104, 456 / word.length);
    ctx.font = latin(word) ? `700 ${step * 0.98}px ${LATIN}` : `700 ${Math.min(step * 0.96, 92)}px ${JAPANESE}`;
    [...word].forEach((c, k) => {
      ctx.save();
      ctx.translate(64, 256 + (k - (word.length - 1) / 2) * step);
      // The long-vowel bar stands upright in a column.
      if (c === 'ー') ctx.transform(0, 1, 1, 0, 0, 0);
      ctx.fillText(c, 0, 0);
      ctx.restore();
    });
    ctx.restore();
  });

  // 16 shop fascias, 512 x 128.
  FRONTS.forEach((word, i) => {
    cell(cells.wide, (i % 4) * 512, 512 + Math.floor(i / 4) * 128, 512, 128);
    ctx.fillStyle = panel([0.9, 0.25, 0.5][i % 3]);
    ctx.beginPath();
    ctx.roundRect(6, 6, 500, 116, 16);
    ctx.fill();
    if (i % 3) frame(512, 128, 12, 6);
    ctx.fillStyle = TUBE;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = latin(word) ? `700 84px ${LATIN}` : `700 ${Math.min(92, 460 / word.length)}px ${JAPANESE}`;
    ctx.fillText(word, 256, 67);
    ctx.restore();
  });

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
