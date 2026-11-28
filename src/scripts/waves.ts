// Wave engine: a height field over the water cells, advanced with the discrete wave equation.
// Anything that touches the water stamps a dent into the field; the engine carries it outward
// as rings and wakes that bounce off each other and fade.

/** How strongly a cell is pulled toward its left/right and up/down neighbours each step.
 *  Sideways is stronger, so rings spread wider than tall, like circles on water seen from a
 *  low angle. Their sum must stay under 1 or the field blows up. */
const SPREAD_X = 0.42;
const SPREAD_Y = 0.09;
/** Fraction of wave height kept each step. */
const DAMPING = 0.988;
const MAX_HEIGHT = 2;

export interface Waves {
  /** Current heights, cols * rows, row-major. Re-read after every step: the buffers swap. */
  readonly field: Float32Array;
  /** Push the surface down (or up, if negative) around a cell, in a soft blob. */
  stamp(c: number, r: number, amount: number, radius: number): void;
  step(): void;
}

export function createWaves(cols: number, rows: number): Waves {
  let cur = new Float32Array(cols * rows);
  let prev = new Float32Array(cols * rows);

  return {
    get field() {
      return cur;
    },

    stamp(c, r, amount, radius) {
      // Flatter than wide, to match how the rings spread.
      const ry = Math.max(1, radius * 0.5);
      for (let y = Math.max(1, Math.floor(r - ry * 2)); y <= Math.min(rows - 2, r + ry * 2); y++) {
        for (let x = Math.max(1, Math.floor(c - radius * 2)); x <= Math.min(cols - 2, c + radius * 2); x++) {
          const dx = (x - c) / radius;
          const dy = (y - r) / ry;
          const a = amount * Math.exp(-(dx * dx + dy * dy));
          const i = y * cols + x;
          // Same dent in both buffers: displaced but at rest, so it splits into rings.
          cur[i] = Math.max(-MAX_HEIGHT, Math.min(MAX_HEIGHT, cur[i] - a));
          prev[i] = Math.max(-MAX_HEIGHT, Math.min(MAX_HEIGHT, prev[i] - a));
        }
      }
    },

    step() {
      // Edge cells stay at zero, so waves reflect off the frame.
      for (let y = 1; y < rows - 1; y++) {
        for (let x = 1; x < cols - 1; x++) {
          const i = y * cols + x;
          const h = cur[i];
          prev[i] =
            (2 * h -
              prev[i] +
              SPREAD_X * (cur[i - 1] + cur[i + 1] - 2 * h) +
              SPREAD_Y * (cur[i - cols] + cur[i + cols] - 2 * h)) *
            DAMPING;
        }
      }
      [cur, prev] = [prev, cur];
    },
  };
}
