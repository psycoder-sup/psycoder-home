// Loads the flower video frames from the grayscale atlas made by scripts/encode-frames.sh.

export interface Frames {
  count: number;
  width: number;
  height: number;
  /** One grayscale plane (0-255) per frame, width * height each. */
  data: Uint8Array[];
}

interface AtlasInfo {
  frames: number;
  width: number;
  height: number;
  cols: number;
}

let cached: Promise<Frames> | null = null;

/** Load the atlas once per page, however many components ask for it. */
export function loadFrames(): Promise<Frames> {
  cached ??= fetchFrames(import.meta.env.BASE_URL);
  return cached;
}

async function fetchFrames(base: string): Promise<Frames> {
  const info: AtlasInfo = await fetch(`${base}flower-frames.json`).then((r) => r.json());
  const img = new Image();
  img.src = `${base}flower-frames.png`;
  await img.decode();

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

  const { width: w, height: h, cols } = info;
  const data: Uint8Array[] = [];
  for (let f = 0; f < info.frames; f++) {
    const ox = (f % cols) * w;
    const oy = Math.floor(f / cols) * h;
    const plane = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) plane[y * w + x] = px[((oy + y) * canvas.width + ox + x) * 4];
    data.push(plane);
  }
  return { count: info.frames, width: w, height: h, data };
}
