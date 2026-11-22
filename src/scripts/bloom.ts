// Hero animation: the flower video plays as pixel art (seed -> sprout -> bud -> bloom) while
// the way its pixels are drawn cuts between styles (with a short glitch at each cut), holds
// the bloom cycling styles, then fades and withers away in place, and grows again from the
// same spot.

import type { Frames } from './frames';
import { COLS, ROWS, createPixelArt } from './grid';
import { RENDERERS, slices, type StyleName } from './styles';

const GROW = 7;
// Keyed on growth g (0..1 through the video), lined up with the video's stages.
const GROW_STYLES: [number, StyleName][] = [
  [0.0, 'pixel'],
  [0.18, 'scan'],
  [0.32, 'dither'],
  [0.46, 'dots'],
  [0.6, 'ascii'],
  [0.7, 'outline'],
  [0.84, 'pixel'],
];
const HOLD_STYLES: StyleName[] = ['digits', 'dots', 'ascii', 'dither', 'outline', 'pixel'];
const STEP = 1.4;
const HOLD = HOLD_STYLES.length * STEP;
const WITHER = 6;
// Keyed on wither w (0..1). The dim, withered stage reads best as plain pixels, and ending
// on pixel (how growth starts) means the loop seam has no cut.
const WITHER_STYLES: [number, StyleName][] = [
  [0.0, 'pixel'],
  [0.3, 'dither'],
  [0.6, 'pixel'],
];
const LOOP = GROW + HOLD + WITHER;
const GLITCH = 0.12;
/** While holding the bloom, drift back and forth over this many final frames so it breathes. */
const BREATHE = 14;

const growStage = (g: number) => (g < 0.18 ? 'seed' : g < 0.4 ? 'sprout' : g < 0.68 ? 'bud' : 'bloom');

const pick = (steps: [number, StyleName][], x: number) => {
  let style = steps[0][1];
  for (const [from, s] of steps) if (x >= from) style = s;
  return style;
};

function timeline(t: number) {
  const lt = t % LOOP;
  if (lt < GROW) {
    const g = lt / GROW;
    return { lt, g, hold: 0, w: 0, style: pick(GROW_STYLES, g), stage: growStage(g) };
  }
  if (lt < GROW + HOLD) {
    const hold = lt - GROW;
    const style = HOLD_STYLES[Math.min(HOLD_STYLES.length - 1, Math.floor(hold / STEP))];
    return { lt, g: 1, hold, w: 0, style, stage: 'bloom' };
  }
  const w = Math.min(1, (lt - GROW - HOLD) / WITHER);
  const stage = w < 0.3 ? 'fade' : w < 0.9 ? 'wither' : 'seed';
  return { lt, g: 1, hold: 0, w, style: pick(WITHER_STYLES, w), stage };
}

export function mountBloom(
  canvas: HTMLCanvasElement,
  readout: HTMLElement | null,
  replantButton: HTMLButtonElement | null,
  frames: Frames,
) {
  const ctx = canvas.getContext('2d')!;
  const buf = document.createElement('canvas');
  const bctx = buf.getContext('2d')!;
  const pixelArt = createPixelArt(frames);
  const last = frames.count - 1;

  /** Video frame for growth g, plus a slow ease back and forth while holding the bloom.
   *  Two full swings that end back on the last frame, so the wilt starts without a jump. */
  const frameAt = (g: number, hold: number) =>
    g * last - BREATHE * (0.5 - 0.5 * Math.cos((hold / HOLD) * Math.PI * 4));

  let dpr = 1;
  let cell = 1;
  let gx = 0;
  let gy = 0;

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    canvas.width = buf.width = w;
    canvas.height = buf.height = h;
    // Whole-pixel cells keep the pixel art crisp.
    cell = Math.max(1, Math.floor(Math.min(w / COLS, h / ROWS)));
    gx = Math.floor((w - cell * COLS) / 2);
    gy = Math.floor((h - cell * ROWS) / 2);
  };

  const draw = (target: CanvasRenderingContext2D, frame: number, w: number, style: StyleName) => {
    target.fillStyle = '#000';
    target.fillRect(0, 0, canvas.width, canvas.height);
    RENDERERS[style]({ ctx: target, x: gx, y: gy, cell, art: pixelArt(frame, w) });
  };

  const render = (frame: number, w: number, style: StyleName, t: number, glitch: boolean) => {
    if (glitch) {
      draw(bctx, frame, w, style);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      slices(ctx, buf, t, dpr);
    } else {
      draw(ctx, frame, w, style);
    }
  };

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  // ?t=<seconds> starts the loop part-way through (handy for checking a style).
  const skip = Number(new URLSearchParams(location.search).get('t')) || 0;
  let start = performance.now() - skip * 1000;
  let lastStyle: StyleName | null = null;
  let changedAt = 0;
  let raf = 0;
  let visible = true;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!visible) return;
    const t = (now - start) / 1000;
    const { lt, g, hold, w, style, stage } = timeline(t);
    if (style !== lastStyle) {
      lastStyle = style;
      changedAt = t;
    }
    render(frameAt(g, hold), w, style, t, t - changedAt < GLITCH);
    if (readout) readout.textContent = `${stage} / ${style}   t+${lt.toFixed(1).padStart(4, '0')}`;
  };

  const still = () => {
    render(last, 0, 'pixel', 0, false);
    if (readout) readout.textContent = 'bloom / pixel';
  };

  const run = () => {
    cancelAnimationFrame(raf);
    resize();
    // Replanting only means something while the animation runs.
    if (replantButton) replantButton.hidden = reduced.matches;
    if (reduced.matches) still();
    else raf = requestAnimationFrame(frame);
  };

  new ResizeObserver(() => {
    resize();
    if (reduced.matches) still();
  }).observe(canvas);
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);
  reduced.addEventListener('change', run);

  // The button replants the seed for keyboard and screen-reader users; clicking the canvas
  // is a pointer shortcut for the same thing.
  const replant = () => {
    if (reduced.matches) return;
    start = performance.now();
    lastStyle = null;
  };
  canvas.addEventListener('click', replant);
  replantButton?.addEventListener('click', replant);

  run();
}
