type Point = { x: number; y: number };
type Droplet = { origin: Point; launch: number; radius: number };
type Glyph = { text: string; start: number };
type Preview = { time: number; text: string; glyphs: Glyph[] };
type Playback = 'loop' | 'single' | 'hold';
type Envelope = { start: number; from: number; target: number };
type Lane = { credit: number; threshold: number; lastActive: number; lastLaunch: number };

const glyphFade = 0.26;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const bars = [7, 11, 14, 15, 14, 11, 7];
const sensitivity = [0.52, 0.73, 0.90, 1, 0.90, 0.73, 0.52];
const bandGains = [0.58, 0.65, 0.90, 1.65, 1.72, 2.20, 2.50];
const meterStep = 1 / 30;
const gap = 8;
const sentenceStart = 0.24;
const wordBeat = 0.68;
const riseTime = 0.392;
const wettingTime = 0.052;
const absorptionTime = 0.248;
const lifetime = riseTime + absorptionTime;
const rimWidth = 0.9;
const white = 'rgb(255 255 255 / 92%)';
const rimColor = 'rgb(255 255 255 / 28%)';

const bandProfiles = [
  [0.58, 0.35, 0.97, 0.22, 0.82, 0.5, 0.66],
  [0.58, 0.35, 0.22, 0.97, 0.82, 0.5, 0.66],
  [0.35, 0.82, 0.58, 0.5, 0.22, 0.97, 0.66],
  [0.82, 0.5, 0.66, 0.35, 0.97, 0.22, 0.58],
  [0.66, 0.97, 0.58, 0.82, 0.5, 0.35, 0.22],
];

const limit = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => {
  const t = limit(value);
  return t * t * (3 - 2 * t);
};
const lerp = (start: number, end: number, t: number) => start + (end - start) * t;

function speechAt(time: number, envelope: number[][]) {
  const beat = (time - sentenceStart) / wordBeat;
  const word = Math.floor(beat);
  const levels = envelope[word];
  if (!levels) return { volume: 0, bands: bars.map(() => 0) };
  const syllable = (beat - word) * levels.length;
  const index = Math.floor(syllable);
  const span = wordBeat / levels.length;
  const age = (syllable - index) * span;
  const attack = smooth(age / 0.025);
  const release = smooth((span - age) / Math.min(0.09, span * 0.43));
  const volume = levels[index] * attack * release;
  const bands = bandProfiles[(word + index) % bandProfiles.length].map((weight) => volume * weight);
  return { volume, bands };
}

function barHeight(level: number, lane: number) {
  return 4 + bars[lane] * level * (1.45 - 0.45 * level);
}

function barX(lane: number) {
  return (lane - 3) * gap;
}

function envelopeValue({ start, from, target }: Envelope, time: number) {
  const duration = target > from ? 0.036 : 0.16;
  return target + (from - target) * (1 - limit((time - start) / duration)) ** 2;
}

function recordLevel(state: Envelope, target: number, time: number) {
  if (target === state.target || (target !== 0 && Math.abs(target - state.target) < 0.012)) return;
  state.from = envelopeValue(state, time);
  state.start = time;
  state.target = target;
}

function createVoice(envelope: number[][], duration: number) {
  const empty = () => ({ start: 0, from: 0, target: 0 });
  const loudness = empty();
  const bands = bars.map(empty);
  const lanes: (Lane | undefined)[] = bars.map(() => undefined);
  const levels: number[][] = [];
  const droplets: Droplet[] = [];

  let voiced = false;
  let seed = 73;
  const threshold = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return 0.82 + 0.36 * (seed / 2 ** 32);
  };

  for (let frame = 0; frame * meterStep <= duration; frame++) {
    const time = frame * meterStep;
    const sample = speechAt(time, envelope);
    const meter = Math.round(sample.volume * 24);
    voiced = (meter >= 6 || (voiced && meter > 4)) && sample.bands.some((band) => band >= 0.10);
    const strength = limit((meter / 24 - 0.16) / 0.84);
    recordLevel(loudness, voiced ? strength * (1.28 - 0.28 * strength) : 0, time);
    const volume = envelopeValue(loudness, time);
    const reading = bands.map((band, lane) => {
      const strength = limit((sample.bands[lane] - 0.06) / 0.94);
      const weighted = strength * bandGains[lane];
      recordLevel(band, voiced ? weighted / (1 - strength + weighted) : 0, time);
      const activity = envelopeValue(band, time);
      return sensitivity[lane] * (volume * (0.62 + 0.38 * activity) + (1 - volume) * 0.28 * activity);
    });
    levels.push(reading);

    for (let lane = 0; lane < bars.length; lane++) {
      const activity = reading[lane];
      let state = lanes[lane];
      if (state && time - state.lastActive >= 0.20) state = lanes[lane] = undefined;
      if (!voiced || activity <= 0.045) continue;
      state ??= lanes[lane] = { credit: 0.50 + 0.38 * activity, threshold: threshold(), lastActive: time, lastLaunch: -Infinity };
      state.lastActive = time;
      state.credit += meterStep * (0.30 + 9 * activity * Math.sqrt(activity));
      if (time - state.lastLaunch < 0.15) {
        state.credit = Math.min(state.credit, state.threshold);
        continue;
      }
      if (state.credit < state.threshold) continue;
      state.credit -= state.threshold;
      state.threshold = threshold();
      state.lastLaunch = time;
      const radius = 1.34 + 0.78 * activity;
      droplets.push({
        origin: { x: barX(lane), y: -barHeight(activity, lane) / 2 - radius },
        launch: time,
        radius,
      });
    }
  }
  return { levels, droplets };
}

function drawAbsorption(ctx: CanvasRenderingContext2D, x: number, rim: number, size: number, age: number) {
  const absorbed = smooth(age / absorptionTime);
  const wetted = smooth(age / wettingTime);
  const radius = size * (1 - absorbed);
  const angle = 0.88 * wetted + 0.11 * absorbed;
  const centerY = rim + radius * (1 - 0.12 * absorbed);
  const jointX = radius * Math.sin(angle);
  const jointY = centerY - radius * Math.cos(angle);
  const shoulder = Math.min(3.75, radius * (Math.sin(angle) + 1.42 * wetted));
  const shoulderRun = shoulder - jointX;
  const tangent = Math.min(radius * 0.40, Math.max(0, jointY - rim) / Math.max(0.001, Math.sin(angle)) * 0.72);
  const handleX = jointX - tangent * Math.cos(angle);
  const handleY = jointY - tangent * Math.sin(angle);

  const pendant = new Path2D();
  pendant.moveTo(x + shoulder, rim);
  pendant.bezierCurveTo(x + shoulder - shoulderRun / 2, rim, x + handleX, handleY, x + jointX, jointY);
  pendant.arc(x, centerY, radius, angle - Math.PI / 2, 3 * Math.PI / 2 - angle);
  pendant.bezierCurveTo(x - handleX, handleY, x - shoulder + shoulderRun / 2, rim, x - shoulder, rim);
  pendant.closePath();
  ctx.fillStyle = rimColor;
  ctx.fill(pendant);

  const outer = radius * (1.055 + 1.05 * wetted);
  const glow = ctx.createRadialGradient(x, centerY, radius * 0.91, x, centerY, outer);
  glow.addColorStop(0, 'rgb(255 255 255 / 89%)');
  glow.addColorStop(0.47, 'rgb(255 255 255 / 54%)');
  glow.addColorStop(1, 'rgb(255 255 255 / 0%)');
  const litRim = new Path2D(pendant);
  litRim.rect(x - outer, rim - rimWidth, outer * 2, rimWidth);
  ctx.fillStyle = glow;
  ctx.fill(litRim);
}

function drawDroplet(ctx: CanvasRenderingContext2D, { origin, radius }: Droplet, center: Point, rim: number, age: number) {
  const x = center.x + origin.x;
  const y = center.y + origin.y;
  const contactY = rim + radius;
  const head = lerp(y, contactY, age / riseTime);
  const tail = lerp(y, contactY, Math.max(0, age - 0.055) / riseTime);
  ctx.strokeStyle = 'rgb(255 255 255 / 26%)';
  ctx.lineWidth = radius * 0.7;
  ctx.beginPath();
  ctx.moveTo(x, tail);
  ctx.lineTo(x, head);
  ctx.stroke();

  ctx.fillStyle = white;
  ctx.beginPath();
  ctx.arc(x, head, radius, 0, Math.PI * 2);
  ctx.fill();
}

function revise(previous: Glyph[], text: string, start: number): Glyph[] {
  const next = Array.from(segmenter.segment(text), ({ segment }) => segment);
  const oldKeys = previous.map((glyph) => glyph.text.normalize());
  const newKeys = next.map((glyph) => glyph.normalize());
  const sizes = Array.from({ length: previous.length + 1 }, () => new Uint16Array(next.length + 1));

  for (let old = previous.length - 1; old >= 0; old--) {
    for (let incoming = next.length - 1; incoming >= 0; incoming--) {
      sizes[old][incoming] = oldKeys[old] === newKeys[incoming]
        ? sizes[old + 1][incoming + 1] + 1
        : Math.max(sizes[old + 1][incoming], sizes[old][incoming + 1]);
    }
  }

  const result = next.map((text) => ({ text, start }));
  let old = 0;
  let incoming = 0;
  while (old < previous.length && incoming < next.length) {
    if (oldKeys[old] === newKeys[incoming]) {
      result[incoming++].start = previous[old++].start;
    } else if (sizes[old + 1][incoming] >= sizes[old][incoming + 1]) {
      old++;
    } else {
      incoming++;
    }
  }
  return result;
}

function makePreviews(lines: string[], [partial, corrected]: string[]): Preview[][] {
  let index = 0;
  return lines.map((line) => {
    const frames: Preview[] = [];
    let prefix = '';
    for (const word of line.split(' ')) {
      const time = sentenceStart + (index++ + 0.65) * wordBeat;
      const isCorrection = word === corrected;
      const next = prefix + (isCorrection ? partial : word);
      const glyphs = revise(frames.at(-1)?.glyphs ?? [], next, time);
      frames.push({ time, text: prefix + word, glyphs });
      if (isCorrection) {
        const correctionTime = time + 0.32;
        frames.push({ time: correctionTime, text: prefix + word, glyphs: revise(glyphs, prefix + word, correctionTime) });
      }
      prefix += word + ' ';
    }
    return frames;
  });
}

function mount(demo: HTMLElement) {
  const canvas = demo.querySelector<HTMLCanvasElement>('canvas')!;
  const panel = demo.querySelector<HTMLElement>('[data-transcript]')!;
  const chip = demo.querySelector<HTMLElement>('.demo-chip')!;
  const result = demo.querySelector<HTMLElement>('[data-demo-result]')!;
  const announcement = demo.querySelector<HTMLElement>('[data-demo-announcement]')!;
  const control = document.querySelector<HTMLButtonElement>('[data-demo-toggle]')!;
  const hold = document.querySelector<HTMLButtonElement>('[data-demo-hold]')!;
  const label = control.querySelector<HTMLElement>('[data-demo-label]')!;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const lines = [...panel.children].map((line) => line.textContent?.trim() ?? '');
  const envelope: number[][] = JSON.parse(demo.dataset.envelope ?? '[]');
  const previews = makePreviews(lines, JSON.parse(demo.dataset.correction ?? '[]'));
  const duration = sentenceStart + envelope.length * wordBeat + 0.8;
  const voice = createVoice(envelope, duration);
  const finishedText = lines.join(' ');
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const firstText = previews[0][0].time;
  const loopEnd = duration + 0.84;
  let playing = !preference.matches;
  let mode: Playback = playing ? 'loop' : 'single';
  let visible = typeof IntersectionObserver !== 'function';
  let width = 0;
  let height = 0;
  let rim = 0;
  let outline = new Path2D();
  let center = { x: 0, y: 0 };
  let font = '';
  let rows: { x: number; y: number; previews: Preview[] }[] = [];
  let heldBy: HTMLElement | undefined;
  let inserted: string | undefined;
  let elapsed = playing ? 0 : duration;
  let previous: number | undefined;
  let frame = 0;

  function render() {
    if (!ctx || !width) return;
    ctx.clearRect(0, 0, width, height);
    const output = inserted ?? (mode === 'loop' && elapsed >= duration ? finishedText : undefined);
    demo.toggleAttribute('data-inserted', output !== undefined);
    if (result.textContent !== (output ?? '')) result.textContent = output ?? '';
    if (output !== undefined) return;

    const levels = voice.levels[Math.min(Math.floor(elapsed / meterStep), voice.levels.length - 1)];
    ctx.fillStyle = white;
    for (let lane = 0; lane < bars.length; lane++) {
      const h = barHeight(preference.matches ? 0 : levels[lane], lane);
      ctx.beginPath();
      ctx.roundRect(center.x + barX(lane) - 2, center.y - h / 2, 4, h, 2);
      ctx.fill();
    }

    ctx.font = font;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f8fcfa';
    const showPrevious = elapsed < firstText && mode !== 'hold';
    const resetOpacity = preference.matches ? 1 : 0.42 + 0.58 * smooth((firstText - elapsed) / glyphFade);
    for (const row of rows) {
      const current = showPrevious ? row.previews.at(-1) : row.previews.findLast((preview) => preview.time <= elapsed);
      if (!current) continue;
      let prefix = '';
      for (const glyph of current.glyphs) {
        if (glyph.text.trim()) {
          const clarity = showPrevious || preference.matches ? 1 : smooth((elapsed - glyph.start) / glyphFade);
          ctx.globalAlpha = showPrevious ? resetOpacity : 0.4 + clarity * 0.6;
          ctx.filter = clarity === 1 ? 'none' : `blur(${1.35 * (1 - clarity)}px)`;
          ctx.fillText(glyph.text, row.x + ctx.measureText(prefix).width, row.y);
        }
        prefix += glyph.text;
      }
    }
    ctx.globalAlpha = 1;
    ctx.filter = 'none';

    ctx.strokeStyle = rimColor;
    ctx.lineWidth = rimWidth;
    ctx.stroke(outline);
    if (preference.matches) return;
    const contacts = new Map<number, Droplet>();
    for (const droplet of voice.droplets) {
      const age = elapsed - droplet.launch;
      if (age < 0) break;
      if (age < riseTime) {
        drawDroplet(ctx, droplet, center, rim, age);
      } else if (age < lifetime) {
        const last = contacts.get(droplet.origin.x);
        const radiusAt = (flight: Droplet) => flight.radius * (1 - smooth((elapsed - flight.launch - riseTime) / absorptionTime));
        if (!last || radiusAt(droplet) > radiusAt(last)) contacts.set(droplet.origin.x, droplet);
      }
    }
    for (const droplet of contacts.values()) {
      drawAbsorption(ctx, center.x + droplet.origin.x, rim, droplet.radius, elapsed - droplet.launch - riseTime);
    }
  }

  function layout() {
    if (!ctx) return;
    const area = canvas.getBoundingClientRect();
    const text = panel.getBoundingClientRect();
    const meter = chip.getBoundingClientRect();
    width = area.width;
    height = area.height;
    if (!width || !height) return;
    rim = text.bottom - area.top;
    const halfRim = rimWidth / 2;
    outline = new Path2D();
    outline.roundRect(text.left - area.left + halfRim, text.top - area.top + halfRim,
      text.width - rimWidth, text.height - rimWidth, 14);
    center = { x: meter.left - area.left + meter.width / 2, y: meter.top - area.top + meter.height / 2 };
    const scale = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    font = '600 18px system-ui, sans-serif';
    ctx.font = font;
    const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
    const size = Math.min(18, Math.floor(18 * (text.width - 22) / widest));
    font = `600 ${size}px system-ui, sans-serif`;
    ctx.font = font;
    const lead = size * 1.5;
    const baseline = text.top - area.top + text.height / 2 - lead / 2 + size * 0.36;
    rows = lines.map((line, index) => ({
      x: text.left - area.left + (text.width - ctx.measureText(line).width) / 2,
      y: baseline + index * lead,
      previews: previews[index],
    }));
    render();
    demo.dataset.ready = '';
    control.disabled = false;
    hold.disabled = false;
    schedule();
  }

  function updateControl() {
    control.toggleAttribute('data-playing', playing);
    hold.setAttribute('aria-pressed', String(heldBy !== undefined));
    const finished = mode !== 'loop' && (elapsed >= duration || inserted !== undefined);
    label.textContent = (playing ? control.dataset.pause : finished ? control.dataset.play : control.dataset.resume) ?? '';
  }

  function tick(time: number) {
    frame = 0;
    const delta = previous === undefined ? 0 : Math.min(time - previous, 100) / 1000;
    previous = time;
    if (mode === 'loop') {
      elapsed = (elapsed + delta) % loopEnd;
    } else {
      elapsed = Math.min(duration, elapsed + delta);
      if (elapsed >= duration && mode === 'single') {
        inserted = finishedText;
        playing = false;
        updateControl();
      }
    }
    render();
    schedule();
  }

  function schedule() {
    if (playing && visible && width && !document.hidden) {
      if (!frame) frame = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(frame);
      frame = 0;
      previous = undefined;
    }
  }

  function toggle() {
    if (heldBy) finishHold();
    if (playing) {
      playing = false;
    } else {
      if (mode === 'hold' || inserted !== undefined || (mode !== 'loop' && elapsed >= duration)) elapsed = 0;
      inserted = undefined;
      announcement.textContent = '';
      mode = preference.matches ? 'single' : 'loop';
      playing = true;
    }
    updateControl();
    render();
    schedule();
  }

  function startHold(source: HTMLElement) {
    if (heldBy) return;
    heldBy = source;
    mode = 'hold';
    elapsed = 0;
    previous = undefined;
    inserted = undefined;
    announcement.textContent = '';
    playing = true;
    updateControl();
    render();
    schedule();
  }

  function finishHold() {
    if (!heldBy) return;
    heldBy = undefined;
    inserted = previews
      .map((row) => row.findLast((preview) => preview.time <= elapsed)?.text ?? '')
      .filter(Boolean)
      .join(' ');
    announcement.textContent = inserted;
    playing = false;
    updateControl();
    render();
    schedule();
  }

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(layout).observe(demo);
  } else {
    window.addEventListener('resize', layout);
  }
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    }).observe(demo);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) finishHold();
    schedule();
  });
  window.addEventListener('blur', finishHold);
  preference.addEventListener('change', ({ matches }) => {
    if (matches) {
      heldBy = undefined;
      mode = 'single';
      playing = false;
      elapsed = duration;
      inserted = undefined;
      announcement.textContent = '';
    }
    updateControl();
    render();
    schedule();
  });

  control.addEventListener('click', toggle);
  control.addEventListener('blur', () => { if (heldBy === control) finishHold(); });
  control.addEventListener('keydown', (event) => {
    if (event.key === 'Alt' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.isComposing) {
      startHold(control);
    }
  });
  control.addEventListener('keyup', (event) => {
    if (event.key === 'Alt' && heldBy === control) finishHold();
  });
  hold.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary || heldBy) return;
    hold.setPointerCapture(event.pointerId);
    startHold(hold);
  });
  hold.addEventListener('lostpointercapture', () => { if (heldBy === hold) finishHold(); });
  hold.addEventListener('contextmenu', (event) => event.preventDefault());
  hold.addEventListener('pointerup', (event) => {
    if (hold.hasPointerCapture(event.pointerId) && heldBy === hold) finishHold();
  });
  hold.addEventListener('blur', () => { if (heldBy === hold) finishHold(); });
  hold.addEventListener('keydown', (event) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) startHold(hold);
  });
  hold.addEventListener('keyup', (event) => {
    if ((event.key === ' ' || event.key === 'Enter') && heldBy === hold) {
      event.preventDefault();
      finishHold();
    }
  });
  hold.addEventListener('click', (event) => {
    if (event.detail !== 0) return;
    if (heldBy === hold) finishHold();
    else startHold(hold);
  });
  updateControl();
  layout();
}

document.querySelectorAll<HTMLElement>('[data-blaaa-demo]').forEach(mount);
