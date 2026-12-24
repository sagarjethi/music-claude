/**
 * The drum skin as a vibrating circular membrane.
 *
 * A struck skin moves in modes (m, n): m nodal diameters, n nodal circles, with the shape
 * J_m(k r) cos(m a), where k is the n-th zero of the Bessel function J_m, so the rim never moves. Where the
 * hand lands decides the mix: a mode is excited by its own height at that point, so a hit in the middle
 * raises only the round modes and a hit near the edge brings in the lobed ones.
 *
 * On a plain skin (dhol) the mode frequencies are not in tune with each other. The tabla's black syahi loads
 * the centre and pulls them into whole-number ratios, which is why a tabla sings a note (C. V. Raman, 1934).
 *
 * The real motion is a few hundred cycles a second, too fast to see, so it is shown in slow motion with the
 * ratios between the modes kept.
 */
export interface MembraneMode {
  m: number;
  n: number;
  /** n-th zero of J_m. */
  k: number;
  /** Frequency relative to the fundamental. */
  ratio: number;
}
/** A drum head in the artwork: a circle seen at an angle. */
export interface Head { x: number; y: number; rx: number; ry: number }

const ZEROS: [number, number, number][] = [[0, 1, 2.40483], [1, 1, 3.83171], [2, 1, 5.13562], [0, 2, 5.52008], [3, 1, 6.38016], [1, 2, 7.01559]];
export const PLAIN_MODES: readonly MembraneMode[] = ZEROS.map(([m, n, k]) => ({ m, n, k, ratio: k / 2.40483 }));
export const TABLA_MODES: readonly MembraneMode[] = ZEROS.map(([m, n, k], i) => ({ m, n, k, ratio: [1, 2, 3, 3, 4, 4][i]! }));

/** Slow-motion frequency of the fundamental, Hz. */
const VISIBLE_HZ = 4.2;
const OPEN_DECAY = 3.4, DAMPED_DECAY = 13;
const MAX_HITS = 4;
const REST_S = 1.7;

/** Bessel function of the first kind, whole order, from its integral form. */
export function besselJ(m: number, x: number): number {
  const N = 48;
  let sum = 0;
  for (let i = 0; i < N; i++) {
    const t = ((i + 0.5) / N) * Math.PI;
    sum += Math.cos(m * t - x * Math.sin(t));
  }
  return sum / N;
}

export function headPoint(h: Head, x: number, y: number): { r: number; a: number } {
  const u = (x - h.x) / h.rx, v = (y - h.y) / h.ry;
  return { r: Math.min(1, Math.hypot(u, v)), a: Math.atan2(v, u) };
}

/**
 * Lowpass cutoff (Hz) for a stroke. The recordings are firm strokes. A softer touch stays on the skin longer
 * and leaves the upper modes quiet, so it is duller; near the rim the lobed upper modes speak more.
 */
export function strikeTone(vel: number, r: number): number {
  const v = Math.min(1, Math.max(0, vel)), edge = Math.min(1, Math.max(0, r));
  return 1800 * Math.pow(10, v) * (0.75 + 0.5 * edge);
}

interface Hit { t: number; a: number; amp: number[]; decay: number }

export class Membrane {
  private hits: Hit[] = [];
  private readonly shapes = new Map<number, number[]>();

  constructor(private readonly modes: readonly MembraneMode[]) {}

  /** Strikes the skin at polar position (r 0..1, a radians) with strength 0..1 at time t (seconds). */
  strike(t: number, r: number, a: number, strength: number, damped = false): void {
    const at = Math.min(0.92, Math.max(0, r));
    const raw = this.modes.map((md) => besselJ(md.m, md.k * at) / (1 + 0.35 * (md.ratio - 1)));
    const total = raw.reduce((s, v) => s + Math.abs(v), 0) || 1;
    this.hits.push({ t, a, amp: raw.map((v) => (v / total) * strength), decay: damped ? DAMPED_DECAY : OPEN_DECAY });
    if (this.hits.length > MAX_HITS) this.hits.shift();
  }

  active(t: number): boolean {
    this.hits = this.hits.filter((h) => t - h.t < REST_S);
    return this.hits.some((h) => t >= h.t);
  }

  /** Height of the skin at (r, a), about -1..1 for one full-strength hit. The first movement is downward. */
  height(r: number, a: number, t: number): number {
    const shape = this.shapeAt(r);
    let z = 0;
    for (const h of this.hits) {
      const age = t - h.t;
      if (age < 0 || age > REST_S) continue;
      for (let i = 0; i < this.modes.length; i++) {
        const md = this.modes[i]!;
        // Upper modes lose their energy faster.
        const env = Math.exp(-age * h.decay * (0.7 + 0.3 * md.ratio));
        z -= h.amp[i]! * shape[i]! * Math.cos(md.m * (a - h.a)) * Math.sin(2 * Math.PI * VISIBLE_HZ * md.ratio * age) * env;
      }
    }
    return z;
  }

  private shapeAt(r: number): number[] {
    let s = this.shapes.get(r);
    if (!s) {
      s = this.modes.map((md) => besselJ(md.m, md.k * r));
      // Drawing asks for the same few radii every frame; anything else is not worth keeping.
      if (this.shapes.size < 64) this.shapes.set(r, s);
    }
    return s;
  }
}

const RINGS = 9, SPOKES = 40;
const px = new Float32Array((RINGS + 1) * (SPOKES + 1)), py = new Float32Array(px.length), pz = new Float32Array(px.length);

/**
 * Draws the moving skin over its painted head: each patch is lit by its slope, so the wave reads as relief,
 * with fine gold rings riding on it. `push` is how far full height moves a point, in artwork units.
 */
export function drawMembrane(g: CanvasRenderingContext2D, skin: Membrane, head: Head, t: number, color: string, push: { x: number; y: number }): void {
  if (!skin.active(t)) return;
  for (let i = 0; i <= RINGS; i++) for (let j = 0; j <= SPOKES; j++) {
    const r = i / RINGS, a = (j / SPOKES) * Math.PI * 2, k = i * (SPOKES + 1) + j;
    const z = skin.height(r, a, t);
    pz[k] = z;
    px[k] = head.x + Math.cos(a) * r * head.rx + z * push.x;
    py[k] = head.y + Math.sin(a) * r * head.ry + z * push.y;
  }
  g.save();
  g.beginPath(); g.ellipse(head.x, head.y, head.rx, head.ry, 0, 0, Math.PI * 2); g.clip();
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < SPOKES; j++) {
    const p = i * (SPOKES + 1) + j, q = p + SPOKES + 1;
    // Slope towards a light above and to the left.
    const a = ((j + 0.5) / SPOKES) * Math.PI * 2;
    const radial = (pz[q]! + pz[q + 1]! - pz[p]! - pz[p + 1]!) * 0.5 * RINGS;
    const around = ((pz[p + 1]! + pz[q + 1]! - pz[p]! - pz[q]!) * 0.5 * SPOKES) / (2 * Math.PI * ((i + 0.5) / RINGS));
    const dx = radial * Math.cos(a) - around * Math.sin(a), dy = radial * Math.sin(a) + around * Math.cos(a);
    const lit = (dx * 0.5 + dy * 0.86) * 0.42;
    const alpha = Math.min(0.62, Math.abs(lit));
    if (alpha < 0.015) continue;
    g.fillStyle = lit > 0 ? `rgba(255,250,232,${alpha.toFixed(3)})` : `rgba(58,24,40,${(alpha * 0.85).toFixed(3)})`;
    g.beginPath(); g.moveTo(px[p]!, py[p]!); g.lineTo(px[p + 1]!, py[p + 1]!); g.lineTo(px[q + 1]!, py[q + 1]!); g.lineTo(px[q]!, py[q]!); g.fill();
  }
  let peak = 0;
  for (const z of pz) peak = Math.max(peak, Math.abs(z));
  g.strokeStyle = color; g.lineWidth = 2;
  g.globalAlpha = Math.min(0.9, peak * 3);
  for (let i = 2; i < RINGS; i += 2) {
    g.beginPath();
    for (let j = 0; j <= SPOKES; j++) { const k = i * (SPOKES + 1) + j; if (j) g.lineTo(px[k]!, py[k]!); else g.moveTo(px[k]!, py[k]!); }
    g.stroke();
  }
  g.restore();
}
