export const indicator = {
  point: .64 / 14,
  endRadius: 14,
  endCenter: 21,
  halfThickness: 2,
  dotRadius: 2,
  laneStep: 8,
  outline: 1.5,
  previewEdge: 28,
  rim: .9,
  maxDrops: 35,
  rise: .392,
  absorb: .248,
  wetting: .052,
} as const;

export const barGrowth = [7, 11, 14, 15, 14, 11, 7] as const;
export const sensitivity = [.52, .73, .90, 1, .90, .73, .52] as const;
const bandGains = [.58, .65, .90, 1.65, 1.72, 2.20, 2.50];
const step = 1 / 30;
const clamp = (value: number) => Math.min(1, Math.max(0, value));

class Envelope {
  private start = 0;
  private from = 0;
  private target = 0;

  value(time: number) {
    const duration = this.target > this.from ? .036 : .16;
    const remaining = 1 - clamp((time - this.start) / duration);
    return this.target + (this.from - this.target) * remaining ** 2;
  }

  record(level: number, time: number) {
    if (level === this.target || (level !== 0 && Math.abs(level - this.target) < .012)) return;
    this.from = this.value(time);
    this.start = time;
    this.target = level;
  }
}

type Flight = { time: number; x: number; tip: number; radius: number };

// Localized sample syllables stand in for microphone input. The meter and drop dynamics use app units.
export function createIndicatorMotion(syllables: number[][]) {
  const count = Math.ceil((.5 + syllables.length * .68) / step);
  const duration = count * step;
  const samples = new Float32Array(count * barGrowth.length);
  const flights: Flight[] = [];
  const loudness = new Envelope();
  const bands = barGrowth.map(() => new Envelope());
  const lanes = barGrowth.map(() => ({ credit: 0, threshold: 0, active: -Infinity, launch: -Infinity }));
  let voiced = false;
  let seed = 15;
  function nextThreshold() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return .82 + .36 * seed / 2 ** 32;
  }

  for (let frame = 0; frame < count; frame++) {
    const time = frame * step;
    const beat = (time - .24) / .68;
    const word = Math.floor(beat);
    const syllable = syllables[word] ?? [];
    const position = (beat - word) * syllable.length;
    const age = position % 1;
    const strength = (syllable[Math.floor(position)] ?? 0) * clamp(age / .12) * clamp((1 - age) / .41);
    const level = Math.round(strength * 24);
    const input = bands.map((_, lane) => strength * (.7 + .3 * Math.sin(lane * 1.95 + word * 2.1)));
    voiced = (level >= 6 || (voiced && level > 4)) && input.some(value => value >= .10);
    const volumeTarget = clamp((level / 24 - .16) / .84);
    loudness.record(voiced ? volumeTarget * (1.28 - .28 * volumeTarget) : 0, time);
    const volume = loudness.value(time);

    for (let lane = 0; lane < bands.length; lane++) {
      const strength = clamp((input[lane] - .06) / .94);
      const weighted = strength * bandGains[lane];
      bands[lane].record(voiced ? weighted / (1 - strength + weighted) : 0, time);
      const band = bands[lane].value(time);
      const activity = sensitivity[lane] * (volume * (.62 + .38 * band) + (1 - volume) * .28 * band);
      const extent = barGrowth[lane] * activity * (1.45 - .45 * activity) / 2;
      samples[frame * bands.length + lane] = extent;

      const emission = lanes[lane];
      if (time - emission.active >= .20) emission.threshold = 0;
      if (!voiced || activity <= .045) continue;
      if (!emission.threshold) {
        emission.threshold = nextThreshold();
        emission.credit = .50 + .38 * activity;
        emission.launch = -Infinity;
      }
      emission.active = time;
      emission.credit += step * (.30 + 9 * activity * Math.sqrt(activity));
      if (time - emission.launch < .15) {
        emission.credit = Math.min(emission.credit, emission.threshold);
      } else if (emission.credit >= emission.threshold) {
        emission.launch = time;
        emission.credit -= emission.threshold;
        emission.threshold = nextThreshold();
        flights.push({ time, x: (lane - 3) * indicator.laneStep, tip: indicator.dotRadius + extent, radius: 1.34 + .78 * activity });
      }
    }
  }

  const voice = new Float32Array(barGrowth.length);
  const drops = new Float32Array(indicator.maxDrops * 4);
  const contactSlot = new Int8Array(barGrowth.length);
  const contactRadius = new Float32Array(barGrowth.length);
  return (seconds: number, recording: boolean, showDrops: boolean, preview: boolean) => {
    const elapsed = seconds % duration;
    const offset = Math.min(count - 1, Math.floor(elapsed / step)) * voice.length;
    for (let lane = 0; lane < voice.length; lane++) voice[lane] = recording ? samples[offset + lane] : 0;

    let active = 0;
    if (recording && showDrops) {
      contactSlot.fill(-1);
      for (const { time, x, tip, radius } of flights) {
        const age = (elapsed - time + duration) % duration;
        if (age >= indicator.rise + indicator.absorb) continue;
        let index = active;
        // As on the Mac, only the largest contact in each lane joins the preview rim.
        if (preview && age >= indicator.rise) {
          const lane = x / indicator.laneStep + 3;
          const fraction = (age - indicator.rise) / indicator.absorb;
          const remaining = radius * (1 - fraction ** 2 * (3 - 2 * fraction));
          const previous = contactSlot[lane];
          if (previous >= 0) {
            if (contactRadius[lane] >= remaining) continue;
            index = previous;
          }
          contactSlot[lane] = index;
          contactRadius[lane] = remaining;
        }
        const slot = index * 4;
        drops[slot] = x;
        drops[slot + 1] = tip;
        drops[slot + 2] = radius;
        drops[slot + 3] = age;
        if (index === active) active++;
        if (active === indicator.maxDrops) break;
      }
    }
    return { voice, drops, count: active };
  };
}
