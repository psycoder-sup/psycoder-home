import { createIndicatorMotion, indicator } from './blaaa-indicator';
import { createWorld, type Vec3, type WorldFrame } from './blaaa-world';

const story = document.querySelector<HTMLBodyElement>('[data-blaaa-story]')!;
const language = document.documentElement.lang;
const languageKey = 'blaaa-story-language';
if (story.hasAttribute('data-detect-language')) {
  let preferred = '';
  try {
    preferred = localStorage.getItem(languageKey) ?? '';
  } catch {}
  if (preferred === 'ko' || (preferred !== 'en' && /^ko(?:-|$)/i.test(navigator.language))) {
    const alternate = story.querySelector<HTMLAnchorElement>('a[hreflang="ko"]');
    if (alternate) location.replace(alternate.href + location.search + location.hash);
  }
}
story.querySelectorAll<HTMLAnchorElement>('a[hreflang]').forEach((link) => {
  link.addEventListener('click', () => {
    try {
      localStorage.setItem(languageKey, link.hreflang);
    } catch {}
  });
});

const chapters = [...story.querySelectorAll<HTMLElement>('[data-chapter]')];
const copies = chapters.map((chapter) => chapter.querySelector<HTMLElement>('.story-copy')!);
const examples = [...story.querySelectorAll<HTMLElement>('[data-example]')];
const controls = story.querySelector<HTMLElement>('[data-example-controls]')!;
const exampleStatus = story.querySelector<HTMLElement>('[data-example-status]')!;
const parsedExamples = examples.map((example) => {
  const [label, lines] = example.querySelectorAll('p');
  return { label: label.textContent ?? '', lines: [...lines.querySelectorAll('span')].map((line) => line.textContent?.trim() ?? '') };
});
const canvas = story.querySelector<HTMLCanvasElement>('[data-world]')!;
const stage = story.querySelector<HTMLElement>('.story-stage')!;
const transcript = story.querySelector<HTMLElement>('[data-transcript]')!;
const preview = story.querySelector<HTMLElement>('[data-preview]')!;
const editor = story.querySelector<HTMLElement>('[data-editor]')!;
const inserted = story.querySelector<HTMLElement>('[data-inserted]')!;
const editorLabel = story.querySelector<HTMLElement>('[data-example-label]')!;
const dictionary = story.querySelector<HTMLElement>('[data-dictionary]')!;
const engines = story.querySelector<HTMLElement>('[data-engines]')!;
const preference = matchMedia('(prefers-reduced-motion: reduce)');
const short = matchMedia('(max-height: 489px)');
const narrow = matchMedia('(max-width: 620px)');
const correction = JSON.parse(story.dataset.correction || '[]') as [string, string];
const envelope = JSON.parse(story.dataset.envelope || '[]') as number[][];
const segmenter = new Intl.Segmenter(language, { granularity: 'grapheme' });
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const fade = (x: number, a: number, b: number) => smooth((x - a) / (b - a));
const mixVec = (a: Vec3, b: Vec3, t: number): Vec3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

type Shot = readonly [at: number, eye: Vec3, aim: Vec3, lens: number];

// Coordinates and lens travel together, including when scroll direction changes.
const shots: readonly Shot[] = [
  [0, [0, .13, 11.6], [0, .04, 0], 1.76],
  [.4, [-.2, .22, 10.1], [0, .04, 0], 1.79],
  [1.05, [-1.10, .67, 4.29], [0, .22, 0], 1.93],
  [1.45, [-.62, .39, 2.7], [.19,.29,0], 1.57],
  [1.82, [.13,.22,.281], [.22,.83,-.29], 1.16],
  [2.10, [.09,.82,3.62], [0,.62,0], 1.76],
  [2.65, [-.12,.95,4.95], [0,.53,0], 1.79],
  [3.17, [-.66,1.41,5.25], [0,.28,0], 1.81],
  [3.59, [-.88,1.43,4.23], [0,.21,0], 1.69],
  [4.15, [0,.67,5.6], [0,.18,0], 1.75],
  [5.21, [.18,.56,5.7], [0,.16,0], 1.75],
  [6.22, [-.28,1.12,5.1], [0,.035,0], 1.83],
  [6.65, [.12,.79,5.5], [0,.1,0], 1.83],
  [7.1, [.18,.24,8.5], [0,.18,0], 1.76],
  [7.65, [0,.10,13.6], [0,.16,0], 1.69],
  [8, [0,.10,13.6], [0,.16,0], 1.69],
];

function shotAt(p: number) {
  const index = shots.findIndex(([at]) => p <= at);
  const to = shots[index === -1 ? shots.length - 1 : index];
  const from = shots[Math.max(0, index - 1)];
  const t = from === to ? 0 : smooth((p - from[0]) / (to[0] - from[0]));
  return {
    camera: mixVec(from[1], to[1], t),
    target: mixVec(from[2], to[2], t),
    lens: mix(from[3], to[3], t),
  };
}

const indicatorAt = createIndicatorMotion(envelope);

type Glyph = { char: string; node: Text | HTMLSpanElement; started: number };
let glyphs: Glyph[] = [];
let previousText = '';
const focusText = parsedExamples[0].lines.join(' ');
const focusWords = focusText.split(' ');
function updateTranscript(local: number, now: number) {
  const step = Math.floor(clamp((local - .04) / .55) * focusWords.length);
  const text = focusWords.slice(0, step).join(' ');
  const withCorrection = local > .27 && local < .52 ? text.replace(...correction) : text;
  if (withCorrection !== previousText) {
    const chars = [...segmenter.segment(withCorrection)].map(({ segment }) => segment);
    const old = glyphs;
    const width = chars.length + 1;
    const lengths = new Uint16Array((old.length + 1) * width);
    for (let i = old.length - 1; i >= 0; i--) {
      for (let j = chars.length - 1; j >= 0; j--) {
        const offset = i * width + j;
        lengths[offset] = old[i].char === chars[j]
          ? 1 + lengths[offset + width + 1]
          : Math.max(lengths[offset + width], lengths[offset + 1]);
      }
    }
    let i = 0;
    glyphs = chars.map((char, j) => {
      while (i < old.length && old[i].char !== char &&
        lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) {
        old[i++].node.remove();
      }
      if (old[i]?.char === char) return old[i++];
      const node = document.createElement('span');
      node.textContent = char;
      return { char, node, started: now };
    });
    old.slice(i).forEach(({ node }) => node.remove());
    glyphs.forEach(({ node }, index) => {
      const current = transcript.childNodes[index] ?? null;
      if (node !== current) transcript.insertBefore(node, current);
    });
    previousText = withCorrection;
  }
  for (const glyph of glyphs) {
    if (glyph.node instanceof Text) continue;
    const t = clamp((now - glyph.started) / 260);
    if (t >= 1) {
      const stable = document.createTextNode(glyph.char);
      glyph.node.replaceWith(stable);
      glyph.node = stable;
      continue;
    }
    glyph.node.style.setProperty('--glyph-blur', `${mix(1.35, 0, smooth(t))}px`);
    glyph.node.style.setProperty('--glyph-opacity', String(mix(.40, 1, smooth(t))));
  }
}

let activeExample = -1;
function showExample(index: number, speak = false) {
  if (activeExample !== index) {
    activeExample = index;
    examples.forEach((example, i) => { example.hidden = i !== index; });
    const { lines } = parsedExamples[index];
    inserted.textContent = lines.join(narrow.matches ? '\n' : ' ');
  }
  if (speak) exampleStatus.textContent = `${parsedExamples[index].label}. ${parsedExamples[index].lines.join(' ')}`;
}

let world: ReturnType<typeof createWorld> = null;
let animation = 0;
let lastFrame = 0;
let voiceClock = 0;
let artVisible = true;
const exampleAt = [.04, .28, .52, .76];

function chapterProgress(chapter: HTMLElement) {
  const { top, height } = chapter.getBoundingClientRect();
  return clamp(-top / Math.max(1, height - innerHeight * .27));
}
function progress() {
  let index = chapters.length - 1;
  while (index > 0 && chapters[index].getBoundingClientRect().top > 0) index--;
  return index + chapterProgress(chapters[index]);
}

function projectPreview({ camera: [cx, cy, cz], target: [tx, ty, tz], lens }: ReturnType<typeof shotAt>) {
  const distance = Math.hypot(tx - cx, ty - cy, tz - cz);
  const fx = (tx - cx) / distance, fy = (ty - cy) / distance, fz = (tz - cz) / distance;
  const horizontal = Math.hypot(fx, fz);
  const upX = -fx * fy / horizontal, upZ = -fz * fy / horizontal;
  const width = canvas.clientWidth, height = Math.max(1, canvas.clientHeight);
  const dx = -cx, dy = indicator.previewEdge * indicator.point - cy;
  const dz = indicator.halfThickness * indicator.point - cz;
  const depth = dx * fx + dy * fy + dz * fz;
  const vertical = (dx * upX + dy * horizontal + dz * upZ) / depth;
  const focalLength = lens * Math.min(1, width / height * 1.06) * height / 2;
  const x = width / 2 + (dx * -fz + dz * fx) / horizontal / depth * focalLength;
  return {
    x,
    y: height / 2 - vertical * focalLength,
    scale: focalLength / depth * indicator.point,
    // Keep each contact on the DOM card's horizontal rim while the camera tilts.
    slope: (vertical * fx - upX) / (horizontal - vertical * fy),
    space: 2 * Math.min(x, width - x) - 24,
  };
}

function property(element: HTMLElement, name: string, number: number, unit = '') {
  element.style.setProperty(name, `${number.toFixed(4)}${unit}`);
}
function schedule() {
  if (!animation && world && story.dataset.renderer === 'webgl' && artVisible) animation = requestAnimationFrame(render);
}

function render(now: number) {
  animation = 0;
  if (!world) return;
  const p = progress();
  const dt = Math.min(.12, (now - (lastFrame || now)) / 1000);
  lastFrame = now;
  const releaseAt = 3.49;
  const recording = p >= 1.02 && p < releaseAt;
  if (recording) voiceClock += dt;
  else voiceClock = 0;

  const shot = shotAt(p);
  const showTranscript = recording && p >= 2;
  if (showTranscript || previousText) updateTranscript(showTranscript ? p - 2 : 0, now);
  const previewVisible = showTranscript && previousText !== '';
  property(preview, '--presence', Number(previewVisible));
  const projection = previewVisible ? projectPreview(shot) : null;
  if (projection) {
    // Keep the card and its text within the viewport during the close camera shots.
    const scale = Math.min(projection.scale, 1.65, projection.space / 280);
    property(preview, '--preview-x', projection.x, 'px');
    property(preview, '--preview-y', projection.y, 'px');
    property(preview, '--preview-scale', scale);
    property(preview, '--preview-available', projection.space / scale, 'px');
  }
  const frame: WorldFrame = {
    ...shot,
    ...indicatorAt(voiceClock, recording, p >= 1.05, previewVisible),
    pill: p < releaseAt ? 1 : fade(p,6.73,7.22),
    recording,
    preview: previewVisible,
    previewSlope: projection?.slope ?? 0,
    key: fade(p,3.01,3.26) * (1-fade(p,3.64,4.01)),
    press: fade(p,3.23,3.38) * (1-fade(p,releaseAt,3.57)),
    engines: fade(p,5.89,6.14) * (1-fade(p,6.67,7.02)),
  };
  world.draw(frame);

  for (let i = 0; i < chapters.length - 1; i++) {
    const chapter = chapters[i];
    const local = chapterProgress(chapter);
    // Let these headings reach the sticky position before crossing into view.
    const entry = chapter.id === 'release' || chapter.id === 'examples' ? fade(local, 0, .08) : 1;
    property(copies[i], '--copy-opacity', entry * (1 - fade(local,.65,1)));
  }

  property(editor,'--presence',(p >= releaseAt ? 1 : 0)*(1-fade(p,4.82,4.97)));
  inserted.hidden = p < 3.57;
  property(editor,'--visual-y',mix(55,50,fade(p,3.55,4.15)),'%');
  const example = exampleAt.reduce((current, start, index) => p >= 4+start ? index : current,0);
  showExample(example);
  editorLabel.textContent = p >= 3.91 ? parsedExamples[example].label : '';
  const settling = fade(p,4.89,5.27);
  property(dictionary,'--presence',settling*(1-fade(p,5.72,5.98)));
  property(dictionary,'--dictionary-offset',(1-settling)*104,'px');
  property(engines,'--presence',frame.engines * fade(p,6.01,6.27));
  if (recording) schedule();
}

function selectExample(direction: number) {
  const next = (activeExample + direction + examples.length) % examples.length;
  showExample(next, true);
  if (story.dataset.renderer !== 'webgl') return;
  const chapter = chapters[4];
  const { top, height } = chapter.getBoundingClientRect();
  window.scrollTo(0, top + scrollY + (height - innerHeight * .27) * (exampleAt[next] + .035));
  schedule();
}

function configure() {
  const fallback = preference.matches ? 'reduced-motion' : short.matches ? 'short-viewport' : '';
  if (!fallback && !world) world = createWorld(canvas);
  story.dataset.renderer = fallback || (world ? 'webgl' : 'static');
  story.dataset.webglBackend = story.dataset.renderer === 'webgl' ? world?.backend ?? '' : '';
  if (story.dataset.renderer !== 'webgl') {
    cancelAnimationFrame(animation);
    animation = 0;
  }
  schedule();
}

controls.hidden = false;
showExample(0);
controls.querySelector('[data-previous]')?.addEventListener('click', () => selectExample(-1));
controls.querySelector('[data-next]')?.addEventListener('click', () => selectExample(1));
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  world = null;
  story.dataset.renderer = 'static';
  story.dataset.webglBackend = '';
  cancelAnimationFrame(animation);
  animation = 0;
});
canvas.addEventListener('webglcontextrestored', configure);
preference.addEventListener('change', configure);
short.addEventListener('change', configure);
narrow.addEventListener('change', () => {
  const example = activeExample;
  activeExample = -1;
  showExample(example);
  schedule();
});
window.addEventListener('scroll', schedule, { passive: true });
window.addEventListener('resize', schedule, { passive: true });
document.addEventListener('visibilitychange', () => { lastFrame = 0; schedule(); });
new IntersectionObserver(([entry]) => {
  artVisible = entry.isIntersecting;
  if (artVisible) schedule();
}).observe(stage);
configure();
