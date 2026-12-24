export type Vec3 = readonly [number, number, number];

export type WorldFrame = {
  camera: Vec3;
  target: Vec3;
  lens: number;
  glass: number;
  key: number;
  press: number;
  engines: number;
  focus: number;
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
uniform float uLens, uGlass, uKey, uPress, uEngines, uFocus;
uniform float uBars[7];
uniform vec4 uDrops[24];
uniform int uCount;

const vec3 ice = vec3(0.59, 0.77, 1.0);
const vec3 blush = vec3(1.0, 0.59, 0.51);
const vec3 glassSize = vec3(1.74, 0.64, 0.335);
const float laneWidth = 0.345;
const float epsilon = 0.0016;

float roundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}
float glassField(vec3 p) { return roundBox(p, glassSize, 0.31); }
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
vec3 glassNormal(vec3 p) {
  vec2 e = vec2(epsilon, 0.0);
  return normalize(vec3(glassField(p+e.xyy)-glassField(p-e.xyy),
                        glassField(p+e.yxy)-glassField(p-e.yxy),
                        glassField(p+e.yyx)-glassField(p-e.yyx)));
}
float traceGlass(vec3 eye, vec3 ray, vec2 range, float side) {
  float t = max(range.x, 0.0);
  for (int i = 0; i < 38; i++) {
    float d = side * glassField(eye + ray*t);
    if (d < epsilon) return t;
    t += d;
    if (t > range.y) break;
  }
  return -1.0;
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

vec3 indicator(vec3 eye, vec3 ray, vec3 bg, float clarity) {
  if (abs(ray.z) < 0.0001) return bg;
  float t = (0.034 - eye.z) / ray.z;
  if (t < 0.0) return bg;
  vec2 p = (eye + ray*t).xy;
  float lane = clamp(floor(p.x / laneWidth + 3.5), 0.0, 6.0);
  float energy = uBars[int(lane)];
  vec2 q = p - vec2((lane-3.0)*laneWidth, 0.0);
  float extent = 0.30 * energy;
  float distance = length(vec2(q.x, max(0.0, abs(q.y) - extent))) - 0.054;
  float width = max(0.0022, t * 0.53 / uSize.y) + (1.0-clarity)*0.012;
  float glyph = 1.0 - smoothstep(-width, width, distance);
  float halo = exp(-max(distance, 0.0) * mix(21.0, 12.0, 1.0-clarity));
  return mix(bg, vec3(1.025, 1.015, 0.995), glyph) + ice*halo*(0.083 + energy*0.054);
}

vec3 renderGlass(vec3 eye, vec3 ray, vec3 bg) {
  vec2 span = bounds(eye, ray, vec3(0), glassSize);
  if (span.y < max(0.0, span.x)) return bg;
  bool inside = glassField(eye) < -epsilon;
  float hit = traceGlass(eye, ray, span, inside ? -1.0 : 1.0);
  if (hit < 0.0) return bg;
  vec3 p = eye + ray*hit;
  vec3 n = glassNormal(p);
  if (inside) n = -n;
  float angle = max(0.0, dot(-ray, n));
  float fresnel = 0.038 + 0.91*pow(1.0-angle, 4.0);
  vec3 reflection = environment(reflect(ray, n));
  vec3 sent = refract(ray, n, inside ? 1.47 : 0.68027);
  if (dot(sent, sent) < 0.1) sent = reflect(ray,n);
  vec3 transmission = bg;
  float clarity = exp(-abs(hit-uFocus)*0.105);
  if (!inside) {
    vec3 start = p + sent*0.006;
    vec2 endSpan = bounds(start, sent, vec3(0), glassSize);
    float end = traceGlass(start, sent, endSpan, -1.0);
    vec3 backNormal = glassNormal(start + sent*max(end, 0.0));
    vec3 exitRay = refract(sent, -backNormal, 1.47);
    if (dot(exitRay, exitRay) < 0.1) exitRay = reflect(sent,backNormal);
    float depth = max(0.0, end);
    vec3 shade = environment(exitRay) * vec3(0.28, 0.33, 0.40);
    float bevel = smoothstep(0.04, 0.9, length(n.xy));
    transmission = mix(bg, vec3(0.029, 0.037, 0.052) + shade, 0.66);
    transmission *= exp(-depth * vec3(0.16, 0.08, 0.04));
    transmission = indicator(start, sent, transmission, clarity);
    float caustic = pow(max(0.0, dot(backNormal, normalize(vec3(-0.36, -0.65, -0.67)))),8.0);
    transmission += (0.042 + 0.091*caustic) * ice * bevel;
    reflection += blush * 0.29 * bevel * smoothstep(-0.12, 0.42, -p.y);
  } else {
    transmission = indicator(eye, ray, transmission, clarity);
  }
  float edge = mix(0.025,0.18,1.0-angle) * smoothstep(0.15,0.94,length(n.xy));
  vec3 glass = mix(transmission, reflection, fresnel*0.85) + ice*edge;
  glass += exp(-pow((p.y-0.49)*17.0,2.0))*smoothstep(-0.2,0.78,n.y)*ice*0.11;
  return mix(bg, glass, uGlass);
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

vec3 renderDrops(vec3 eye, vec3 ray, vec3 bg) {
  float seen = 0.0, light = 0.0;
  for (int i=0;i<24;i++) {
    if (i>=uCount) break;
    vec4 drop = uDrops[i];
    float radius = abs(drop.z);
    float wet = max(0.0, drop.w);
    vec3 center = vec3(drop.xy,0.095);
    vec3 shape = vec3(1.0+wet*1.4,1.0-wet*0.76,1.0);
    vec3 q = (eye-center)/shape;
    vec3 d = ray/shape;
    float depth = -dot(q,d)/dot(d,d);
    if (depth <= 0.0) continue;
    float distance = length(q+d*depth);
    float blur = 0.005 + abs(depth-uFocus)*0.0018;
    float rim = 1.0-smoothstep(radius-blur,radius+blur,distance);
    float halo = exp(-max(distance-radius,0.0)*39.0);
    float presence = (drop.z < 0.0 ? (1.0-wet) : 1.0) * uGlass;
    light += halo*presence*0.062;
    seen = max(seen,rim*presence*0.93);
  }
  return mix(bg,vec3(1.0),seen)+ice*light;
}

void main() {
  vec2 p = (2.0 * gl_FragCoord.xy - uSize) / uSize.y;
  vec3 front = normalize(uAim-uEye);
  vec3 right = normalize(cross(front,vec3(0,1,0)));
  vec3 up = cross(right,front);
  vec3 ray = normalize(front*uLens + (right*p.x + up*p.y));
  vec3 bg = background(p);
  vec3 rgb = bg;
  if (uGlass > 0.001) rgb = renderGlass(uEye,ray,rgb);
  if (uCount > 0) rgb = renderDrops(uEye,ray,rgb);
  if (uKey > 0.001 || uEngines > 0.001) rgb = renderAssembly(uEye,ray,rgb,max(uKey,uEngines));
  float apron = smoothstep(0.0,0.39,2.0*min(gl_FragCoord.y,uSize.y-gl_FragCoord.y)/uSize.y);
  float grain = fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-0.5;
  color = vec4(clamp(rgb+grain*0.009,0.0,1.0),apron);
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
  const uniforms = (['Size', 'Eye', 'Aim', 'Lens', 'Glass', 'Key', 'Press', 'Engines', 'Focus', 'Bars[0]', 'Drops[0]', 'Count'] as const)
    .map((name) => gl.getUniformLocation(program, `u${name}`));
  const [size, eye, aim, lens, glass, key, press, engines, focus, bars, drops, count] = uniforms;
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const backend = String(debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const software = /swiftshader|llvmpipe|software/i.test(backend);

  return {
    backend,
    draw(frame: WorldFrame) {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const narrow = width < 640;
      const ratio = Math.min(window.devicePixelRatio, narrow ? 1 : 1.25,
        (software ? 880 : narrow ? 620 : 1536)/Math.max(1,width));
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
      gl.uniform1f(glass,frame.glass);
      gl.uniform1f(key,frame.key);
      gl.uniform1f(press,frame.press);
      gl.uniform1f(engines,frame.engines);
      gl.uniform1f(focus,frame.focus);
      gl.uniform1fv(bars,frame.voice);
      gl.uniform4fv(drops,frame.drops);
      gl.uniform1i(count,frame.count);
      gl.drawArrays(gl.TRIANGLES,0,3);
    },
  };
}
