// The video ends in full bloom; this continues the life cycle from its last frame.
// As w goes 0 -> 1 the flower fades and its petals swing down and close, the head nods as
// the stem bends, the petals shrivel from their edges and dry out darker, a few bits drift
// to the ground, and the whole plant withers away where it stood. At the very end the
// video's first frame (the seed at the base) fades back in, so growth restarts in place.

import type { Frames } from './frames';

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const hash = (x: number, y: number, s = 0) => {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const DOWN = Math.PI / 2;

/** Brightness that counts as "plant". */
const SOLID = 60;
/** How many pixels in from the petal edges the shrivel eats at most. */
const SHRIVEL = 6;
/** Share of shrivelled head blocks that drift down instead of just vanishing. */
const DRIFT_SHARE = 0.08;
const BLOCK = 2;

interface Shape {
  hx: number;
  hy: number;
  r: number;
  headBottom: number;
  ground: number;
}

function measure(p: Uint8Array, W: number, H: number): Shape {
  const width = (y: number) => {
    let n = 0;
    for (let x = 0; x < W; x++) if (p[y * W + x] > SOLID) n++;
    return n;
  };
  let top = 0;
  while (top < H && width(top) === 0) top++;
  let ground = H - 1;
  while (ground > top && width(ground) === 0) ground--;
  let headBottom = top + 1;
  while (headBottom < ground - 2 && !(width(headBottom) <= 4 && width(headBottom + 1) <= 4 && width(headBottom + 2) <= 4))
    headBottom++;
  let sx = 0;
  let sy = 0;
  let n = 0;
  let minX = W;
  let maxX = 0;
  for (let y = top; y < headBottom; y++)
    for (let x = 0; x < W; x++)
      if (p[y * W + x] > SOLID) {
        sx += x;
        sy += y;
        n++;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
      }
  return { hx: sx / n, hy: sy / n, r: Math.max(4, (maxX - minX) / 2), headBottom, ground };
}

/** Distance (in pixels, chamfer 3-4 / 3) from each plant pixel to the nearest background pixel. */
function edgeDistance(p: Uint8Array, W: number, H: number) {
  const d = new Float32Array(W * H);
  const BIG = 1e6;
  for (let i = 0; i < d.length; i++) d[i] = p[i] > SOLID ? BIG : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : d[y * W + x]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
    }
  for (let i = 0; i < d.length; i++) d[i] /= 3;
  return d;
}

interface Pose {
  /** Petals swing toward hanging down (0..~0.6). */
  swing: number;
  /** Head scale. */
  shrink: number;
  /** Head tilt (radians) and stem bend / sink (pixels at the head). */
  nod: number;
  bend: number;
  drop: number;
  /** How far in from the edges the petals have shrivelled. */
  shrivel: number;
  /** Brightness lost to drying, and extra loss in blotches. */
  dry: number;
  blotch: number;
  /** The old plant fading out at the end. */
  gone: number;
}

export function createWither(frames: Frames) {
  const { width: W, height: H } = frames;
  const base = frames.data[frames.count - 1];
  const first = frames.data[0];
  const shape = measure(base, W, H);
  const dist = edgeDistance(base, W, H);
  const out = new Float32Array(W * H);
  const { hx, hy, r: R, headBottom, ground } = shape;
  const span = Math.max(1, ground - hy);

  // Stages overlap: the flower closes and nods first, then shrivels and dries, and only
  // once it has hung there withered for a while does it fade out.
  const poseAt = (w: number): Pose => {
    const close = smooth(0, 0.5, w);
    const dryUp = smooth(0.2, 0.75, w);
    return {
      swing: 0.65 * close,
      shrink: 1 - 0.4 * dryUp,
      nod: 0.6 * close,
      bend: W * 0.08 * close,
      drop: H * 0.06 * close,
      shrivel: SHRIVEL * dryUp,
      dry: 0.4 * smooth(0.1, 0.8, w),
      blotch: 0.25 * smooth(0.4, 0.9, w),
      gone: smooth(0.8, 0.97, w),
    };
  };

  const sample = (x: number, y: number) => {
    if (x < 0 || y < 0 || x > W - 1 || y > H - 1) return 0;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(W - 1, x0 + 1);
    const y1 = Math.min(H - 1, y0 + 1);
    const fx = x - x0;
    const fy = y - y0;
    const top = base[y0 * W + x0] * (1 - fx) + base[y0 * W + x1] * fx;
    const bot = base[y1 * W + x0] * (1 - fx) + base[y1 * W + x1] * fx;
    return (top * (1 - fy) + bot * fy) / 255;
  };

  const bendAt = (y: number, p: Pose) => {
    const t = clamp((ground - y) / span, 0, 1.3);
    return { x: p.bend * t * t, y: p.drop * t * t };
  };
  const rotate = (x: number, y: number, cx: number, cy: number, a: number): [number, number] => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
  };

  /** Where a bloom pixel ends up under pose p (used for things that leave the plant). */
  const forward = (x: number, y: number, p: Pose): [number, number] => {
    const dx = x - hx;
    const dy = y - hy;
    const rr = Math.hypot(dx, dy);
    const a = p.swing * Math.min(1, rr / R);
    const th = DOWN + wrap(Math.atan2(dy, dx) - DOWN) * (1 - a);
    let px = hx + Math.cos(th) * rr * p.shrink;
    let py = hy + Math.sin(th) * rr * p.shrink;
    [px, py] = rotate(px, py, hx, headBottom, p.nod);
    const b = bendAt(py, p);
    return [px + b.x, py + b.y];
  };

  /** Inverse of forward for the head: where to read from for an output pixel, or null. */
  const inverseHead = (x: number, y: number, p: Pose): [number, number] | null => {
    const [ux, uy] = rotate(x, y, hx, headBottom, -p.nod);
    const dx = (ux - hx) / p.shrink;
    const dy = (uy - hy) / p.shrink;
    const rr = Math.hypot(dx, dy);
    const a = p.swing * Math.min(1, rr / R);
    const d = wrap(Math.atan2(dy, dx) - DOWN) / (1 - a);
    if (Math.abs(d) > Math.PI) return null;
    return [hx + Math.cos(DOWN + d) * rr, hy + Math.sin(DOWN + d) * rr];
  };

  // The bloom nearly fills the frame width, so tilting and bending the head pushes petals
  // past the edge, where they'd be cut off. Track the head's outline and, per pose, nudge
  // the bend back (or shrink the head a little more) until it fits.
  const outline: [number, number][] = [];
  for (let y = 0; y < headBottom; y += 3)
    for (let x = 0; x < W; x += 3) if (base[y * W + x] > SOLID) outline.push([x, y]);
  const MARGIN = 6;

  const fit = (p: Pose): Pose => {
    const q = { ...p };
    for (let k = 0; k < 4; k++) {
      let minX = W;
      let maxX = 0;
      let minY = H;
      for (const [x, y] of outline) {
        const [fx, fy] = forward(x, y, q);
        if (fx < minX) minX = fx;
        if (fx > maxX) maxX = fx;
        if (fy < minY) minY = fy;
      }
      const over = maxX - (W - 1 - MARGIN);
      const under = MARGIN - minX;
      const above = MARGIN - minY;
      if (over <= 0 && under <= 0 && above <= 0) break;
      if ((over > 0 && under > 0) || above > 0) {
        // Too big to fit by moving: shrink toward the head center.
        const half = Math.max(1, (maxX - minX) / 2);
        q.shrink *= Math.max(0.6, 1 - Math.max(over, under, above, 0) / half);
      } else {
        q.bend -= over > 0 ? over : -under;
      }
    }
    return q;
  };
  const poseFor = (w: number) => fit(poseAt(w));

  // A few head blocks drift to the ground as they shrivel away. Each leaves when the
  // shrivel front reaches its depth.
  const drifters: { x0: number; y0: number; v: number; h: number; leave: number }[] = [];
  for (let by = 0; by < headBottom / BLOCK; by++)
    for (let bx = 0; bx < W / BLOCK; bx++) {
      const x = bx * BLOCK;
      const y = by * BLOCK;
      const v = base[y * W + x] / 255;
      if (v < 0.35 || hash(bx, by, 4) > DRIFT_SHARE) continue;
      const depth = dist[y * W + x] - hash(bx, by, 5) * 2;
      // Find the w where the shrivel front passes this depth.
      let lo = 0;
      let hi = 1;
      for (let k = 0; k < 16; k++) {
        const mid = (lo + hi) / 2;
        if (poseAt(mid).shrivel < depth) lo = mid;
        else hi = mid;
      }
      if (hi >= 1) continue;
      const [x0, y0] = forward(x, y, poseFor(hi));
      drifters.push({ x0, y0, v, h: hash(bx, by, 6), leave: hi });
    }

  const put = (x: number, y: number, v: number) => {
    const xx = Math.round(x);
    const yy = Math.round(y);
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) return;
    const k = yy * W + xx;
    if (v > out[k]) out[k] = v;
  };

  return (w: number): Float32Array => {
    const p = poseFor(w);
    out.fill(0);

    for (let y = 0; y < H; y++) {
      const b = bendAt(y, p);
      for (let x = 0; x < W; x++) {
        let sx = x - b.x;
        let sy = y - b.y;
        // The head (and the top of the stem near it) also closes, shrinks and nods.
        const near = smooth(R * 1.8, R * 0.9, Math.hypot(sx - hx, sy - hy));
        if (near > 0) {
          const src = inverseHead(sx, sy, p);
          if (!src) {
            if (near > 0.5) continue;
          } else {
            sx += (src[0] - sx) * near;
            sy += (src[1] - sy) * near;
          }
        }
        let v = sample(sx, sy);
        if (v <= 0.02) continue;
        if (sy < headBottom) {
          const i = clamp(Math.round(sy), 0, H - 1) * W + clamp(Math.round(sx), 0, W - 1);
          const jitter = hash(Math.floor(sx / BLOCK), Math.floor(sy / BLOCK), 5) * 2;
          if (dist[i] - jitter < p.shrivel) continue;
        }
        // The stem is already dim, so it dries more gently or it would vanish long before the head.
        const dry = sy < headBottom ? p.dry : p.dry * 0.4;
        v *= (1 - dry - p.blotch * hash(x >> 2, y >> 2, 2)) * (1 - p.gone);
        out[y * W + x] = v;
      }
    }

    // Drifting bits: a slow fall with a sway, then they lie at the base and fade with the plant.
    for (const d of drifters) {
      if (w < d.leave) continue;
      const { x0, y0 } = d;
      const fall = H * 1.4;
      const land = Math.sqrt(Math.max(0, ground - 1 - y0) / fall);
      const a = Math.min(w - d.leave, land);
      const x = clamp(x0 + Math.sin(d.h * 30 + a * 9) * 4 + a * 8, MARGIN, W - 1 - MARGIN - BLOCK);
      const y = Math.min(ground - 1 - Math.floor(d.h * 3), y0 + a * a * fall);
      const v = d.v * (1 - p.dry) * 0.8 * (1 - p.gone);
      for (let j = 0; j < BLOCK; j++) for (let i = 0; i < BLOCK; i++) put(x + i, y + j, v);
    }

    // The seed at the base (the video's first frame) comes back as the old plant goes.
    const again = smooth(0.88, 1, w);
    if (again > 0) for (let k = 0; k < out.length; k++) out[k] = Math.max(out[k], (first[k] / 255) * again);
    return out;
  };
}
