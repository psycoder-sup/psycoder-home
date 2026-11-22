// Turns a video frame (or the wilting continuation after it) into pixel art: a COLS x ROWS
// grid of tone levels. Every render style draws from this same grid, so the pixel-art shape
// stays constant while the way each pixel is drawn changes.

import type { Frames } from './frames';
import { createWither } from './wither';

export const COLS = 64;
export const ROWS = 96;
/** Tone of each level, 0 = empty. */
export const TONES = [0, 0.24, 0.42, 0.58, 0.74, 0.88, 1];
export const LEVELS = TONES.length - 1;
// Brightness where each level starts. Packed toward the top because the open flower is
// mostly bright: spreading those tones keeps petal overlaps, veins and stamens apart.
const THRESHOLDS = [0.1, 0.35, 0.55, 0.68, 0.79, 0.88];

export interface PixelArt {
  level: Uint8Array; // COLS * ROWS, 0..LEVELS
}

export function createPixelArt(frames: Frames) {
  const { width: fw, height: fh, data, count } = frames;
  const bx = fw / COLS;
  const by = fh / ROWS;
  const level = new Uint8Array(COLS * ROWS);
  const blend = new Float32Array(fw * fh);
  const wither = createWither(frames);

  /** Source brightness (0..1): neighbouring video frames blended, or the wilting bloom. */
  const source = (frame: number, w: number) => {
    if (w > 0) return wither(w);
    const f = Math.min(count - 1, Math.max(0, frame));
    const i0 = Math.floor(f);
    const i1 = Math.min(count - 1, i0 + 1);
    const k = f - i0;
    const a = data[i0];
    const b = data[i1];
    for (let j = 0; j < blend.length; j++) blend[j] = (a[j] * (1 - k) + b[j] * k) / 255;
    return blend;
  };

  /** Pixel art for a (fractional) video frame, or for wither w (0..1) after the last frame. */
  return (frame: number, w = 0): PixelArt => {
    const src = source(frame, w);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        let sum = 0;
        let max = 0;
        let n = 0;
        for (let y = Math.floor(r * by); y < Math.floor((r + 1) * by); y++) {
          for (let x = Math.floor(c * bx); x < Math.floor((c + 1) * bx); x++) {
            const v = src[y * fw + x];
            sum += v;
            if (v > max) max = v;
            n++;
          }
        }
        // Pull dim blocks toward their brightest pixel so the thin stem survives, but leave
        // bright blocks at their average so dark gaps between petals don't get washed out.
        const avg = sum / n;
        const v = avg + (max - avg) * 0.6 * (1 - avg);
        let lv = 0;
        while (lv < THRESHOLDS.length && v >= THRESHOLDS[lv]) lv++;
        level[r * COLS + c] = lv;
      }
    }
    return { level };
  };
}
