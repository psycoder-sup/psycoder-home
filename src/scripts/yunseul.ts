// 윤슬 (yunseul): sunlight glittering on small ripples, drawn as a grid of square pixels.
// Each water cell asks one question per frame: is the ripple under me tilted far enough to
// bounce the sun at the viewer? Inside the sun's glitter path a small tilt is enough, so the
// path is dense with glints; away from it only the steepest ripples flash.

import { createWaves, type Waves } from './waves';

/** Glint fills, dimmest to brightest. Index 0 is unused (no glint). */
const GLINT = ['', '#4a3b08', '#8f7414', '#ffd12a', '#ffe680', '#ffffff'];
const LEVELS = GLINT.length - 1;
/** Unlit water: two faint tones so the ripples read even outside the glitter path. */
const WATER = ['#0d0d0d', '#171717'];
/** Sun disc tones, edge to core. */
const SUN = ['#f2bd14', '#ffd12a', '#ffdc55', '#ffe680', '#fff3b8'];
/** Sun position across the width, 0..1: fixed on the right, clear of the copy. */
const SUN_X = 0.72;
const HORIZON = 0.32;
/** Wave engine steps per second, independent of the display's frame rate. */
const WAVE_HZ = 45;
const SPLASH = 2;
const SPLASH_RADIUS = 3;

const hash = (x: number, y: number, s = 0) => {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
};

export function mountYunseul(canvas: HTMLCanvasElement, readout: HTMLElement | null) {
  const ctx = canvas.getContext('2d')!;

  let dpr = 1;
  let cell = 1;
  let size = 1;
  let cols = 0;
  let rows = 0;
  let horizon = 0;
  /** Size the sun and its glitter path are scaled to: the water's height, or less on a
   *  narrow screen so they don't swallow its width. */
  let span = 0;
  let gx = 0;
  let gy = 0;
  /** Per water row: distance from the viewer (large at the horizon) and depth 0..1 toward it. */
  let dist = new Float32Array(0);
  let depth = new Float32Array(0);
  /** Covers the water rows only: engine row 0 is the horizon row. */
  let waves: Waves = createWaves(1, 1);

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    const w = Math.max(1, Math.round(cw * dpr));
    const h = Math.max(1, Math.round(ch * dpr));
    canvas.width = w;
    canvas.height = h;
    const css = Math.min(12, Math.max(6, Math.round(Math.min(cw, ch) / 90)));
    cell = Math.max(2, Math.round(css * dpr));
    size = cell - Math.max(1, Math.round(cell * 0.1));
    // Full bleed: one extra partial cell on each side rather than a margin.
    cols = Math.ceil(w / cell);
    rows = Math.ceil(h / cell);
    gx = Math.floor((w - cols * cell) / 2);
    gy = Math.floor((h - rows * cell) / 2);
    horizon = Math.round(rows * HORIZON);
    span = Math.min(rows, cols * 0.7);
    waves = createWaves(cols, rows - horizon);
    dist = new Float32Array(rows);
    depth = new Float32Array(rows);
    for (let r = horizon; r < rows; r++) {
      const d = (r - horizon + 0.5) / (rows - horizon);
      depth[r] = d;
      dist[r] = 1 / (d + 0.08);
    }
  };

  /** The sun is a plain disc. Each pixel in it slowly breathes between tones at its own pace,
   *  brighter toward the centre, so the disc shimmers without changing shape. */
  const drawSun = (sunC: number, t: number) => {
    const R = Math.max(3, Math.round(span * 0.055));
    // The extra 0.4 rounds off the single-pixel nubs a whole-number radius leaves on each side.
    const edge = R + 0.4;
    const cy = horizon - R - Math.max(1, Math.round(R * 0.6));
    for (let r = Math.max(0, Math.floor(cy - R)); r < horizon; r++) {
      for (let c = Math.max(0, Math.floor(sunC - R)); c <= Math.min(cols - 1, sunC + R); c++) {
        const d = Math.hypot(c - sunC, r - cy);
        if (d > edge) continue;
        const breath = 0.5 + 0.5 * Math.sin(t * (0.6 + hash(c, r, 1) * 1.2) + hash(c, r, 2) * Math.PI * 2);
        const v = Math.max(0, 1 - d / R) * 0.6 + breath * 0.4;
        ctx.fillStyle = SUN[Math.min(SUN.length - 1, Math.floor(v * SUN.length))];
        ctx.fillRect(gx + c * cell, gy + r * cell, size, size);
      }
    }
  };

  const draw = (t: number) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Snapped to a whole cell so the disc is symmetric.
    const sunC = Math.round(SUN_X * cols);
    drawSun(sunC, t);

    const swell = waves.field;

    let glints = 0;
    for (let r = horizon; r < rows; r++) {
      const z = dist[r];
      const d = depth[r];
      // The glitter path: a band under the sun that widens and wanders toward the viewer.
      const width = span * (0.09 + 0.2 * d);
      const centre = sunC + span * 0.05 * d * Math.sin(z * 3 + t * 0.2);
      // Far water is packed with ripples facing every way, so near the horizon almost any
      // of them catches the sun and the path is a dense sheet. Close up, only the crests
      // do: the bar rises with nearness and the glints thin out into separate streaks.
      const onPath = -0.35 + d;
      // Glints stretch sideways as they near: one cell far away, short dashes close up.
      const dash = 1 + d * 2.5;
      for (let c = 0; c < cols; c++) {
        const u = ((c - sunC) / rows) * z;
        // Ripple tilt: three wave trains rolling toward the viewer. They vary far faster
        // toward the horizon than sideways, so crests lie in long, slightly wavy rows.
        const bend = 0.9 * Math.sin(u * 3 + z * 2 + t * 0.3);
        let n =
          0.55 * Math.sin(z * 22 + u * 5 + bend + t * 1.1) +
          0.3 * Math.sin(z * 41 - u * 9 + t * 1.7 + 1.3) +
          0.15 * Math.sin(z * 67 + u * 17 + t * 2.3 + 4.1);
        // Per-dash twinkle breaks each crest into separate sparks.
        const k = Math.floor(c / dash);
        n += (hash(k, r, Math.floor(t * 5 + hash(k, r) * 5)) - 0.5) * 0.6;

        // Waves from the engine tilt the surface too. tanh keeps a fresh splash from
        // whiting out its whole neighbourhood.
        n += 0.9 * Math.tanh(swell[(r - horizon) * cols + c] * 3);

        const dx = (c - centre) / width;
        const threshold = 0.95 - (0.95 - onPath) * Math.exp(-dx * dx);
        const v = (n - threshold) / (1.3 - threshold);
        if (v > 0) {
          ctx.fillStyle = GLINT[Math.min(LEVELS, Math.ceil(v ** 0.8 * LEVELS))];
          glints++;
        } else if (n > 0.3) ctx.fillStyle = WATER[1];
        else if (n > -0.1) ctx.fillStyle = WATER[0];
        else continue;
        ctx.fillRect(gx + c * cell, gy + r * cell, size, size);
      }
    }

    if (readout) {
      readout.textContent = `glints ${String(glints).padStart(4, '0')}`;
    }
  };

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const origin = performance.now();
  let raf = 0;
  let last = origin;
  let owed = 0;
  let visible = true;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!visible) {
      last = now;
      return;
    }
    // Fixed-rate engine steps, capped so a stalled tab doesn't replay a backlog.
    const dt = (now - last) / 1000;
    last = now;
    owed = Math.min(3, owed + dt * WAVE_HZ);
    for (; owed >= 1; owed--) waves.step();
    draw((now - origin) / 1000);
  };

  const run = () => {
    cancelAnimationFrame(raf);
    resize();
    if (reduced.matches) draw(0);
    else raf = requestAnimationFrame(frame);
  };

  new ResizeObserver(() => {
    resize();
    if (reduced.matches) draw(0);
  }).observe(canvas);
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);
  reduced.addEventListener('change', run);

  const toCell = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return {
      c: ((e.clientX - rect.left) * dpr - gx) / cell,
      r: ((e.clientY - rect.top) * dpr - gy) / cell,
    };
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (reduced.matches) return;
    const { c, r } = toCell(e);
    waves.stamp(c, Math.max(SPLASH_RADIUS, r - horizon), SPLASH, SPLASH_RADIUS);
  });

  run();
}
