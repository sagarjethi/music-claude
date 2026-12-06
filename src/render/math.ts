/** Small maths shared by the render layers. Nothing here allocates. */

export const TAU = Math.PI * 2;

export const clamp = (x: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 1 - (1 - t)^3, clamped to 0..1. */
export const outCubic = (t: number): number => 1 - Math.pow(1 - clamp(t), 3);

/** Ease out with a 10 percent overshoot, clamped to 0..1 in time. */
export function outBack(t: number): number {
  const c = 1.70158;
  const u = clamp(t) - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}

/** e^(-k t) with t in seconds; 1 before the event (t < 0 counts as "not yet", so 0). */
export const expDecay = (k: number, t: number): number => (t < 0 ? 0 : Math.exp(-k * t));

/** Deterministic 0..1 hash of an integer, the same one the mockups use, so particle fields match them. */
export function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** An sRGB hex colour as raw 0..1 components. The stage composites in display space like the mockups. */
export type Rgb = readonly [number, number, number];
export const rgb = (hex: number): Rgb => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
