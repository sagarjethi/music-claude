import { GestureEngine } from "../../src/gestures/detectors";
import type { GestureConfig } from "../../src/gestures/config";
import type { Intent } from "../../src/gestures/intents";
import type { BodyFrame, Vec2 } from "../../src/tracking/bodyFrame";

/** Synthetic wrist signals for the strike acceptance tests: a standing person whose right wrist follows y(t). */

const SHOULDERS = { l: { x: 0.39, y: 0.36 }, r: { x: 0.61, y: 0.36 } };
const HIPS = { l: { x: 0.43, y: 0.7 }, r: { x: 0.57, y: 0.7 } };
const HEAD = { nose: { x: 0.5, y: 0.22 }, leftEar: { x: 0.45, y: 0.21 }, rightEar: { x: 0.55, y: 0.21 } };
export const L_REST: Vec2 = { x: 0.34, y: 0.62 };
export const R_REST: Vec2 = { x: 0.66, y: 0.62 };

export type Strike = Extract<Intent, { type: "strike" }>;

/**
 * Deterministic uniform [0, 1) generator. The seed goes through a splitmix32 scramble first, so neighbouring seeds
 * give unrelated streams (a bare multiplicative generator starts neighbouring seeds on near-identical values).
 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x9e3779b9) >>> 0;
    let z = a;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) >>> 0;
  };
  a = next();
  return () => next() / 4294967296;
}

export function wristFrame(t: number, r: Vec2 | undefined, l: Vec2 | undefined = L_REST): BodyFrame {
  const f: BodyFrame = { t, present: true, head: HEAD, shoulders: SHOULDERS, hips: HIPS, wrists: {}, hands: {} };
  if (l) {
    f.wrists.l = l;
    f.hands.l = { landmarks: [], open: 1, pinch: 1 };
  }
  if (r) {
    f.wrists.r = r;
    f.hands.r = { landmarks: [], open: 1, pinch: 1 };
  }
  return f;
}

/** Frames at `fps` for `ms`; `y(t)` is the right wrist height at time t, or undefined while the wrist is not tracked. */
export function wristSignal(fps: number, ms: number, y: (t: number) => number | undefined): BodyFrame[] {
  const step = 1000 / fps;
  const out: BodyFrame[] = [];
  for (let k = 0; k * step < ms; k++) {
    const v = y(k * step);
    out.push(wristFrame(k * step, v === undefined ? undefined : { x: R_REST.x, y: v }));
  }
  return out;
}

export function strikesIn(frames: BodyFrame[], cfg: Partial<GestureConfig> = {}): Strike[] {
  const engine = new GestureEngine(cfg);
  return frames.flatMap((f) => engine.update(f)).filter((i): i is Strike => i.type === "strike");
}

/** The sampling phase: how far into a frame interval (0..1) the motion starts. */
export const phases = (n: number) => Array.from({ length: n }, (_, p) => p / n);

const TOP = 0.35;

/** One strike from rest: a cosine ease down by `travel` over `dur` ms, starting `start` ms in, then staying down. */
export const strikeY = (travel: number, dur: number, start: number) => (t: number) => {
  const m = t - start;
  return TOP + travel * (m <= 0 ? 0 : m >= dur ? 1 : (1 - Math.cos((Math.PI * m) / dur)) / 2);
};

/** A steady rhythm from `start` to `stop` ms: cosine down by `travel` in `down` ms and back up in `up` ms. */
export const rhythmY = (travel: number, down: number, up: number, start: number, stop: number) => (t: number) => {
  if (t <= start || t >= stop) return TOP;
  const m = (t - start) % (down + up);
  const u = m < down ? (1 - Math.cos((Math.PI * m) / down)) / 2 : (1 + Math.cos((Math.PI * (m - down)) / up)) / 2;
  return TOP + travel * u;
};

/** Both wrists at rest for `ms` with uniform jitter, a fraction `p` of samples displaced by +/- `glitch`. */
export function glitchyRest(fps: number, ms: number, seed: number, jitter: number, p: number, glitch: number): BodyFrame[] {
  const rand = rng(seed);
  const noisy = (q: Vec2): Vec2 => {
    const g = rand() < p ? (rand() < 0.5 ? -glitch : glitch) : 0;
    return { x: q.x + (rand() * 2 - 1) * jitter, y: q.y + (rand() * 2 - 1) * jitter + g };
  };
  const step = 1000 / fps;
  const out: BodyFrame[] = [];
  for (let k = 0; k * step < ms; k++) out.push(wristFrame(k * step, noisy(R_REST), noisy(L_REST)));
  return out;
}

/** The right wrist at rest for 2 s, then lowered by `travel` over `dur` ms (linear or cosine ease), with uniform jitter. */
export function slowLowering(fps: number, seed: number, shape: "linear" | "cosine", travel: number, dur: number, jitter: number): BodyFrame[] {
  const rand = rng(seed);
  return wristSignal(fps, dur + 3500, (t) => {
    const v = Math.min(1, Math.max(0, (t - 2000) / dur));
    const u = shape === "linear" ? v : (1 - Math.cos(Math.PI * v)) / 2;
    return TOP + travel * u + (rand() * 2 - 1) * jitter;
  });
}
