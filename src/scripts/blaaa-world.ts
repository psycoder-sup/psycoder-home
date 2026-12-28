import { indicator } from './blaaa-indicator';

export type Vec3 = readonly [number, number, number];

export type WorldFrame = {
  camera: Vec3;
  target: Vec3;
  lens: number;
  pill: number;
  recording: boolean;
  preview: boolean;
  previewSlope: number;
  key: number;
  press: number;
  engines: number;
  voice: Float32Array;
  drops: Float32Array;
  count: number;
};

const vertexSource = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(2.0 * p - 1.0, 0.0, 1.0);
}`;

const fragmentSource = `#version 300 es
precision highp float;
out vec4 color;
uniform vec2 uSize;
uniform vec3 uEye, uAim;
uniform float uLens, uPill, uRecording, uPreview, uPreviewSlope, uKey, uPress, uEngines;
uniform float uBars[7];
uniform vec4 uDrops[${indicator.maxDrops}];
uniform int uCount;

const vec3 ice = vec3(0.59, 0.77, 1.0);
const vec3 blush = vec3(1.0, 0.59, 0.51);
const float point = ${indicator.point};
const float pillFace = ${indicator.halfThickness}.0 * point;
const float endCenter = ${indicator.endCenter}.0;
const float endRadius = ${indicator.endRadius}.0;
const float dotRadius = ${indicator.dotRadius}.0;
const float laneStep = ${indicator.laneStep}.0;
const float outline = ${indicator.outline};
const float previewEdge = ${indicator.previewEdge}.0;
const float rim = ${indicator.rim};
const float epsilon = 0.0016;

float roundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}
float softBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float segment(vec2 p, vec2 a, vec2 b) {
  vec2 ap = p - a, ab = b - a;
  return length(ap - ab * clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0));
}

vec2 bounds(vec3 eye, vec3 ray, vec3 center, vec3 size) {
  vec3 inv = 1.0 / (ray + mix(vec3(-0.00001), vec3(0.00001), greaterThanEqual(ray,vec3(0))));
  vec3 a = (center - size - eye) * inv;
  vec3 b = (center + size - eye) * inv;
  vec3 lo = min(a, b), hi = max(a, b);
  return vec2(max(lo.x, max(lo.y,lo.z)), min(hi.x,min(hi.y,hi.z)));
}
vec3 environment(vec3 d) {
  float softbox = exp(-pow((d.y + 0.42) * 6.0, 2.0)) * smoothstep(-0.78, 0.37, d.x);
  float strip = exp(-pow((d.x + 0.55 - 0.28*d.y) * 17.0, 2.0)) * smoothstep(-0.35, 0.69, d.y);
  float warmStrip = exp(-pow((d.y - 0.47 + 0.24*d.x) * 16.0, 2.0)) * (1.0-smoothstep(-0.6,0.25,d.x));
  return vec3(0.018, 0.023, 0.036) + ice*(0.53*softbox + 0.75*strip) + blush*warmStrip*0.35;
}
vec3 background(vec2 p) {
  float pool = exp(-dot(p*vec2(1.05, 1.15),p*vec2(1.05,1.15))*2.1);
  float low = exp(-dot((p+vec2(0.02,0.42))*vec2(0.7,3.0),(p+vec2(0.02,0.42))*vec2(0.7,3.0)));
  return vec3(0.031, 0.035, 0.043) + pool * vec3(0.061, 0.071, 0.096) + low*vec3(0.009, 0.013, 0.020);
}

float capsule(vec2 p) {
  return length(vec2(max(0.0, abs(p.x) - endCenter), p.y)) - endRadius;
}

float coverage(float distance) {
  float width = max(0.08, fwidth(distance) * 0.5);
  return 1.0 - smoothstep(-width, width, distance);
}

vec3 renderPill(vec2 front, vec2 back, vec3 bg, out float body) {
  float face = capsule(front);
  // The ray travels from front to back through the extrusion. Its closest point to
  // the capsule spine is at a cap center, a slab face, or a crossing of y = 0.
  float silhouette = min(face, capsule(back));
  vec2 path = back - front;
  for (int end = -1; end <= 1; end += 2) {
    vec2 center = vec2(float(end) * endCenter, 0.0);
    float t = clamp(dot(center - front, path) / max(dot(path, path), 0.000001), 0.0, 1.0);
    silhouette = min(silhouette, length(front + t * path - center) - endRadius);
  }
  float crossing = clamp(-front.y / (path.y + 0.000001), 0.0, 1.0);
  silhouette = min(silhouette, capsule(front + crossing * path));
  body = coverage(silhouette);

  float frontMask = coverage(face);
  vec3 surface = vec3(33.0 / 255.0);
  if (uRecording > 0.5) {
    float ring = max(0.0, frontMask - coverage(face + outline));
    surface = mix(surface, vec3(1.0, 100.0 / 255.0, 110.0 / 255.0), ring);
  }
  float lane = clamp(floor(front.x / laneStep + 3.5), 0.0, 6.0);
  vec2 q = front - vec2((lane - 3.0) * laneStep, 0.0);
  float distance = length(vec2(q.x, max(0.0, abs(q.y) - uBars[int(lane)]))) - dotRadius;
  // Adjacent lanes can have different heights, so their cell boundary is outside the glyph.
  float dotWidth = max(0.08, max(length(dFdx(front)), length(dFdy(front))) * 0.5);
  float glyph = 1.0 - smoothstep(-dotWidth, dotWidth, distance);
  surface = mix(surface, vec3(1.0), glyph * 0.92);
  vec3 side = vec3(28.0 / 255.0);
  return mix(bg, mix(side, surface, frontMask), body * uPill);
}

vec3 assemblyOrigin() {
  return vec3(0, mix(-0.49, -0.12,uEngines), 0);
}
float assemblyField(vec3 p) {
  vec3 q = p - assemblyOrigin();
  if (uEngines > 0.001) {
    float board = roundBox(q, vec3(1.97,0.63,0.185),0.15);
    vec3 chip = q - vec3(sign(q.x)*0.91,0,0.18);
    float insert = roundBox(chip,vec3(0.68,0.40,0.115),0.10);
    return min(board,insert);
  }
  float top = roundBox(q-vec3(0,0,0.31-uPress*0.205),vec3(0.97,0.65,0.225),0.19);
  float tray = roundBox(q-vec3(0,0,-0.035),vec3(1.08,0.747,0.17),0.16);
  return min(top,tray);
}
vec3 assemblyNormal(vec3 p) {
  vec2 e = vec2(epsilon,0.0);
  return normalize(vec3(assemblyField(p+e.xyy)-assemblyField(p-e.xyy),
                        assemblyField(p+e.yxy)-assemblyField(p-e.yxy),
                        assemblyField(p+e.yyx)-assemblyField(p-e.yyx)));
}
vec3 renderAssembly(vec3 eye, vec3 ray, vec3 bg, float opacity) {
  vec2 span = bounds(eye,ray,assemblyOrigin(),vec3(2.0,0.77,0.56));
  if (span.y < max(span.x,0.0)) return bg;
  float t = max(span.x,0.0);
  for (int i=0;i<42;i++) {
    float d = assemblyField(eye+ray*t);
    if (d < epsilon) break;
    t += d;
    if (t > span.y) return bg;
  }
  vec3 p = eye+ray*t;
  if (assemblyField(p) > 0.012) return bg;
  vec3 q = p - assemblyOrigin();
  vec3 normal = assemblyNormal(p);
  vec3 lamp = normalize(vec3(-0.48,0.72,0.83));
  float face = max(0.0,dot(normal,lamp));
  float fresnel = pow(1.0-max(0.0,dot(normal,-ray)),3.0);
  vec3 metal = vec3(0.105,0.119,0.151) * (0.42+face*0.67);
  float trace = 0.0;
  if (uEngines > 0.001) {
    vec2 c = q.xy - vec2(sign(q.x)*0.91,0);
    float embossed = abs(softBox(c,vec2(0.62,0.35),0.078));
    trace += exp(-embossed*83.0)*step(0.1,q.z)*0.58;
    float wire = abs(fract(q.y*13.0+0.5)-0.5);
    trace += (1.0-smoothstep(0.012,0.18,wire))*(1.0-smoothstep(0.0,0.16,abs(q.x))) * 0.41;
    metal += ice*0.10*exp(-dot(c,c)*5.5)*step(0.2,q.z);
  } else {
    vec2 v = q.xy * 2.3;
    float mark = segment(v,vec2(-0.59,0.37),vec2(-0.3,0.37));
    mark = min(mark,segment(v,vec2(-0.3,0.37),vec2(0.18,-0.34)));
    mark = min(mark,segment(v,vec2(0.18,-0.34),vec2(0.58,-0.34)));
    mark = min(mark,segment(v,vec2(0.29,0.37),vec2(0.58,0.37)));
    trace = (1.0-smoothstep(0.031,0.070,mark))*smoothstep(0.90,0.99,normal.z)*0.88;
  }
  float seam = exp(-pow((q.z-0.12)*78.0,2.0))*0.16;
  vec3 result = metal + environment(reflect(ray,normal))*(0.23+0.62*fresnel) + ice*(seam + fresnel*0.059) + vec3(0.88,0.92,1.0)*trace;
  return mix(bg,result,opacity);
}

vec3 renderDrops(vec2 p, vec3 bg) {
  const float rise = ${indicator.rise};
  const float absorb = ${indicator.absorb};
  float aa = max(0.08, max(length(dFdx(p)), length(dFdy(p))) * 0.5);
  if (abs(p.x) > 30.0 + aa || p.y < dotRadius - aa || p.y > previewEdge + 15.0 + aa) return bg;
  float ink = 0.0;
  for (int i = 0; i < ${indicator.maxDrops}; i++) {
    if (i >= uCount) break;
    vec4 drop = uDrops[i]; // lane x, bar tip y, starting radius, age
    float x = p.x - drop.x;
    float edge = previewEdge + uPreviewSlope * drop.x;
    float progress = clamp((drop.w - rise) / absorb, 0.0, 1.0);
    float absorbed = smoothstep(0.0, 1.0, progress);
    if (drop.w < rise || uPreview < 0.5) {
      float y = mix(drop.y + drop.z, edge - rim * 0.5 - drop.z, min(1.0, drop.w / rise));
      y += absorbed * 10.0;
      float bead = length(vec2(x, p.y - y)) - drop.z;
      float trail = length(vec2(x, p.y - clamp(p.y, drop.y, y))) - drop.z * 0.31;
      float alpha = max(0.92 * (1.0 - smoothstep(-aa, aa, bead)), 0.20 * (1.0 - smoothstep(-aa, aa, trail)));
      if (uPreview > 0.5) alpha *= 1.0 - smoothstep(-aa, aa, p.y - edge + rim * 0.5);
      ink = max(ink, alpha * (1.0 - absorbed));
    } else {
      float wet = smoothstep(0.0, ${indicator.wetting}, drop.w - rise);
      float radius = drop.z * (1.0 - absorbed);
      float depth = edge - rim * 0.5 - p.y;
      float center = radius * (1.0 - 0.12 * absorbed);
      float belly = length(vec2(x, depth - center));
      float angle = 0.88 * wet + 0.11 * absorbed;
      float shoulder = min(3.75, radius * (sin(angle) + 1.42 * wet));
      float joint = center - radius * cos(angle);
      float neckWidth = mix(shoulder, radius * sin(angle), smoothstep(0.0, max(0.001, joint), depth));
      float neck = max(abs(x) - neckWidth, max(-depth - rim, depth - joint));
      float shape = max(-depth - rim, min(neck, belly - radius));
      float highlight = 1.0 - smoothstep(0.91 * radius, max(0.001, radius * (1.055 + 1.05 * wet)), belly);
      ink = max(ink, (0.28 + 0.61 * highlight) * (1.0 - smoothstep(-aa, aa, shape)));
    }
  }
  return mix(bg, vec3(1.0), ink);
}

void main() {
  vec2 p = (2.0 * gl_FragCoord.xy - uSize) / uSize.y;
  vec3 front = normalize(uAim-uEye);
  vec3 right = normalize(cross(front,vec3(0,1,0)));
  vec3 up = cross(right,front);
  vec3 ray = normalize(front*uLens + (right*p.x + up*p.y));
  vec3 bg = background(p);
  vec3 rgb = bg;
  float body = 0.0;
  if (uPill > 0.001) {
    float dz = min(-0.00001, ray.z);
    vec2 face = (uEye.xy + ray.xy * ((pillFace - uEye.z) / dz)) / point;
    vec2 back = (uEye.xy + ray.xy * ((-pillFace - uEye.z) / dz)) / point;
    vec3 pill = renderPill(face, back, rgb, body);
    if (ray.z < 0.0) {
      rgb = pill;
      if (uCount > 0) rgb = renderDrops(face, rgb);
    } else {
      body = 0.0;
    }
  }
  if (uKey > 0.001 || uEngines > 0.001) rgb = renderAssembly(uEye,ray,rgb,max(uKey,uEngines));
  float apron = smoothstep(0.0,0.39,2.0*min(gl_FragCoord.y,uSize.y-gl_FragCoord.y)/uSize.y);
  float grain = fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-0.5;
  color = vec4(clamp(rgb+grain*0.009*(1.0-body*uPill),0.0,1.0),apron);
}
`;

function shader(gl: WebGL2RenderingContext, type: number, source: string) {
  const object = gl.createShader(type);
  if (!object) return null;
  gl.shaderSource(object, source);
  gl.compileShader(object);
  if (gl.getShaderParameter(object, gl.COMPILE_STATUS)) return object;
  console.warn('Blaaa WebGL shader:', gl.getShaderInfoLog(object));
  gl.deleteShader(object);
  return null;
}

export function createWorld(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    depth: false,
    stencil: false,
    antialias: false,
    premultipliedAlpha: false,
  });
  if (!gl) return null;

  const vertex = shader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = shader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) {
    if (vertex) gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
    if (program) gl.deleteProgram(program);
    return null;
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('Blaaa WebGL program:', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }

  gl.useProgram(program);
  const uniforms = (['Size', 'Eye', 'Aim', 'Lens', 'Pill', 'Recording', 'Preview', 'PreviewSlope', 'Key', 'Press', 'Engines', 'Bars[0]', 'Drops[0]', 'Count'] as const)
    .map((name) => gl.getUniformLocation(program, `u${name}`));
  const [size, eye, aim, lens, pill, recording, preview, previewSlope, key, press, engines, bars, drops, count] = uniforms;
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const backend = String(debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const software = /swiftshader|llvmpipe|software/i.test(backend);

  return {
    backend,
    draw(frame: WorldFrame) {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const narrow = width < 640;
      const pixelBudget = software ? 540_000 : narrow ? 650_000 : 1_500_000;
      const ratio = Math.min(window.devicePixelRatio, narrow ? 1.5 : 1.25,
        (software ? 880 : 1536) / Math.max(1, width),
        Math.sqrt(pixelBudget / Math.max(1, width * height)));
      const w = Math.max(1, Math.round(width * ratio));
      const h = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0,0,w,h);
      }
      gl.uniform2f(size,w,h);
      gl.uniform3f(eye,...frame.camera);
      gl.uniform3f(aim,...frame.target);
      gl.uniform1f(lens,frame.lens*Math.min(1.0,(w/h)*1.06));
      gl.uniform1f(pill,frame.pill);
      gl.uniform1f(recording,Number(frame.recording));
      gl.uniform1f(preview,Number(frame.preview));
      gl.uniform1f(previewSlope,frame.previewSlope);
      gl.uniform1f(key,frame.key);
      gl.uniform1f(press,frame.press);
      gl.uniform1f(engines,frame.engines);
      gl.uniform1fv(bars,frame.voice);
      gl.uniform4fv(drops,frame.drops);
      gl.uniform1i(count,frame.count);
      gl.drawArrays(gl.TRIANGLES,0,3);
    },
  };
}
