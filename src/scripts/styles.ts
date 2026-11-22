// Render styles over the pixel-art grid. Each style decides how one pixel (cell) is drawn;
// the grid itself is the same for all of them.

import { COLS, ROWS, TONES, LEVELS, type PixelArt } from './grid';

export type StyleName = 'pixel' | 'digits' | 'dots' | 'ascii' | 'scan' | 'outline' | 'dither';

export interface Frame {
  ctx: CanvasRenderingContext2D;
  /** Top-left of the grid and the cell size, in device pixels. */
  x: number;
  y: number;
  cell: number;
  art: PixelArt;
}

const hash = (x: number, y: number, s = 0) => {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
};

const gray = (v: number) => {
  const c = Math.round(v * 255);
  return `rgb(${c},${c},${c})`;
};

const TONE_FILL = TONES.map(gray);

function each(f: Frame, fn: (px: number, py: number, lv: number, c: number, r: number) => void) {
  const { art, x, y, cell } = f;
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const lv = art.level[r * COLS + c];
      if (lv) fn(x + c * cell, y + r * cell, lv, c, r);
    }
}

const lvAt = (f: Frame, c: number, r: number) =>
  c < 0 || r < 0 || c >= COLS || r >= ROWS ? 0 : f.art.level[r * COLS + c];

const gapOf = (cell: number) => Math.max(1, Math.round(cell * 0.1));

/** Plain pixel art: tone squares with a hairline gap. */
function pixel(f: Frame) {
  const { ctx, cell } = f;
  const s = cell - gapOf(cell);
  each(f, (px, py, lv) => {
    ctx.fillStyle = TONE_FILL[lv];
    ctx.fillRect(px, py, s, s);
  });
}

/** Pixel art with some bright pixels flipped to numbered tiles. */
function digits(f: Frame) {
  const { ctx, cell } = f;
  const s = cell - gapOf(cell);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${Math.round(s * 0.82)}px "JetBrains Mono", ui-monospace, monospace`;
  each(f, (px, py, lv, c, r) => {
    const tile = lv >= LEVELS - 1 && hash(c, r, 7) < 0.22;
    ctx.fillStyle = tile ? '#fff' : TONE_FILL[lv];
    ctx.fillRect(px, py, s, s);
    if (tile) {
      ctx.fillStyle = '#000';
      ctx.fillText(String(Math.floor(hash(c, r, 3) * 10)), px + s / 2, py + s / 2 + s * 0.05);
    }
  });
}

/** Each pixel becomes a dot sized by its tone. */
function dots(f: Frame) {
  const { ctx, cell } = f;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  each(f, (px, py, lv) => {
    const rad = cell * 0.48 * Math.sqrt(TONES[lv]);
    ctx.moveTo(px + cell / 2 + rad, py + cell / 2);
    ctx.arc(px + cell / 2, py + cell / 2, rad, 0, Math.PI * 2);
  });
  ctx.fill();
}

const GLYPHS = ['', '.', ':-', '=+', '*o', '#%', '@'];
/** Each pixel becomes a character whose density matches its tone. */
function ascii(f: Frame) {
  const { ctx, cell } = f;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${Math.round(cell * 1.15)}px "JetBrains Mono", ui-monospace, monospace`;
  each(f, (px, py, lv, c, r) => {
    const set = GLYPHS[lv];
    ctx.fillStyle = TONE_FILL[lv];
    ctx.fillText(set[Math.floor(hash(c, r, 11) * set.length)], px + cell / 2, py + cell / 2);
  });
}

/** Pixels merge into horizontal bars, thicker where brighter, broken at random. */
function scan(f: Frame) {
  const { ctx, cell } = f;
  ctx.fillStyle = '#fff';
  each(f, (px, py, lv, c, r) => {
    if (hash(c, r, 5) < 0.1) return;
    const h = Math.max(1, cell * (0.12 + 0.12 * lv));
    ctx.fillRect(px, py + (cell - h) / 2, cell, h);
  });
}

/** Contour of the pixel art: edges against empty space, faint edges where the tone jumps. */
function outline(f: Frame) {
  const { ctx, cell } = f;
  const w = Math.max(1, Math.round(cell * 0.12));
  const edges = (strong: boolean) => {
    each(f, (px, py, lv, c, r) => {
      const n = [lvAt(f, c, r - 1), lvAt(f, c + 1, r), lvAt(f, c, r + 1), lvAt(f, c - 1, r)];
      const hit = (o: number) => (strong ? o === 0 : o !== 0 && lv - o >= 2);
      if (hit(n[0])) ctx.fillRect(px, py, cell, w);
      if (hit(n[1])) ctx.fillRect(px + cell - w, py, w, cell);
      if (hit(n[2])) ctx.fillRect(px, py + cell - w, cell, w);
      if (hit(n[3])) ctx.fillRect(px, py, w, cell);
    });
  };
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  edges(false);
  ctx.fillStyle = '#fff';
  edges(true);
  each(f, (px, py, lv) => {
    if (lv === LEVELS) ctx.fillRect(px + cell / 2 - w / 2, py + cell / 2 - w / 2, w, w);
  });
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
/** 1-bit ordered dithering inside each pixel. */
function dither(f: Frame) {
  const { ctx, cell } = f;
  const sub = cell >= 8 ? 4 : 2;
  const s = cell / sub;
  ctx.fillStyle = '#fff';
  each(f, (px, py, lv) => {
    const t = TONES[lv];
    for (let j = 0; j < sub; j++)
      for (let i = 0; i < sub; i++) {
        const th = sub === 4 ? BAYER4[j * 4 + i] : BAYER4[(j * 2) * 4 + i * 2];
        if (t > th) ctx.fillRect(px + i * s, py + j * s, Math.ceil(s), Math.ceil(s));
      }
  });
}

export const RENDERERS: Record<StyleName, (f: Frame) => void> = {
  pixel,
  digits,
  dots,
  ascii,
  scan,
  outline,
  dither,
};

/** Glitch: horizontal strips of an already-drawn frame, shifted, stretched and smeared. */
export function slices(ctx: CanvasRenderingContext2D, buf: HTMLCanvasElement, t: number, dpr: number) {
  const ow = buf.width;
  const oh = buf.height;
  const bucket = Math.floor(t * 12);
  let y = 0;
  let i = 0;
  while (y < oh) {
    const h = Math.min(oh - y, (3 + hash(i, bucket) * 36) * dpr);
    const shift = hash(i, bucket, 1) < 0.45 ? (hash(i, bucket, 2) - 0.5) * ow * 0.16 : 0;
    const k = hash(i, bucket, 3);
    if (k < 0.12) ctx.drawImage(buf, 0, y, ow, 1, shift, y, ow, h);
    else if (k > 0.9) ctx.drawImage(buf, 0, y, ow, h, shift - ow * 0.15, y, ow * 1.3, h);
    else ctx.drawImage(buf, 0, y, ow, h, shift, y, ow, h);
    y += h;
    i++;
  }
}
