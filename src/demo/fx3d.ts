/**
 * AirTaal 3D effects layer.
 *
 * A Three.js (WebGL2) scene rendered into its own transparent canvas the shape of the stage. The stage composites it
 * with `g.drawImage(fx.canvas, 0, 0)` after the instruments and before the hand trails and bol pops, so
 * every effect is also in the recorded reel.
 *
 * What is in the layer, back to front:
 *   1. Moon shafts from the tala ring, and the Khali dim.
 *   2. A gold rangoli fan that opens around the niche on Sam (half strength on Tali).
 *   3. Fireflies spread through 3500 units of depth, with depth-of-field bokeh and parallax.
 *   4. Diyas floating on the pond, flaring with the beat and the playing energy.
 *   5. Membrane shockwaves, zone glow, cymbal glints and the miss smoke puff.
 *   6. Lotus petals and marigolds: instanced meshes with vertex-shader ballistics and soft lighting.
 *   7. Sparks and melody motes.
 *   8. A half-resolution glow pass (quality "high" only).
 *
 * Everything is pooled. Spawning writes into preallocated typed arrays; a frame allocates nothing.
 *
 * Coordinates: callers use stage pixels (x right, y down, origin top left). The plane z = 0 maps one to
 * one onto the stage, so a hit at (x, y) is drawn exactly at (x, y). Depth only moves things off that plane.
 *
 * Alpha: the canvas holds premultiplied colour whose alpha is at least its brightest channel, so light
 * composites as a screen-like blend under any Canvas 2D implementation.
 */
import * as THREE from "three";

export type HitKind = "dayan" | "baya" | "dhol" | "manjira" | "melody";
export type Judgement = "perfect" | "good" | "miss";

export interface Fx3D {
  readonly canvas: HTMLCanvasElement;
  /** Fits the layer to a new stage shape. Effects in flight keep running. */
  resize(stage: FxStage): void;
  /** Drum or instrument hit at stage px (x, y); color "#RRGGBB"; strength 0..1; kind distinguishes visuals. */
  hit(x: number, y: number, color: string, strength: number, kind: HitKind): void;
  /** Called on every beat (beat 0..15) and on Sam (beat 0). */
  beat(beat: number, isSam: boolean): void;
  /** Play-along judgement at stage px. */
  judge(x: number, y: number, result: Judgement): void;
  /** 0..1 musical energy (playing density) for ambient intensity. */
  setEnergy(e: number): void;
  /**
   * Where the player is, every frame: the stage-px bounding box of the cut-out and the current fingertip
   * positions (up to two). Pass a zero-size box when nobody is in frame. This anchors the aura, the waist
   * rings, the hand rays, the melody ribbons and the manjira crown to the player's body.
   */
  setPerson(box: PersonBox, hands: readonly { x: number; y: number }[]): void;
  /** Live 0..1 audio levels per bus, every frame. The player's effects follow the sound itself. */
  setLevels(levels: Levels): void;
  /** Advance and render one frame. now = performance.now() ms. */
  render(now: number): void;
  dispose(): void;
}

export interface PersonBox { x: number; y: number; w: number; h: number }
export interface Levels { dayan: number; baya: number; drone: number; melody: number; manjira: number }

export interface Fx3DOptions {
  /** "low" halves particle counts and turns the glow pass off. Default "high". */
  quality?: "high" | "low";
  /** Turns off camera movement, petal showers and big bursts. Default: the user's prefers-reduced-motion setting. */
  reducedMotion?: boolean;
  /** Default: the 1080x1920 reel stage. */
  stage?: FxStage;
}

/** The stage the layer draws over, in stage units. */
export interface FxStage {
  w: number;
  h: number;
  /** Canvas size in pixels. */
  pxW: number;
  pxH: number;
  /** The arched niche the player stands in. The rangoli and shafts stay out of it. */
  niche: { x: number; y: number; w: number; h: number };
  /** Centre and outer radius of the tala ring. Shafts start here and the rangoli stays out of it. */
  talaRing: { x: number; y: number; r: number };
  /** Diyas floating on open water: x, y, size. */
  diyas: readonly (readonly [number, number, number])[];
}

const FOV = 30;
/**
 * Stage size in stage units, and the camera distance at which one unit on z = 0 is one stage unit.
 * Module state, set by createFx3D and resize: the page runs one effects layer at a time.
 */
let W = 1080, H = 1920;
let CAM_D = 0;
/** The same values for the shaders: stage height, and camera distance times canvas pixels per unit (for point sizes). */
const stageH = { value: H }, pointScale = { value: 1 };
const setStageSize = (w: number, h: number, scale: number) => {
  W = w; H = h;
  CAM_D = H / 2 / Math.tan((FOV * Math.PI) / 360);
  stageH.value = H; pointScale.value = CAM_D * scale;
};
const DEFAULT_BEAT_S = 60 / 90;

const GOLD = 0xf2b544, SAFFRON = 0xff8c2a, LOTUS = 0xff6fa0, CREAM = 0xfff3d6;

/** Shared GLSL: premultiplied output whose alpha covers its light, and the easings from the motion spec. */
const GLSL_COMMON = /* glsl */ `
  vec4 emit(vec3 rgb, float cover) {
    rgb = clamp(rgb, 0.0, 1.0);
    return vec4(rgb, clamp(max(cover, max(rgb.r, max(rgb.g, rgb.b))), 0.0, 1.0));
  }
  float outCubic(float t) { t = clamp(t, 0.0, 1.0); float u = 1.0 - t; return 1.0 - u * u * u; }
  float outBack(float t) { t = clamp(t, 0.0, 1.0) - 1.0; return 1.0 + 2.2 * t * t * t + 1.2 * t * t; }
  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
`;

const rgb = { r: 0, g: 0, b: 0 };
function setHex(n: number): void { rgb.r = ((n >> 16) & 255) / 255; rgb.g = ((n >> 8) & 255) / 255; rgb.b = (n & 255) / 255; }
function parseColor(hex: string): void {
  const n = parseInt(hex.charAt(0) === "#" ? hex.slice(1) : hex, 16);
  setHex(Number.isFinite(n) ? n : GOLD);
}
function mixHex(n: number, k: number): void {
  rgb.r += (((n >> 16) & 255) / 255 - rgb.r) * k; rgb.g += (((n >> 8) & 255) / 255 - rgb.g) * k; rgb.b += ((n & 255) / 255 - rgb.b) * k;
}
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const rand = (a: number, b: number) => a + Math.random() * (b - a);

// ---------------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------------

interface RawGeo { pos: number[]; uv: number[]; idx: number[] }

/** A cupped petal on a small grid. Base at the origin, tip at +y, length 1. uv.y runs base to tip. */
function petalGrid(cols: number, rows: number, width: (v: number) => number, cup: number, bend: number): RawGeo {
  const out: RawGeo = { pos: [], uv: [], idx: [] };
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    const w = width(v);
    for (let i = 0; i <= cols; i++) {
      const u = (i / cols) * 2 - 1;
      out.pos.push(u * w, v, cup * u * u * w * 2 + bend * Math.sin(Math.PI * v));
      out.uv.push(u * 0.5 + 0.5, v);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
    out.idx.push(a, b, c, b, d, c);
  }
  return out;
}

function toGeometry(parts: { geo: RawGeo; m: THREE.Matrix4 }[]): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const v = new THREE.Vector3();
  for (const { geo, m } of parts) {
    const base = pos.length / 3;
    for (let i = 0; i < geo.pos.length; i += 3) {
      v.set(geo.pos[i]!, geo.pos[i + 1]!, geo.pos[i + 2]!).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
    }
    uv.push(...geo.uv);
    for (const i of geo.idx) idx.push(base + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** One lotus petal, centred on its own middle so it tumbles about its centre of mass. */
function lotusPetalGeometry(): THREE.BufferGeometry {
  const geo = petalGrid(4, 6, (v) => 0.46 * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.72)), 0.85) + 0.015, 0.55, 0.16);
  return toGeometry([{ geo, m: new THREE.Matrix4().makeTranslation(0, -0.5, 0) }]);
}

/** A marigold head: two rings of short ruffled petals around a domed centre. Radius about 0.5. */
function marigoldGeometry(): THREE.BufferGeometry {
  const parts: { geo: RawGeo; m: THREE.Matrix4 }[] = [];
  const ring = (count: number, length: number, tilt: number, twist: number, lift: number) => {
    const geo = petalGrid(2, 3, (v) => 0.2 * (0.35 + 0.65 * Math.pow(v, 0.6)) * (1 - 0.35 * Math.pow(v, 6)), 0.5, 0.1);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Matrix4()
        .makeRotationZ((i / count) * Math.PI * 2 + twist)
        .multiply(new THREE.Matrix4().makeTranslation(0, 0.02, lift))
        .multiply(new THREE.Matrix4().makeRotationX(tilt))
        .multiply(new THREE.Matrix4().makeScale(length, length, length));
      parts.push({ geo, m });
    }
  };
  ring(11, 0.5, 0.35, 0, 0);
  ring(8, 0.36, 0.85, 0.3, 0.04);
  ring(5, 0.22, 1.25, 0.1, 0.08);
  return toGeometry(parts);
}

// ---------------------------------------------------------------------------------------------------
// Pools
// ---------------------------------------------------------------------------------------------------

interface Pool {
  readonly object: THREE.Object3D;
  readonly material: THREE.ShaderMaterial;
  dispose(): void;
}

/** A ring buffer of instanced attributes. `write` returns the float offset for each attribute's slot. */
class Ring {
  private cursor = 0;
  private dirty = false;
  constructor(readonly count: number, private readonly attrs: THREE.BufferAttribute[]) {}
  next(): number { const i = this.cursor; this.cursor = (this.cursor + 1) % this.count; this.dirty = true; return i; }
  flush(): void {
    if (!this.dirty) return;
    for (const a of this.attrs) a.needsUpdate = true;
    this.dirty = false;
  }
}

const BALLISTIC_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uGravity;
  uniform float uDrag;
  attribute vec3 iOrigin;
  attribute vec3 iVel;
  attribute vec4 iA;     // birth, life, scale, seed
  attribute vec4 iSpin;  // axis xyz, radians per second
  attribute vec3 iColor;
  varying vec3 vCol;
  varying float vAlpha;
  varying vec2 vUv;
  ${GLSL_COMMON}
  mat3 rotAxis(vec3 a, float ang) {
    float s = sin(ang), c = cos(ang), o = 1.0 - c;
    return mat3(
      o * a.x * a.x + c,       o * a.x * a.y + a.z * s, o * a.z * a.x - a.y * s,
      o * a.x * a.y - a.z * s, o * a.y * a.y + c,       o * a.y * a.z + a.x * s,
      o * a.z * a.x + a.y * s, o * a.y * a.z - a.x * s, o * a.z * a.z + c);
  }
  void main() {
    float t = uTime - iA.x;
    float k = t / iA.y;
    if (t < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vAlpha = 0.0; vCol = vec3(0.0); vUv = uv; return; }
    // Launch, air drag and gravity in closed form: nothing is integrated on the CPU.
    vec3 g = vec3(0.0, -uGravity, 0.0);
    float e = (1.0 - exp(-uDrag * t)) / uDrag;
    vec3 p = iOrigin + (iVel - g / uDrag) * e + g * t / uDrag;
    // Once it is falling, a petal slips side to side.
    float fl = smoothstep(0.12, 0.55, k);
    p.x += sin(t * 3.1 + iA.w * 40.0) * 46.0 * fl;
    p.z += cos(t * 2.3 + iA.w * 17.0) * 60.0 * fl;
    mat3 R = rotAxis(normalize(iSpin.xyz), iSpin.w * t + iA.w * 6.2831);
    float s = iA.z * outBack(t / 0.16);
    vec3 n = normalize(R * normal);
    // Soft two-sided lighting: moonlight from the upper left, warm lamp light from below, gold rim.
    float moon = abs(dot(n, normalize(vec3(-0.4, 0.75, 0.55))));
    float lamp = max(0.0, dot(n, normalize(vec3(0.2, -0.8, 0.5))));
    float rim = pow(1.0 - abs(n.z), 2.0);
    vec3 base = mix(iColor * 0.5, iColor, smoothstep(0.0, 0.5, uv.y));
    vec3 tip = mix(iColor, vec3(1.0, 0.95, 0.84), 0.5);
    vec3 c = mix(base, tip, smoothstep(0.35, 1.0, uv.y));
    c = c * (0.5 + 0.6 * moon) + vec3(1.0, 0.62, 0.25) * lamp * 0.2 + vec3(1.0, 0.85, 0.55) * rim * 0.28;
    vCol = c;
    vAlpha = smoothstep(1.0, 0.72, k);
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * vec4(p + R * (position * s), 1.0);
  }
`;
const BALLISTIC_FRAG = /* glsl */ `
  varying vec3 vCol;
  varying float vAlpha;
  varying vec2 vUv;
  void main() {
    if (vAlpha <= 0.003) discard;
    // A darker midrib gives each petal a painted, hand-outlined read.
    float vein = 1.0 - 0.16 * smoothstep(0.06, 0.0, abs(vUv.x - 0.5)) * smoothstep(1.0, 0.2, vUv.y);
    gl_FragColor = vec4(vCol * vein * vAlpha, vAlpha);
  }
`;

interface Ballistic extends Pool {
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, birth: number, life: number, scale: number, spin: number): void;
  flush(): void;
}

/** Instanced meshes thrown from a point: position, tumble and fade are all computed in the vertex shader. */
function createBallistic(source: THREE.BufferGeometry, count: number, gravity: number, drag: number, time: { value: number }): Ballistic {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = source.index;
  geo.setAttribute("position", source.getAttribute("position"));
  geo.setAttribute("normal", source.getAttribute("normal"));
  geo.setAttribute("uv", source.getAttribute("uv"));
  geo.instanceCount = count;
  const origin = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const vel = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4).fill(-1e6), 4);
  const spin = new THREE.InstancedBufferAttribute(new Float32Array(count * 4).fill(1), 4);
  const color = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  for (const at of [origin, vel, a, spin, color]) at.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("iOrigin", origin); geo.setAttribute("iVel", vel); geo.setAttribute("iA", a);
  geo.setAttribute("iSpin", spin); geo.setAttribute("iColor", color);
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uGravity: { value: gravity }, uDrag: { value: drag } },
    vertexShader: BALLISTIC_VERT, fragmentShader: BALLISTIC_FRAG,
    side: THREE.DoubleSide, transparent: true, premultipliedAlpha: true, depthTest: true, depthWrite: true,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  const ring = new Ring(count, [origin, vel, a, spin, color]);
  const O = origin.array as Float32Array, V = vel.array as Float32Array, A = a.array as Float32Array;
  const S = spin.array as Float32Array, C = color.array as Float32Array;
  return {
    object: mesh, material,
    spawn(x, y, z, vx, vy, vz, birth, life, scale, spinRate) {
      const i = ring.next(), i3 = i * 3, i4 = i * 4;
      O[i3] = x; O[i3 + 1] = y; O[i3 + 2] = z;
      V[i3] = vx; V[i3 + 1] = vy; V[i3 + 2] = vz;
      A[i4] = birth; A[i4 + 1] = life; A[i4 + 2] = scale; A[i4 + 3] = Math.random();
      S[i4] = Math.random() - 0.5; S[i4 + 1] = Math.random() - 0.5; S[i4 + 2] = Math.random() * 0.6 - 0.3 + 0.01; S[i4 + 3] = spinRate;
      C[i3] = rgb.r; C[i3 + 1] = rgb.g; C[i3 + 2] = rgb.b;
    },
    flush: () => ring.flush(),
    dispose() { geo.dispose(); material.dispose(); },
  };
}

const SPARK_VERT = /* glsl */ `
  uniform float uPointScale;
  uniform float uTime;
  attribute vec3 aOrigin;
  attribute vec3 aVel;
  attribute vec4 aA;  // birth, life, size px, seed
  attribute vec4 aP;  // gravity, drag, twinkle 0..1, curl
  attribute vec3 aColor;
  varying vec3 vCol;
  varying float vI;
  varying float vStar;
  void main() {
    float t = uTime - aA.x;
    float k = t / aA.y;
    if (t < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vI = 0.0; vCol = vec3(0.0); vStar = 0.0; return; }
    vec3 g = vec3(0.0, -aP.x, 0.0);
    float e = (1.0 - exp(-aP.y * t)) / aP.y;
    vec3 p = aOrigin + (aVel - g / aP.y) * e + g * t / aP.y;
    // Melody motes curl as they rise.
    p.x += sin(t * 4.0 + aA.w * 30.0) * aP.w * t;
    p.z += cos(t * 3.3 + aA.w * 11.0) * aP.w * t;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float tw = mix(1.0, 0.45 + 0.55 * sin(t * 34.0 + aA.w * 90.0), aP.z);
    vI = pow(1.0 - k, 1.4) * tw * smoothstep(0.0, 0.04, t);
    vStar = aP.z;
    vCol = aColor;
    gl_PointSize = aA.z * (uPointScale / -mv.z) * (0.55 + 0.45 * (1.0 - k));
  }
`;
const SPARK_FRAG = /* glsl */ `
  varying vec3 vCol;
  varying float vI;
  varying float vStar;
  ${GLSL_COMMON}
  void main() {
    if (vI <= 0.003) discard;
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float d = length(q);
    float core = smoothstep(0.34, 0.0, d);
    float halo = pow(max(0.0, 1.0 - d), 2.6) * 0.5;
    // Four-point glint for the sparkles.
    float star = pow(max(0.0, 1.0 - d), 1.5) / (1.0 + 90.0 * abs(q.x * q.y)) * vStar;
    vec3 c = vCol * (halo + star * 1.3) + mix(vCol, vec3(1.0), 0.75) * core;
    gl_FragColor = emit(c * vI, 0.0);
  }
`;

interface Sparks extends Pool {
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, birth: number, life: number, size: number, gravity: number, drag: number, twinkle: number, curl: number): void;
  flush(): void;
}

function createSparks(count: number, time: { value: number }): Sparks {
  const geo = new THREE.BufferGeometry();
  const origin = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const vel = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const a = new THREE.BufferAttribute(new Float32Array(count * 4).fill(-1e6), 4);
  const p = new THREE.BufferAttribute(new Float32Array(count * 4).fill(1), 4);
  const color = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  for (const at of [origin, vel, a, p, color]) at.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute("aOrigin", origin); geo.setAttribute("aVel", vel); geo.setAttribute("aA", a);
  geo.setAttribute("aP", p); geo.setAttribute("aColor", color);
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uPointScale: pointScale }, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG,
    transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  const ring = new Ring(count, [origin, vel, a, p, color]);
  const O = origin.array as Float32Array, V = vel.array as Float32Array, A = a.array as Float32Array;
  const P = p.array as Float32Array, C = color.array as Float32Array;
  return {
    object: points, material,
    spawn(x, y, z, vx, vy, vz, birth, life, size, gravity, drag, twinkle, curl) {
      const i = ring.next(), i3 = i * 3, i4 = i * 4;
      O[i3] = x; O[i3 + 1] = y; O[i3 + 2] = z;
      V[i3] = vx; V[i3 + 1] = vy; V[i3 + 2] = vz;
      A[i4] = birth; A[i4 + 1] = life; A[i4 + 2] = size; A[i4 + 3] = Math.random();
      P[i4] = gravity; P[i4 + 1] = drag; P[i4 + 2] = twinkle; P[i4 + 3] = curl;
      C[i3] = rgb.r; C[i3 + 1] = rgb.g; C[i3 + 2] = rgb.b;
    },
    flush: () => ring.flush(),
    dispose() { geo.dispose(); material.dispose(); },
  };
}

const DECAL_RING = 0, DECAL_GLOW = 1, DECAL_GLINT = 2, DECAL_SMOKE = 3;

const DECAL_VERT = /* glsl */ `
  uniform float uTime;
  attribute vec3 iPos;
  attribute vec4 iA;  // birth, life, start radius, end radius
  attribute vec4 iB;  // y squash, kind, rotation, weight
  attribute vec3 iColor;
  varying vec2 vQ;
  varying float vK;
  varying float vKind;
  varying float vWeight;
  varying float vSeed;
  varying vec3 vCol;
  ${GLSL_COMMON}
  void main() {
    float t = uTime - iA.x;
    float k = t / iA.y;
    if (t < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vK = 1.0; vQ = vec2(0.0); vKind = 0.0; vWeight = 0.0; vSeed = 0.0; vCol = vec3(0.0); return; }
    float r = mix(iA.z, iA.w, outCubic(k));
    float c = cos(iB.z), s = sin(iB.z);
    vec2 q = position.xy;
    vec2 off = vec2(q.x * c - q.y * s, (q.x * s + q.y * c) * iB.x) * r;
    vQ = q; vK = k; vKind = iB.y; vWeight = iB.w; vCol = iColor; vSeed = iA.x;
    gl_Position = projectionMatrix * viewMatrix * vec4(iPos + vec3(off, 0.0), 1.0);
  }
`;
const DECAL_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vQ;
  varying float vK;
  varying float vKind;
  varying float vWeight;
  varying float vSeed;
  varying vec3 vCol;
  ${GLSL_COMMON}
  void main() {
    if (vK >= 1.0) discard;
    float d = length(vQ);
    float fade = 1.0 - vK;
    if (vKind < 0.5) {
      // Shockwave over a drum skin: a bright crest with a dark trough just behind it, which reads as the
      // membrane bending the light, plus a faint second wave inside.
      float w = mix(0.16, 0.035, vK) * vWeight;
      float crest = smoothstep(w, 0.0, abs(d - 0.86));
      float trough = smoothstep(w * 1.8, 0.0, abs(d - 0.86 + w * 1.7));
      float inner = smoothstep(w * 0.7, 0.0, abs(d - 0.58)) * 0.35;
      float lit = (crest + inner) * pow(fade, 1.3) * 0.8;
      vec3 c = vCol * lit + vec3(1.0, 0.97, 0.9) * pow(crest, 4.0) * fade * 0.4;
      gl_FragColor = emit(c, trough * 0.3 * fade * fade);
    } else if (vKind < 1.5) {
      // Zone glow: peak at the strike, exponential decay.
      float g = exp(-d * d * 4.5) * exp(-vK * 5.0) * vWeight * 0.55;
      gl_FragColor = emit(vCol * g, 0.0);
    } else if (vKind < 2.5) {
      // Cymbal glint: a four-point star.
      float star = pow(max(0.0, 1.0 - d), 2.2) / (1.0 + 260.0 * abs(vQ.x * vQ.y));
      float core = exp(-d * d * 60.0);
      float g = (star * 1.2 + core * 0.8) * pow(fade, 1.6) * vWeight;
      gl_FragColor = emit(mix(vCol, vec3(1.0), 0.45) * g, 0.0);
    } else {
      // Miss: a soft violet smoke puff that lifts and thins. It dims rather than glows.
      vec2 q = vQ * 2.4 + vec2(vSeed * 3.7, vSeed * 1.9 - uTime * 0.35);
      float n = 0.5 + 0.25 * sin(q.x * 2.1 + sin(q.y * 1.7)) + 0.25 * sin(q.y * 2.6 + sin(q.x * 2.3 + 1.3));
      float body = smoothstep(1.0, 0.15, d) * mix(0.55, 1.0, n);
      float a = body * sin(3.14159 * pow(vK, 0.55)) * 0.42 * vWeight;
      gl_FragColor = vec4(vCol * a * 0.7, a);
    }
  }
`;

interface Decals extends Pool {
  spawn(kind: number, x: number, y: number, z: number, birth: number, life: number, r0: number, r1: number, squash: number, rot: number, weight: number): void;
  flush(): void;
}

function createDecals(count: number, time: { value: number }): Decals {
  const quad = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute("position", quad.getAttribute("position"));
  geo.instanceCount = count;
  const pos = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4).fill(-1e6), 4);
  const b = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  const color = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  for (const at of [pos, a, b, color]) at.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("iPos", pos); geo.setAttribute("iA", a); geo.setAttribute("iB", b); geo.setAttribute("iColor", color);
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: time }, vertexShader: DECAL_VERT, fragmentShader: DECAL_FRAG,
    transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  const ring = new Ring(count, [pos, a, b, color]);
  const P = pos.array as Float32Array, A = a.array as Float32Array, B = b.array as Float32Array, C = color.array as Float32Array;
  return {
    object: mesh, material,
    spawn(kind, x, y, z, birth, life, r0, r1, squash, rot, weight) {
      const i = ring.next(), i3 = i * 3, i4 = i * 4;
      P[i3] = x; P[i3 + 1] = y; P[i3 + 2] = z;
      A[i4] = birth; A[i4 + 1] = life; A[i4 + 2] = r0; A[i4 + 3] = r1;
      B[i4] = squash; B[i4 + 1] = kind; B[i4 + 2] = rot; B[i4 + 3] = weight;
      C[i3] = rgb.r; C[i3 + 1] = rgb.g; C[i3 + 2] = rgb.b;
    },
    flush: () => ring.flush(),
    dispose() { geo.dispose(); quad.dispose(); material.dispose(); },
  };
}

// ---------------------------------------------------------------------------------------------------
// Ambient: shafts, rangoli, fireflies, diyas
// ---------------------------------------------------------------------------------------------------

/** Stage-space varyings for the two full-stage shaders. vP is in stage px, y down. */
const STAGE_VERT = /* glsl */ `
  uniform float uStageH;
  varying vec2 vP;
  void main() {
    vP = vec2(position.x, uStageH - position.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  }
`;
const GLSL_MASKS = /* glsl */ `
  uniform vec4 uNiche;  // x, y, w, h
  uniform vec3 uTala;   // x, y, r
  /** Signed distance to the arched niche: negative inside. */
  float nicheDist(vec2 p) {
    float rad = uNiche.z * 0.5;
    vec2 c = vec2(uNiche.x + rad, uNiche.y + rad);
    vec2 v = p - c;
    float side = v.y < 0.0 ? length(v) - rad : abs(v.x) - rad;
    return max(side, p.y - (uNiche.y + uNiche.w));
  }
`;

const SHAFT_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uBeatAge;
  uniform float uKhali;
  uniform float uSamAge;
  uniform float uSamAmp;
  varying vec2 vP;
  ${GLSL_COMMON}
  ${GLSL_MASKS}
  void main() {
    vec2 v = vP - uTala.xy;
    float dist = length(v);
    float ang = atan(v.x, v.y);
    float rays = pow(0.5 + 0.5 * sin(ang * 13.0 + uTime * 0.21 + sin(ang * 5.0 - uTime * 0.13) * 1.7), 3.0) * 0.65
               + pow(0.5 + 0.5 * sin(ang * 31.0 - uTime * 0.17), 4.0) * 0.35;
    float cone = smoothstep(1.45, 0.15, abs(ang));
    float fall = smoothstep(1650.0, uTala.z + 60.0, dist) * smoothstep(uTala.z, uTala.z + 90.0, dist);
    float inNiche = smoothstep(18.0, -6.0, nicheDist(vP));
    float amount = (0.05 + 0.1 * uEnergy + 0.03 * exp(-uBeatAge * 5.0)) * mix(1.0, 0.3, inNiche);
    vec3 c = mix(vec3(1.0, 0.84, 0.52), vec3(0.72, 0.66, 1.0), smoothstep(300.0, 1500.0, dist));
    // On Sam a ring of light leaves the tala ring at 1500 units per second and passes behind the niche.
    float front = uTala.z + uSamAge * 1500.0;
    float wave = smoothstep(26.0, 0.0, abs(dist - front)) + 0.35 * smoothstep(120.0, 0.0, front - dist) * step(dist, front);
    float sam = wave * uSamAmp * smoothstep(1.25, 0.0, uSamAge) * step(uTala.z, dist) * (1.0 - inNiche) * 0.35;
    gl_FragColor = emit(c * rays * cone * fall * amount + vec3(1.0, 0.8, 0.42) * sam, uKhali);
  }
`;

const RANGOLI_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSamAge;
  uniform float uSamAmp;
  uniform float uBeatAge;
  uniform float uStill;
  varying vec2 vP;
  ${GLSL_COMMON}
  ${GLSL_MASKS}
  const float TAU = 6.2831853;
  /** One ring of petals in polar space: returns (outline, fill). */
  vec2 petals(float ang, float rr, float n, float r0, float r1, float phase) {
    float t = (rr - r0) / (r1 - r0);
    if (t <= 0.0 || t >= 1.0) return vec2(0.0);
    float a = fract(ang / TAU * n + phase) - 0.5;
    // Round belly near the base, drawn out to a point at the tip, like a pichwai lotus petal.
    float w = 0.48 * sin(3.14159 * pow(t, 0.62));
    float px = (abs(a) - w) * (TAU / n) * r0;
    float line = smoothstep(3.2, 0.8, abs(px));
    float fill = smoothstep(0.0, -7.0, px);
    float inner = smoothstep(2.4, 0.6, abs(px + 9.0)) * 0.45;
    return vec2(line + inner, fill);
  }
  float dots(float ang, float rr, float n, float r, float size) {
    float a = (fract(ang / TAU * n) - 0.5) * (TAU / n) * rr;
    return smoothstep(size, size * 0.45, length(vec2(a, rr - r)));
  }
  float line(float rr, float r, float w) { return smoothstep(w, w * 0.3, abs(rr - r)); }
  void main() {
    float rad = uNiche.z * 0.5;
    vec2 c = vec2(uNiche.x + rad, uNiche.y + rad);
    vec2 v = vP - c;
    float r = length(v);
    float ang = atan(v.x, -v.y);
    float mask = smoothstep(3.0, 20.0, nicheDist(vP))
               * smoothstep(uTala.z + 4.0, uTala.z + 40.0, distance(vP, uTala.xy))
               * smoothstep(c.y + 230.0, c.y - 40.0, vP.y);
    if (mask <= 0.001) discard;

    // The fan opens outward from the arch with a small overshoot, then holds and fades.
    float open = mix(1.0, outBack(uSamAge / 0.7), 1.0 - uStill);
    float rr = rad + (r - rad) / mix(0.55, 1.0, open);
    float live = uSamAmp * exp(-max(0.0, uSamAge - 0.35) * 1.45) * smoothstep(0.0, 0.08, uSamAge);
    float b1 = outCubic(uSamAge / 0.35), b2 = outCubic((uSamAge - 0.12) / 0.45), b3 = outCubic((uSamAge - 0.26) / 0.5);
    float full = smoothstep(0.5, 0.95, uSamAmp);

    vec3 gold = vec3(0.95, 0.71, 0.27), saffron = vec3(1.0, 0.55, 0.16), lotus = vec3(1.0, 0.44, 0.63), cream = vec3(1.0, 0.95, 0.84);
    vec3 col = vec3(0.0);
    // Arch band: always answers the beat a little, so the niche breathes with the tala.
    float beatGlow = exp(-uBeatAge * 6.0) * 0.3;
    float rim = line(r, rad + 16.0, 2.6) + dots(ang, r, 44.0, rad + 34.0, 5.0) * 0.9;
    col += gold * rim * (beatGlow + live * b1);
    // First ring: sixteen lotus petals, one for each matra.
    vec2 p1 = petals(ang, rr, 16.0, rad + 48.0, rad + 150.0, 0.5);
    col += (gold * p1.x + lotus * p1.y * 0.2) * live * b1;
    col += cream * dots(ang, rr, 16.0, rad + 160.0, 5.5) * live * b2;
    col += gold * line(rr, rad + 172.0, 2.2) * live * b2 * 0.8;
    // Second ring and outer scallop, on Sam only.
    vec2 p2 = petals(ang, rr, 32.0, rad + 180.0, rad + 236.0, 0.0);
    col += (saffron * p2.x * 0.9 + saffron * p2.y * 0.16) * live * b2 * full;
    col += gold * dots(ang, rr, 64.0, rad + 250.0, 3.6) * live * b3 * full;
    col += gold * line(rr, rad + 262.0, 1.8) * live * b3 * full * 0.6;
    // A soft aureole so the line work sits in light.
    col += gold * exp(-pow((rr - rad - 110.0) / 120.0, 2.0)) * 0.1 * live;
    gl_FragColor = emit(col * mask, 0.0);
  }
`;

const FIREFLY_VERT = /* glsl */ `
  uniform float uPointScale;
  uniform float uTime;
  uniform float uEnergy;
  uniform float uBeatAge;
  uniform float uDrift;
  attribute vec4 aSeed;
  varying float vI;
  varying float vBlur;
  varying vec3 vCol;
  void main() {
    float t = uTime * uDrift;
    vec3 p = position;
    p.x += sin(t * (0.21 + aSeed.x * 0.3) + aSeed.y * 6.28) * 70.0 + sin(t * 0.07 + aSeed.z * 9.0) * 40.0;
    p.y += sin(t * (0.17 + aSeed.y * 0.26) + aSeed.z * 6.28) * 54.0;
    p.z += cos(t * (0.13 + aSeed.z * 0.2) + aSeed.x * 6.28) * 120.0;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // Focus sits on the stage plane. Anything nearer or farther opens into a bokeh disc.
    float coc = abs(p.z) / 900.0;
    vBlur = clamp(coc, 0.0, 1.6);
    float blink = 0.5 + 0.5 * sin(uTime * (0.9 + aSeed.w * 1.7) + aSeed.x * 40.0);
    float awake = smoothstep(0.0, 0.12, 0.42 + 0.58 * uEnergy - aSeed.w);
    vI = awake * (0.3 + 0.7 * blink * blink) * (0.6 + 0.5 * uEnergy + 0.3 * exp(-uBeatAge * 5.0)) / (1.0 + coc * coc * 2.4);
    vCol = mix(vec3(1.0, 0.9, 0.62), vec3(1.0, 0.72, 0.36), aSeed.y);
    gl_PointSize = (7.0 + aSeed.z * 6.0) * (1.0 + coc * 3.6) * (uPointScale / -mv.z);
  }
`;
const FIREFLY_FRAG = /* glsl */ `
  varying float vI;
  varying float vBlur;
  varying vec3 vCol;
  ${GLSL_COMMON}
  void main() {
    if (vI <= 0.003) discard;
    float d = length(gl_PointCoord * 2.0 - 1.0);
    float sharp = smoothstep(0.5, 0.0, d) + pow(max(0.0, 1.0 - d), 2.5) * 0.5;
    // Out of focus: a flat disc with a slightly brighter edge, like a lens would draw it.
    float disc = smoothstep(1.0, 0.86, d) * (0.5 + 0.5 * smoothstep(0.5, 0.95, d));
    float shape = mix(sharp, disc, smoothstep(0.25, 0.9, vBlur));
    gl_FragColor = emit(vCol * shape * vI, 0.0);
  }
`;

const DIYA_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uDrift;
  attribute vec4 iPos;  // x, y, size, seed
  varying vec2 vQ;
  varying float vSeed;
  void main() {
    float t = uTime * uDrift;
    vec3 p = vec3(iPos.x + sin(t * 0.23 + iPos.w * 20.0) * 16.0, iPos.y + sin(t * 0.9 + iPos.w * 9.0) * 3.0, 0.0);
    vQ = position.xy * vec2(1.0, 1.4) - vec2(0.0, 0.2);
    vSeed = iPos.w;
    float tilt = sin(t * 0.7 + iPos.w * 13.0) * 0.04;
    vec2 q = vec2(position.x + position.y * tilt, position.y * 1.4);
    gl_Position = projectionMatrix * viewMatrix * vec4(p + vec3(q * iPos.z, 0.0), 1.0);
  }
`;
const DIYA_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uBeatAge;
  varying vec2 vQ;
  varying float vSeed;
  ${GLSL_COMMON}
  void main() {
    vec2 q = vQ;
    float beat = exp(-uBeatAge * 5.0);
    float flick = 0.86 + 0.14 * sin(uTime * 13.0 + vSeed * 50.0) * sin(uTime * 7.3 + vSeed * 20.0);
    float tall = (0.42 + 0.2 * uEnergy + 0.12 * beat) * flick;

    // Clay bowl: a shallow dish, lit from the flame above, with a brass lip.
    vec2 bc = vec2(0.0, -0.3);
    vec2 bq = (q - bc) / vec2(0.44, 0.2);
    float dish = smoothstep(1.0, 0.9, length(bq)) * step(q.y, bc.y + 0.02);
    vec2 lq = (q - bc) / vec2(0.44, 0.07);
    float mouth = smoothstep(1.0, 0.86, length(lq));
    float lip = smoothstep(0.2, 0.0, abs(length(lq) - 0.92));
    float bowl = max(dish, mouth);
    vec3 clay = mix(vec3(0.2, 0.07, 0.04), vec3(0.62, 0.25, 0.1), smoothstep(-1.0, 0.2, bq.y) * (0.6 + 0.4 * smoothstep(1.0, -0.6, bq.x)));
    clay = mix(clay, vec3(0.42, 0.2, 0.05), mouth * 0.6);
    vec3 col = clay * bowl + vec3(0.98, 0.76, 0.3) * lip * bowl * 0.9;
    float cover = bowl;

    // Flame: a teardrop that leans with the air.
    vec2 fq = q - vec2(0.0, -0.3);
    float ft = fq.y / tall;
    float lean = sin(uTime * 2.1 + vSeed * 30.0) * 0.07 * ft * ft;
    float fw = 0.15 * sqrt(max(ft, 0.0)) * pow(max(1.0 - ft, 0.0), 0.55) + 0.001;
    float fx = abs(fq.x - lean) / fw;
    float flame = step(0.0, ft) * step(ft, 1.0) * smoothstep(1.0, 0.35, fx);
    vec3 fire = mix(vec3(1.0, 0.5, 0.12), vec3(1.0, 0.86, 0.45), smoothstep(1.0, 0.3, fx));
    fire = mix(fire, vec3(1.0, 0.98, 0.9), smoothstep(0.55, 0.0, fx) * smoothstep(0.9, 0.2, ft));
    col = mix(col, fire, flame);
    cover = max(cover, flame);

    // Halo, and the flame's broken reflection on the water below the bowl.
    vec2 hc = q - vec2(0.0, -0.3 + tall * 0.45);
    float halo = exp(-dot(hc, hc) * 5.5) * (0.34 + 0.22 * uEnergy + 0.2 * beat) * flick;
    float below = smoothstep(-0.5, -0.62, q.y) * smoothstep(-1.6, -0.6, q.y);
    float ripple = 0.5 + 0.5 * sin(q.y * 34.0 + uTime * 3.0 + vSeed * 12.0);
    float refl = exp(-pow(q.x / (0.1 + 0.05 * ripple), 2.0)) * below * ripple * (0.3 + 0.25 * beat);
    vec3 glow = vec3(1.0, 0.72, 0.3) * (halo * (1.0 - cover) + refl);
    gl_FragColor = emit(col * cover + glow, cover);
  }
`;

/**
 * Everything the player radiates: drawn on the stage plane and masked by a soft body shape built from the
 * bounding box, so light appears to come from behind the player. The top 30 percent of the box (the face)
 * is kept dark.
 */
const GLSL_BODY = /* glsl */ `
  uniform vec4 uBox;  // x, y, w, h in stage px
  /** Signed distance to a head-and-torso shape inside the box: negative inside the body. */
  float bodyDist(vec2 p) {
    float cx = uBox.x + uBox.z * 0.5;
    float head = length(p - vec2(cx, uBox.y + uBox.w * 0.16)) - uBox.w * 0.13;
    float round = 0.12 * uBox.z;
    vec2 q = abs(p - vec2(cx, uBox.y + uBox.w * 0.68)) - vec2(uBox.z * 0.3, uBox.w * 0.34) + round;
    float torso = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - round;
    float h = clamp(0.5 + 0.5 * (torso - head) / 60.0, 0.0, 1.0);
    return mix(torso, head, h) - 60.0 * h * (1.0 - h);
  }
  /** 0 over the face, 1 from the chest down. */
  float faceClear(vec2 p) {
    float inX = smoothstep(uBox.z * 0.5 + 30.0, uBox.z * 0.5 - 30.0, abs(p.x - uBox.x - uBox.z * 0.5));
    float inY = smoothstep(uBox.y + uBox.w * 0.42, uBox.y + uBox.w * 0.3, p.y) * smoothstep(uBox.y - 30.0, uBox.y + 10.0, p.y);
    return 1.0 - 0.94 * inX * inY;
  }
`;
const PERSON_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOn;
  uniform float uDrone;
  uniform vec2 uRings[4];  // birth time, strength
  uniform float uCrownAge;
  uniform float uCrownAmp;
  varying vec2 vP;
  ${GLSL_COMMON}
  ${GLSL_BODY}
  const float TAU = 6.2831853;
  void main() {
    if (uOn <= 0.002) discard;
    float cx = uBox.x + uBox.z * 0.5;
    float d = bodyDist(vP);
    float behind = mix(0.07, 1.0, smoothstep(-12.0, 14.0, d));
    float clear = faceClear(vP);
    vec3 gold = vec3(0.95, 0.71, 0.27), saffron = vec3(1.0, 0.55, 0.16), cream = vec3(1.0, 0.95, 0.84);
    vec3 col = vec3(0.0);

    // Aura: slow gold waves rising off the body like heat off a diya, breathing with the drone.
    float reach = 50.0 + 90.0 * uDrone;
    float fall = exp(-max(d, 0.0) / reach);
    float w1 = 0.5 + 0.5 * sin(vP.y * 0.034 + uTime * 2.1 + sin(vP.x * 0.017 + uTime * 0.6) * 1.7);
    float w2 = 0.5 + 0.5 * sin(vP.y * 0.085 + uTime * 3.3 + vP.x * 0.028);
    float aura = fall * (0.16 + 0.6 * w1 * w1 + 0.24 * w1 * w2) * (0.08 + 0.85 * uDrone);
    col += mix(gold, saffron, w2 * 0.45) * aura * behind * clear;

    // Bass: low, wide rings leave the waist.
    vec2 wv = (vP - vec2(cx, uBox.y + uBox.w * 0.62)) / vec2(1.0, 0.3);
    float wd = length(wv);
    for (int i = 0; i < 4; i++) {
      float k = (uTime - uRings[i].x) / 0.95;
      if (k <= 0.0 || k >= 1.0) continue;
      float rad = mix(0.2, 1.05, outCubic(k)) * uBox.z;
      float w = mix(30.0, 9.0, k);
      float ring = smoothstep(w, 0.0, abs(wd - rad)) + 0.3 * smoothstep(w * 0.6, 0.0, abs(wd - rad * 0.8));
      col += mix(saffron, gold, k) * ring * pow(1.0 - k, 1.4) * uRings[i].y * behind * clear;
    }

    // Manjira: a brief glittering crown above the head, never on the face.
    float env = uCrownAmp * exp(-max(0.0, uCrownAge - 0.12) * 3.4) * smoothstep(0.0, 0.03, uCrownAge);
    if (env > 0.003) {
      vec2 hv = vP - vec2(cx, uBox.y + uBox.w * 0.15);
      float R = uBox.w * 0.24 + 14.0 * outCubic(uCrownAge / 0.25);
      float r = length(hv);
      float ang = atan(hv.x, -hv.y);
      // Only the arc over the crown of the head, and only outside the head itself.
      float cap = smoothstep(1.25, 0.85, abs(ang)) * smoothstep(uBox.w * 0.16, uBox.w * 0.19, r);
      float n = 30.0;
      float id = floor(ang / TAU * n + 0.5);
      float a = (ang / TAU * n - id) * (TAU / n) * r;
      float tw = 0.45 + 0.55 * step(0.45, fract(hash(id) * 7.0 + uTime * 5.0));
      float bead = smoothstep(9.0, 2.5, length(vec2(a, r - R))) * tw;
      float peak = mod(id, 3.0) < 0.5 ? 1.0 : 0.45;
      float ray = smoothstep(3.0, 0.6, abs(a)) * smoothstep(R + 8.0, R + 14.0, r) * smoothstep(R + 18.0 + 52.0 * peak, R + 12.0, r);
      float band = smoothstep(2.4, 0.6, abs(r - R + 13.0)) * 0.6;
      col += (cream * bead * 1.5 + gold * (ray * tw * 1.4 + band)) * env * cap;
    }
    gl_FragColor = emit(col * uOn, 0.0);
  }
`;

const RIBBON_POINTS = 40;
const RIBBON_VERT = /* glsl */ `
  uniform float uStageH;
  attribute vec2 aUv;
  varying vec2 vUv;
  varying vec2 vP;
  void main() {
    vUv = aUv;
    vP = vec2(position.x, uStageH - position.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  }
`;
const RIBBON_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uAmount;
  varying vec2 vUv;
  varying vec2 vP;
  ${GLSL_COMMON}
  ${GLSL_BODY}
  void main() {
    // Silk: soft selvedges, a sheen that travels down the cloth, lotus pink turning to gold at the tail.
    float across = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.8, vUv.y);
    float along = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.45, vUv.x);
    float sheen = 0.78 + 0.22 * sin(vUv.y * 2.4 + vUv.x * 16.0 - uTime * 3.2);
    float border = smoothstep(0.12, 0.2, vUv.y) * smoothstep(0.3, 0.2, vUv.y) + smoothstep(0.88, 0.8, vUv.y) * smoothstep(0.7, 0.8, vUv.y);
    vec3 c = mix(vec3(1.0, 0.44, 0.63), vec3(0.95, 0.71, 0.27), clamp(vUv.x * 1.3 + 0.25 * sin(vUv.y * 3.14), 0.0, 1.0)) * sheen;
    c += vec3(1.0, 0.9, 0.62) * border * 0.5;
    float a = across * along * uAmount * faceClear(vP);
    if (a <= 0.003) discard;
    gl_FragColor = emit(c * a * 0.8, a * 0.62);
  }
`;

// ---------------------------------------------------------------------------------------------------
// Glow pass
// ---------------------------------------------------------------------------------------------------

const POST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const DOWN_FRAG = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec2 uTexel;
  uniform float uThreshold;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tMap, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, -1.0)).rgb
           + texture2D(tMap, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, 1.0)).rgb;
    c *= 0.25;
    float l = max(c.r, max(c.g, c.b));
    gl_FragColor = vec4(c * smoothstep(uThreshold, uThreshold + 0.35, l), 1.0);
  }
`;
const BLUR_FRAG = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec2 uDir;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tMap, vUv).rgb * 0.227027;
    c += (texture2D(tMap, vUv + uDir * 1.384615).rgb + texture2D(tMap, vUv - uDir * 1.384615).rgb) * 0.316216;
    c += (texture2D(tMap, vUv + uDir * 3.230769).rgb + texture2D(tMap, vUv - uDir * 3.230769).rgb) * 0.070270;
    gl_FragColor = vec4(c, 1.0);
  }
`;
const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tGlowA;
  uniform sampler2D tGlowB;
  uniform float uStrength;
  varying vec2 vUv;
  ${GLSL_COMMON}
  void main() {
    vec4 s = texture2D(tScene, vUv);
    vec3 glow = texture2D(tGlowA, vUv).rgb * 0.5 + texture2D(tGlowB, vUv).rgb * 0.7;
    gl_FragColor = emit(s.rgb + glow * uStrength, s.a);
  }
`;

interface Glow { resize(pxW: number, pxH: number): void; render(scene: THREE.Scene, camera: THREE.Camera, strength: number): void; dispose(): void }

function createGlow(renderer: THREE.WebGLRenderer, pxW: number, pxH: number): Glow {
  const sceneRT = new THREE.WebGLRenderTarget(pxW, pxH, { samples: 4, depthBuffer: true, colorSpace: THREE.LinearSRGBColorSpace });
  const small = (div: number) => new THREE.WebGLRenderTarget(Math.ceil(pxW / div), Math.ceil(pxH / div), { depthBuffer: false, colorSpace: THREE.LinearSRGBColorSpace });
  const a1 = small(4), a2 = small(4), b1 = small(8), b2 = small(8);
  const tri = new THREE.BufferGeometry();
  tri.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  tri.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, alpha = false) =>
    new THREE.ShaderMaterial({ vertexShader: POST_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, transparent: alpha, blending: THREE.NoBlending });
  const down = pass(DOWN_FRAG, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } });
  const blur = pass(BLUR_FRAG, { tMap: { value: null }, uDir: { value: new THREE.Vector2() } });
  const composite = pass(COMPOSITE_FRAG, { tScene: { value: sceneRT.texture }, tGlowA: { value: a1.texture }, tGlowB: { value: b1.texture }, uStrength: { value: 1 } });
  const quad = new THREE.Mesh(tri, down);
  quad.frustumCulled = false;
  const postScene = new THREE.Scene();
  postScene.add(quad);
  const postCam = new THREE.Camera();
  const run = (material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(postScene, postCam);
  };
  const downTo = (src: THREE.WebGLRenderTarget, dst: THREE.WebGLRenderTarget, threshold: number) => {
    down.uniforms.tMap!.value = src.texture;
    (down.uniforms.uTexel!.value as THREE.Vector2).set(1 / src.width, 1 / src.height);
    down.uniforms.uThreshold!.value = threshold;
    run(down, dst);
  };
  const blurPair = (x: THREE.WebGLRenderTarget, y: THREE.WebGLRenderTarget) => {
    blur.uniforms.tMap!.value = x.texture; (blur.uniforms.uDir!.value as THREE.Vector2).set(1 / x.width, 0); run(blur, y);
    blur.uniforms.tMap!.value = y.texture; (blur.uniforms.uDir!.value as THREE.Vector2).set(0, 1 / x.height); run(blur, x);
  };
  return {
    resize(nw, nh) {
      sceneRT.setSize(nw, nh);
      for (const [rt, div] of [[a1, 4], [a2, 4], [b1, 8], [b2, 8]] as const) rt.setSize(Math.ceil(nw / div), Math.ceil(nh / div));
    },
    render(scene, camera, strength) {
      renderer.setRenderTarget(sceneRT);
      renderer.clear();
      renderer.render(scene, camera);
      downTo(sceneRT, a1, 0.18);
      blurPair(a1, a2);
      downTo(a1, b1, -1);
      blurPair(b1, b2);
      blurPair(b1, b2);
      composite.uniforms.uStrength!.value = strength;
      renderer.setRenderTarget(null);
      renderer.clear();
      run(composite, null);
    },
    dispose() {
      for (const rt of [sceneRT, a1, a2, b1, b2]) rt.dispose();
      for (const m of [down, blur, composite]) m.dispose();
      tri.dispose();
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// The layer
// ---------------------------------------------------------------------------------------------------

/** The 9:16 reel stage. The diyas sit on open water between the painted lotuses. */
const REEL_STAGE: FxStage = {
  w: 1080, h: 1920, pxW: 1080, pxH: 1920,
  niche: { x: 220, y: 470, w: 640, h: 760 },
  talaRing: { x: 540, y: 250, r: 206 },
  diyas: [[150, 1568, 54], [934, 1530, 48], [612, 1840, 92], [70, 1872, 84], [806, 1650, 64], [250, 1700, 70], [1004, 1770, 78]],
};

export function createFx3D(opts: Fx3DOptions = {}): Fx3D | null {
  const high = (opts.quality ?? "high") === "high";
  const still = opts.reducedMotion ?? (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  let stage = opts.stage ?? REEL_STAGE;
  setStageSize(stage.w, stage.h, stage.pxH / stage.h);
  const niche = { ...stage.niche }, tala = { ...stage.talaRing };

  const canvas = document.createElement("canvas");
  canvas.width = stage.pxW; canvas.height = stage.pxH;
  let renderer: THREE.WebGLRenderer;
  try {
    const context = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: !high, depth: true, stencil: false, powerPreference: "high-performance" });
    if (!context) return null;
    renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(stage.pxW, stage.pxH, false);
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;
  // Shaders write display-referred colour directly; no tone mapping or colour conversion on the way out.
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, W / H, 200, 9000);
  camera.position.set(W / 2, H / 2, CAM_D);
  camera.lookAt(W / 2, H / 2, 0);

  const time = { value: 0 };
  const energy = { value: 0 };
  const beatAge = { value: 99 };
  const drift = { value: still ? 0.25 : 1 };
  const nicheU = { value: new THREE.Vector4(niche.x, niche.y, niche.w, niche.h) };
  const talaU = { value: new THREE.Vector3(tala.x, tala.y, tala.r) };

  const disposables: { dispose(): void }[] = [];
  const add = (object: THREE.Object3D, order: number) => { object.renderOrder = order; scene.add(object); };

  // Full-stage plane on z = 0, used by the shafts and the rangoli.
  // A unit quad, stretched to the stage in layOut(). STAGE_VERT reads positions directly, so the vertices themselves are set.
  const stageGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(stageGeo);
  const stageMaterial = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: STAGE_VERT, fragmentShader, uniforms: { uTime: time, uStageH: stageH, uNiche: nicheU, uTala: talaU, ...uniforms },
      transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false,
    });
    disposables.push(m);
    return m;
  };
  const khali = { value: 0 };
  const samAge = { value: 99 }, samAmp = { value: 0 };
  /** Strength of the light ring that leaves the tala ring: Sam only, and off under reduced motion. */
  const samRing = { value: 0 };
  const shafts = new THREE.Mesh(stageGeo, stageMaterial(SHAFT_FRAG, { uEnergy: energy, uBeatAge: beatAge, uKhali: khali, uSamAge: samAge, uSamAmp: samRing }));
  shafts.frustumCulled = false;
  add(shafts, 0);
  const rangoli = new THREE.Mesh(stageGeo, stageMaterial(RANGOLI_FRAG, { uSamAge: samAge, uSamAmp: samAmp, uBeatAge: beatAge, uStill: { value: still ? 1 : 0 } }));
  rangoli.frustumCulled = false;
  add(rangoli, 1);

  // Fireflies through the whole depth of the scene. The frustum widens with distance, so far ones spread wider.
  const flyCount = high ? 110 : 55;
  const flyGeo = new THREE.BufferGeometry();
  const flyPos = new Float32Array(flyCount * 3), flySeed = new Float32Array(flyCount * 4);
  for (let i = 0; i < flyCount; i++) {
    for (let k = 0; k < 4; k++) flySeed[i * 4 + k] = Math.random();
  }
  flyGeo.setAttribute("position", new THREE.BufferAttribute(flyPos, 3));
  flyGeo.setAttribute("aSeed", new THREE.BufferAttribute(flySeed, 4));
  const flyMat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uPointScale: pointScale, uEnergy: energy, uBeatAge: beatAge, uDrift: drift },
    vertexShader: FIREFLY_VERT, fragmentShader: FIREFLY_FRAG, transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false,
  });
  const flies = new THREE.Points(flyGeo, flyMat);
  flies.frustumCulled = false;
  add(flies, 2);
  disposables.push(flyGeo, flyMat);

  // Diyas on the pond.
  const diyaQuad = new THREE.PlaneGeometry(2, 2);
  const diyaGeo = new THREE.InstancedBufferGeometry();
  diyaGeo.index = diyaQuad.index;
  diyaGeo.setAttribute("position", diyaQuad.getAttribute("position"));
  const diyaCount = high ? 7 : 4;
  diyaGeo.instanceCount = diyaCount;
  const diyaPos = new Float32Array(diyaCount * 4);
  diyaGeo.setAttribute("iPos", new THREE.InstancedBufferAttribute(diyaPos, 4));
  const diyaMat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uEnergy: energy, uBeatAge: beatAge, uDrift: drift },
    vertexShader: DIYA_VERT, fragmentShader: DIYA_FRAG, transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false,
  });
  const diyas = new THREE.Mesh(diyaGeo, diyaMat);
  diyas.frustumCulled = false;
  add(diyas, 3);
  disposables.push(diyaQuad, diyaGeo, diyaMat);

  // The player's own light: aura, waist rings and crown on the stage plane, and two silk ribbons.
  const boxU = { value: new THREE.Vector4(niche.x, niche.y, 0, 0) };
  const personOn = { value: 0 }, droneU = { value: 0 }, crownAge = { value: 99 }, crownAmp = { value: 0 };
  const ringsU = { value: [new THREE.Vector2(-99, 0), new THREE.Vector2(-99, 0), new THREE.Vector2(-99, 0), new THREE.Vector2(-99, 0)] };
  const personMat = stageMaterial(PERSON_FRAG, { uBox: boxU, uOn: personOn, uDrone: droneU, uRings: ringsU, uCrownAge: crownAge, uCrownAmp: crownAmp });
  const person = new THREE.Mesh(stageGeo, personMat);
  person.frustumCulled = false;
  add(person, 1.5);

  const ribbonGeo = new THREE.BufferGeometry();
  const ribbonPos = new THREE.BufferAttribute(new Float32Array(2 * RIBBON_POINTS * 2 * 3), 3);
  ribbonPos.setUsage(THREE.DynamicDrawUsage);
  const ribbonUv = new Float32Array(2 * RIBBON_POINTS * 2 * 2);
  const ribbonIdx: number[] = [];
  for (let h = 0; h < 2; h++) for (let i = 0; i < RIBBON_POINTS; i++) {
    const v = (h * RIBBON_POINTS + i) * 2;
    ribbonUv[v * 2] = i / (RIBBON_POINTS - 1); ribbonUv[v * 2 + 1] = 0;
    ribbonUv[v * 2 + 2] = i / (RIBBON_POINTS - 1); ribbonUv[v * 2 + 3] = 1;
    if (i < RIBBON_POINTS - 1) ribbonIdx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  }
  ribbonGeo.setAttribute("position", ribbonPos);
  ribbonGeo.setAttribute("aUv", new THREE.BufferAttribute(ribbonUv, 2));
  ribbonGeo.setIndex(ribbonIdx);
  const ribbonAmt = { value: 0 };
  const ribbonMat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uStageH: stageH, uAmount: ribbonAmt, uBox: boxU }, vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG,
    side: THREE.DoubleSide, transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false,
  });
  const ribbons = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbons.frustumCulled = false;
  ribbons.visible = false;
  add(ribbons, 3.5);
  disposables.push(ribbonGeo, ribbonMat);
  /** Ribbon spines: for each hand, RIBBON_POINTS points (x, world y), newest first. */
  const spine = new Float32Array(2 * RIBBON_POINTS * 2);
  const RV = ribbonPos.array as Float32Array;

  const decals = createDecals(64, time);
  add(decals.object, 4);
  const lotusGeo = lotusPetalGeometry(), marigoldGeo = marigoldGeometry();
  const petals = createBallistic(lotusGeo, high ? 384 : 192, 900, 2.2, time);
  const marigolds = createBallistic(marigoldGeo, high ? 160 : 80, 1250, 1.7, time);
  add(petals.object, 5); add(marigolds.object, 5);
  const sparks = createSparks(high ? 1024 : 512, time);
  add(sparks.object, 6);
  disposables.push(decals, petals, marigolds, sparks, lotusGeo, marigoldGeo);

  const glow = high ? createGlow(renderer, stage.pxW, stage.pxH) : null;
  if (glow) disposables.push(glow);

  /** Places everything that depends on the shape of the stage. */
  const layOut = () => {
    Object.assign(niche, stage.niche); Object.assign(tala, stage.talaRing);
    nicheU.value.set(niche.x, niche.y, niche.w, niche.h);
    talaU.value.set(tala.x, tala.y, tala.r);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    (stageGeo.getAttribute("position") as THREE.BufferAttribute).copyArray([0, H, 0, W, H, 0, 0, 0, 0, W, 0, 0]).needsUpdate = true;
    for (let i = 0; i < flyCount; i++) {
      // Nearest flies stop short of the camera, which stands closer on a landscape stage.
      const z = rand(-1900, Math.min(1500, CAM_D * 0.45));
      const spread = (CAM_D - z) / CAM_D;
      flyPos[i * 3] = W / 2 + rand(-0.56, 0.56) * W * spread;
      flyPos[i * 3 + 1] = H / 2 + rand(-0.52, 0.3) * H * spread;
      flyPos[i * 3 + 2] = z;
    }
    flyGeo.getAttribute("position").needsUpdate = true;
    for (let i = 0; i < diyaCount; i++) {
      const [x, y, size] = stage.diyas[i] ?? [-999, 0, 0];
      diyaPos[i * 4] = x; diyaPos[i * 4 + 1] = H - y; diyaPos[i * 4 + 2] = size; diyaPos[i * 4 + 3] = (i * 0.37 + 0.11) % 1;
    }
    diyaGeo.getAttribute("iPos").needsUpdate = true;
  };
  layOut();

  // Compile every program now, during loading, so the first hit does not stall a frame.
  ribbons.visible = true;
  renderer.compile(scene, camera);
  ribbons.visible = false;

  // -- State --------------------------------------------------------------------------------------
  const count = (n: number) => Math.max(1, Math.round(n * (high ? 1 : 0.5) * (still ? 0.3 : 1)));
  let t0 = -1, lastNow = 0, targetEnergy = 0;
  let lastBeatT = -99, samT = -99, khaliT = -99, beatDur = DEFAULT_BEAT_S;
  let shake = 0, shakeSeed = 0, flashGlow = 0;
  /** Scene time for spawns: the time of the last rendered frame, which is at most one frame old. */
  const T = () => time.value;

  // Player state. The box is eased so segmentation jitter does not make the aura shiver.
  const box = { x: niche.x, y: niche.y, w: 0, h: 0 };
  let present = false, boxFresh = true;
  const handX = [0, 0], handY = [0, 0];
  let handCount = 0, spineHands = 0, lastSpineT = 0;
  const lv: Levels = { dayan: 0, baya: 0, drone: 0, melody: 0, manjira: 0 };
  const prev: Levels = { dayan: 0, baya: 0, drone: 0, melody: 0, manjira: 0 };
  let lastBassT = -99, lastTrebleT = -99, lastCrownT = -99, ringCursor = 0, strikeHand = 0;

  const waistRing = (strength: number) => {
    if (!present) return;
    lastBassT = T();
    ringsU.value[ringCursor]!.set(T(), 0.35 + 0.65 * strength);
    ringCursor = (ringCursor + 1) % ringsU.value.length;
  };
  const crown = (strength: number) => {
    if (!present) return;
    lastCrownT = T(); crownAmp.value = 0.5 + 0.5 * strength;
  };
  /** Quick rays and sparks from the hand nearest (x, y), or from alternating hands when the sound has no position. */
  const handRays = (x: number, y: number, strength: number, located: boolean) => {
    if (!present || handCount === 0) return;
    let h = 0;
    if (located) { if (handCount > 1 && Math.hypot(handX[1]! - x, handY[1]! - y) < Math.hypot(handX[0]! - x, handY[0]! - y)) h = 1; }
    else { strikeHand = (strikeHand + 1) % handCount; h = strikeHand; }
    const hx = handX[h]!, hy = handY[h]!;
    // A hand held in front of the face gets no light.
    const onFace = hy < box.y + box.h * 0.34 && Math.abs(hx - box.x - box.w / 2) < box.w * 0.3;
    if (onFace) return;
    lastTrebleT = T();
    setHex(0xffe08a);
    decals.spawn(DECAL_GLINT, hx, H - hy, 0, T(), 0.3, 80, 150 + 60 * strength, 1, Math.random() * 1.5, 0.8);
    const out = hx < box.x + box.w / 2 ? -1 : 1;
    for (let i = 0, n = count(7 + 7 * strength); i < n; i++) {
      const a = rand(-1.1, 1.1) + (out < 0 ? Math.PI : 0), sp = rand(380, 900);
      sparks.spawn(hx, H - hy, 0, Math.cos(a) * sp, Math.abs(Math.sin(a)) * sp * 0.6 + 120, rand(0, 300), T(), rand(0.25, 0.5), rand(10, 17), 500, 3.2, 0.8, 0);
    }
  };
  const updateRibbons = (t: number, dt: number) => {
    const target = present && handCount > 0 ? clamp01(lv.melody * 1.6) : 0;
    ribbonAmt.value += (target - ribbonAmt.value) * (1 - Math.exp(-dt * (target > ribbonAmt.value ? 9 : 2.2)));
    ribbons.visible = ribbonAmt.value > 0.01;
    if (!ribbons.visible) { spineHands = 0; return; }
    const cx = box.x + box.w / 2;
    const step = t - lastSpineT >= 0.04;
    if (step) lastSpineT = t;
    for (let h = 0; h < 2; h++) {
      const o = h * RIBBON_POINTS * 2;
      const hx = handX[h < handCount ? h : 0]!, wy = H - handY[h < handCount ? h : 0]!;
      if (h >= spineHands) for (let i = 0; i < RIBBON_POINTS; i++) { spine[o + i * 2] = hx; spine[o + i * 2 + 1] = wy; }
      // The cloth is carried up and away from the body, as if on the breath of the melody.
      const wind = (hx < cx ? -1 : 1) * 170;
      for (let i = 1; i < RIBBON_POINTS; i++) { spine[o + i * 2] = spine[o + i * 2]! + wind * dt; spine[o + i * 2 + 1] = spine[o + i * 2 + 1]! + 180 * dt; }
      if (step) spine.copyWithin(o + 2, o, o + (RIBBON_POINTS - 1) * 2);
      spine[o] = hx; spine[o + 1] = wy;
      const hidden = h >= handCount;
      for (let i = 0; i < RIBBON_POINTS; i++) {
        const u = i / (RIBBON_POINTS - 1);
        const a = Math.max(0, i - 1), b = Math.min(RIBBON_POINTS - 1, i + 1);
        let tx = spine[o + a * 2]! - spine[o + b * 2]!, ty = spine[o + a * 2 + 1]! - spine[o + b * 2 + 1]!;
        const len = Math.hypot(tx, ty) || 1;
        tx /= len; ty /= len;
        const nx = -ty, ny = tx;
        const wave = Math.sin(u * 7 - t * 4.2 + h * 2.1) * 40 * u;
        const half = hidden ? 0 : 30 * (0.3 + 0.7 * Math.min(1, u * 5)) * (1 - 0.45 * u) * (0.8 + 0.2 * Math.sin(u * 11 - t * 3));
        const px = spine[o + i * 2]! + nx * wave, py = spine[o + i * 2 + 1]! + ny * wave;
        const v = (h * RIBBON_POINTS + i) * 6;
        RV[v] = px - nx * half; RV[v + 1] = py - ny * half; RV[v + 2] = 0;
        RV[v + 3] = px + nx * half; RV[v + 4] = py + ny * half; RV[v + 5] = 0;
      }
    }
    spineHands = handCount;
    ribbonPos.needsUpdate = true;
  };

  const throwPetals = (x: number, wy: number, n: number, speed: number, lift: number, scale: number, pink: number) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = speed * rand(0.45, 1);
      const r = rgb.r, g = rgb.g, b = rgb.b;
      mixHex(Math.random() < 0.3 ? CREAM : LOTUS, pink * rand(0.6, 1));
      petals.spawn(x + Math.cos(a) * 14, wy + Math.sin(a) * 8, rand(-10, 30), Math.cos(a) * sp, Math.sin(a) * sp * 0.6 + lift, rand(-0.5, 1) * sp * 0.7,
        T() + i * 0.006, rand(1.5, 2.3), scale * rand(0.75, 1.2), rand(3, 8) * (Math.random() < 0.5 ? -1 : 1));
      rgb.r = r; rgb.g = g; rgb.b = b;
    }
  };
  const throwMarigolds = (x: number, wy: number, n: number, speed: number, lift: number, scale: number) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = speed * rand(0.5, 1);
      const r = rgb.r, g = rgb.g, b = rgb.b;
      setHex(Math.random() < 0.5 ? SAFFRON : GOLD); mixHex(0xffd21f, Math.random() * 0.4);
      rgb.r = rgb.r * 0.8 + r * 0.2; rgb.g = rgb.g * 0.8 + g * 0.2; rgb.b = rgb.b * 0.8 + b * 0.2;
      marigolds.spawn(x, wy, rand(0, 30), Math.cos(a) * sp, Math.sin(a) * sp * 0.5 + lift, rand(-0.3, 1) * sp * 0.8,
        T() + i * 0.008, rand(1.3, 1.9), scale * rand(0.8, 1.25), rand(2.5, 6) * (Math.random() < 0.5 ? -1 : 1));
      rgb.r = r; rgb.g = g; rgb.b = b;
    }
  };
  const throwSparks = (x: number, wy: number, n: number, speed: number, size: number, life: number, twinkle: number, gravity = 700) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = speed * rand(0.3, 1);
      sparks.spawn(x, wy, 0, Math.cos(a) * sp, Math.sin(a) * sp * 0.75 + speed * 0.25, rand(-0.4, 0.8) * sp, T(), life * rand(0.6, 1), size * rand(0.6, 1.3), gravity, 2.6, twinkle, 0);
    }
  };

  const api: Fx3D = {
    canvas,

    resize(next) {
      stage = next;
      setStageSize(stage.w, stage.h, stage.pxH / stage.h);
      renderer.setSize(stage.pxW, stage.pxH, false);
      glow?.resize(stage.pxW, stage.pxH);
      layOut();
      // The player's box and ribbons were measured on the old stage.
      present = false; boxFresh = true; handCount = 0; spineHands = 0;
    },

    hit(x, y, color, strength, kind) {
      const s = clamp01(strength), wy = H - y, t = T();
      const big = 0.75 + 0.5 * s;
      parseColor(color);
      switch (kind) {
        case "dayan":
          // The treble drum: tight, quick rings and a spray of lotus petals.
          decals.spawn(DECAL_GLOW, x, wy, 0, t, 0.45, 120, 150, 0.6, 0, 0.5 + 0.4 * s);
          decals.spawn(DECAL_RING, x, wy, 0, t, 0.5, 26, 170 * big, 0.56, 0, 0.8);
          decals.spawn(DECAL_RING, x, wy, 0, t + 0.09, 0.5, 26, 150 * big, 0.56, 0, 0.6);
          throwPetals(x, wy, count(5 + 6 * s), 760 * big, 420, 30, 0.7);
          throwSparks(x, wy, count(8 + 6 * s), 620, 16, 0.5, 0.5);
          handRays(x, y, s, true);
          break;
        case "baya":
          // The bass drum: one slow, heavy swell, and marigolds lifted off the skin.
          decals.spawn(DECAL_GLOW, x, wy, 0, t, 0.6, 170, 230, 0.6, 0, 0.6 + 0.4 * s);
          decals.spawn(DECAL_RING, x, wy, 0, t, 0.8, 40, 250 * big, 0.56, 0, 1.5);
          decals.spawn(DECAL_RING, x, wy, 0, t + 0.14, 0.8, 40, 230 * big, 0.56, 0, 0.9);
          throwMarigolds(x, wy, count(3 + 4 * s), 520 * big, 520, 44);
          throwPetals(x, wy, count(3 + 2 * s), 560 * big, 380, 32, 0.6);
          throwSparks(x, wy, count(6), 420, 14, 0.6, 0.2);
          shake = Math.max(shake, 0.5 * s);
          waistRing(s);
          break;
        case "dhol":
          // The dhol is the loud one: double rings, a marigold burst and a kick of the camera.
          decals.spawn(DECAL_GLOW, x, wy, 0, t, 0.5, 190, 250, 0.7, 0, 0.7 + 0.3 * s);
          decals.spawn(DECAL_RING, x, wy, 0, t, 0.65, 40, 280 * big, 0.62, 0, 1.3);
          decals.spawn(DECAL_RING, x, wy, 0, t + 0.08, 0.7, 40, 330 * big, 0.62, 0, 0.7);
          throwMarigolds(x, wy, count(5 + 6 * s), 760 * big, 560, 46);
          throwPetals(x, wy, count(4 + 3 * s), 700 * big, 420, 32, 0.5);
          throwSparks(x, wy, count(12 + 8 * s), 760, 17, 0.55, 0.5);
          shake = Math.max(shake, 0.4 + 0.6 * s);
          waistRing(s);
          break;
        case "manjira":
          // Brass cymbals: a star glint and a ring of slow, twinkling sparks. No petals.
          setHex(GOLD); mixHex(CREAM, 0.35);
          decals.spawn(DECAL_GLINT, x, wy, 0, t, 0.55, 150, 230 * big, 1, 0.4, 1);
          decals.spawn(DECAL_RING, x, wy, 0, t, 0.7, 30, 190 * big, 1, 0, 0.45);
          throwSparks(x, wy, count(16 + 10 * s), 520, 20, 1.1, 1, 260);
          crown(s);
          break;
        case "melody":
          // A phrase from the shehnai, sitar or piano: gold motes that rise and curl like breath.
          decals.spawn(DECAL_GLOW, x, wy, 0, t, 0.9, 150, 240, 0.7, 0, 0.5 + 0.3 * s);
          for (let i = 0, n = count(12 + 8 * s); i < n; i++) {
            sparks.spawn(x + rand(-70, 70), wy + rand(-24, 24), rand(-40, 120), rand(-90, 40), rand(80, 220), rand(-40, 160),
              t + i * 0.035, rand(1.4, 2.4), rand(12, 22), -90, 1.2, 0.7, rand(18, 46));
          }
          break;
      }
      flashGlow = Math.max(flashGlow, 0.25 + 0.35 * s);
    },

    beat(beat, isSam) {
      const t = T();
      if (t - lastBeatT > 0.2 && t - lastBeatT < 1.6) beatDur = t - lastBeatT;
      lastBeatT = t;
      if (isSam || beat === 0) {
        samT = t; samAmp.value = 1;
        if (!still) {
          // Pushpa varsha: flowers fall across the stage, spread through depth.
          for (let i = 0, n = count(22); i < n; i++) {
            const z = rand(-700, Math.min(1100, CAM_D * 0.4)), spread = (CAM_D - z) / CAM_D;
            // Down both sides of the niche, like garlands let go, so nothing falls across the player.
            const side = Math.random() < 0.5 ? -1 : 1;
            const x = W / 2 + side * rand(niche.w / 2 + 30, W / 2 + 20) * spread, wy = H - rand(330, 620);
            if (Math.random() < 0.3) { setHex(Math.random() < 0.5 ? SAFFRON : GOLD); marigolds.spawn(x, wy, z, rand(-60, 60), rand(-40, 120), 0, t + i * 0.03, rand(2.2, 2.8), rand(30, 42), rand(1.5, 4)); }
            else { setHex(Math.random() < 0.7 ? LOTUS : CREAM); petals.spawn(x, wy, z, rand(-50, 50), rand(-30, 140), 0, t + i * 0.03, rand(2.6, 3.4), rand(24, 36), rand(2, 5)); }
          }
        }
        samRing.value = still ? 0 : 1;
        flashGlow = Math.max(flashGlow, 0.6);
      } else if (beat === 4 || beat === 12) {
        // Tali: the first petal ring answers at reduced strength.
        samT = t; samAmp.value = 0.4; samRing.value = 0;
      } else if (beat === 8 && !still) {
        khaliT = t;
      }
    },

    judge(x, y, result) {
      const wy = H - y, t = T();
      if (result === "perfect") {
        setHex(0xffe08a);
        decals.spawn(DECAL_GLINT, x, wy, 0, t, 0.6, 170, 300, 1, 0.3, 1);
        decals.spawn(DECAL_RING, x, wy, 0, t, 0.6, 30, 210, 1, 0, 0.5);
        throwSparks(x, wy, count(still ? 26 : 44), 880, 20, 0.9, 1, 520);
        flashGlow = Math.max(flashGlow, 0.7);
      } else if (result === "good") {
        setHex(0x9fd4ff);
        decals.spawn(DECAL_RING, x, wy, 0, t, 0.5, 26, 150, 1, 0, 0.5);
        throwSparks(x, wy, count(14), 560, 15, 0.6, 0.6);
      } else {
        // Dusky violet smoke: it lifts off, thins out and is gone. Nothing celebratory.
        setHex(0x8f7fb8);
        for (let i = 0; i < 4; i++) decals.spawn(DECAL_SMOKE, x + rand(-46, 46), wy + 20 + i * 34, 0, t + i * 0.05, rand(0.8, 1.15), rand(46, 70), rand(110, 160), 1, rand(0, 6), 1);
      }
    },

    setEnergy(e) { targetEnergy = clamp01(e); },

    setPerson(b, hands) {
      const now = b.w > 40 && b.h > 40;
      if (now) {
        // Snap on first sight, then ease.
        const k = present && !boxFresh ? 0.25 : 1;
        box.x += (b.x - box.x) * k; box.y += (b.y - box.y) * k; box.w += (b.w - box.w) * k; box.h += (b.h - box.h) * k;
        boxFresh = false;
      } else boxFresh = true;
      present = now;
      handCount = Math.min(2, hands.length);
      for (let i = 0; i < handCount; i++) { handX[i] = hands[i]!.x; handY[i] = hands[i]!.y; }
    },

    setLevels(l) {
      const t = T();
      lv.dayan = clamp01(l.dayan); lv.baya = clamp01(l.baya); lv.drone = clamp01(l.drone); lv.melody = clamp01(l.melody); lv.manjira = clamp01(l.manjira);
      // A sharp rise with no hit() behind it (a looped or backing stroke) still gets its gesture.
      if (lv.baya > 0.3 && lv.baya - prev.baya > 0.2 && t - lastBassT > 0.3) waistRing(lv.baya);
      if (lv.dayan > 0.3 && lv.dayan - prev.dayan > 0.2 && t - lastTrebleT > 0.3) handRays(0, 0, lv.dayan, false);
      if (lv.manjira > 0.3 && lv.manjira - prev.manjira > 0.2 && t - lastCrownT > 0.35) crown(lv.manjira);
      prev.dayan = lv.dayan; prev.baya = lv.baya; prev.manjira = lv.manjira;
    },

    render(now) {
      if (t0 < 0) { t0 = now; lastNow = now; }
      const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      const t = (now - t0) / 1000;
      time.value = t;
      energy.value += (targetEnergy - energy.value) * (1 - Math.exp(-dt * 3));
      beatAge.value = t - lastBeatT;
      samAge.value = t - samT;
      // Khali: the scene dims and recovers over a beat and a half.
      const kAge = (t - khaliT) / beatDur;
      khali.value = kAge >= 0 && kAge < 1.5 ? 0.2 * Math.min(1, kAge / 0.12) * Math.exp(-Math.max(0, kAge - 0.12) * 2.6) : 0;
      personOn.value += ((present ? 1 : 0) - personOn.value) * (1 - Math.exp(-dt * 5));
      boxU.value.set(box.x, box.y, box.w, box.h);
      droneU.value += (lv.drone - droneU.value) * (1 - Math.exp(-dt * 2.5));
      crownAge.value = t - lastCrownT;
      updateRibbons(t, dt);
      person.visible = personOn.value > 0.002;
      shake *= Math.exp(-dt * 9);
      flashGlow *= Math.exp(-dt * 5);

      if (still) {
        camera.position.set(W / 2, H / 2, CAM_D);
      } else {
        // A slow sway gives the depth layers parallax; a hit adds a short kick. The camera always looks
        // at the centre of the stage plane, so everything on z = 0 stays registered with the 2D stage.
        shakeSeed += dt * 55;
        camera.position.set(
          W / 2 + Math.sin(t * 0.23) * 46 + Math.sin(shakeSeed) * shake * 26,
          H / 2 + Math.cos(t * 0.19) * 30 + Math.cos(shakeSeed * 1.3) * shake * 20,
          CAM_D - shake * 30,
        );
      }
      camera.lookAt(W / 2, H / 2, 0);

      decals.flush(); petals.flush(); marigolds.flush(); sparks.flush();
      if (glow) {
        glow.render(scene, camera, 0.8 + 0.3 * energy.value + flashGlow * 0.5);
      } else {
        renderer.setRenderTarget(null);
        renderer.clear();
        renderer.render(scene, camera);
      }
    },

    dispose() {
      for (const d of disposables) d.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
  return api;
}
