/**
 * Turns tracked fingertip motion (stage px, one sample per camera frame) into instrument strikes.
 * Pure logic: the caller supplies `hitTest`, which names the instrument zone under a stage point.
 *
 * How a person actually plays an air drum, and what each rule is for:
 * - TOUCH: moving the hand onto an instrument (from above or from the side) plays it once.
 * - FLICK: while already on the instrument, lifting a little and flicking down plays it again.
 * - REST: a hand resting on a skin does not repeat; tracking jitter never re-arms it, because re-arming
 *   needs a real lift (LIFT, scaled by hand size), not just noise.
 * - Moving between zones of one instrument (rim to centre) is not a new touch; leaving the instrument
 *   for EXIT_FRAMES frames is, so edge jitter cannot machine-gun a drum.
 * All distances and speeds scale with the tracked hand size, so near and far players feel the same.
 */

export interface HandSample {
  /** Stable key per hand (e.g. MediaPipe handedness). */
  key: string;
  /** Index fingertip, stage px. */
  x: number;
  y: number;
  /** Mean y of index and middle fingertips (less jitter for speed). */
  my: number;
  /** Wrist to middle-knuckle distance, stage px. */
  handPx: number;
  /** Camera capture time, ms (performance.now timebase). */
  capMs: number;
}

export interface Strike {
  key: string;
  x: number;
  y: number;
  /** 0..1 loudness from hand speed. */
  vel: number;
  zone: string;
  capMs: number;
}

/** Zone id under a stage point, or null. Zones of one instrument share the prefix before ":" (e.g. "tabla:zone-dayan-rim"). */
export type HitTest = (x: number, y: number) => string | null;

/** Hand size the thresholds are tuned for (stage px, wrist to middle knuckle). */
export const REF_HAND = 120;
/** Minimum speed (px/s) for entering an instrument to count as playing it, not drifting into it. */
export const ENTER_SPEED = 120;
/** Downward speed (px/s) of a flick while already on the instrument. */
export const FLICK_VY = 600;
/** Lift (px) above the lowest point since the last strike that re-arms a flick. */
export const LIFT = 30;
/** Frames outside an instrument before leaving it counts (edge jitter guard). */
export const EXIT_FRAMES = 3;
/** Minimum time between two strikes of one hand (ms). */
export const COOLDOWN_MS = 80;

const instOf = (zone: string | null) => (zone ? zone.split(":")[0]! : null);

interface Track {
  x: number; y: number; my: number; capMs: number;
  inst: string | null;
  outFrames: number;
  /** Lowest (largest y) fingertip point since the last strike. */
  low: number;
  armed: boolean;
  lastStrikeMs: number;
}

export class StrikeDetector {
  private readonly tracks = new Map<string, Track>();

  constructor(private readonly hitTest: HitTest) {}

  /** Feed one camera frame's hands; returns the strikes it produced. Hands not present are forgotten. */
  update(hands: HandSample[]): Strike[] {
    const out: Strike[] = [];
    const seen = new Set<string>();
    for (const h of hands) {
      seen.add(h.key);
      const k = Math.min(1.8, Math.max(0.5, h.handPx / REF_HAND));
      const zone = this.hitTest(h.x, h.y);
      const inst = instOf(zone);
      const tr = this.tracks.get(h.key);
      if (!tr) {
        // A hand that appears already on an instrument has not played it yet.
        this.tracks.set(h.key, { x: h.x, y: h.y, my: h.my, capMs: h.capMs, inst, outFrames: 0, low: h.my, armed: false, lastStrikeMs: -Infinity });
        continue;
      }
      const dt = (h.capMs - tr.capMs) / 1000;
      const valid = dt > 0.004 && dt < 0.25;
      const speed = valid ? Math.hypot(h.x - tr.x, h.y - tr.y) / dt : 0;
      const vy = valid ? (h.my - tr.my) / dt : 0;
      const cooled = h.capMs - tr.lastStrikeMs >= COOLDOWN_MS;
      const fire = (z: string, v: number) => {
        out.push({ key: h.key, x: h.x, y: h.y, vel: Math.min(1, Math.max(0.35, 0.35 + v / (2200 * k))), zone: z, capMs: h.capMs });
        tr.lastStrikeMs = h.capMs;
        tr.low = h.my;
        tr.armed = false;
      };

      if (inst) {
        tr.outFrames = 0;
        if (inst !== tr.inst) {
          // TOUCH: entered this instrument.
          tr.inst = inst;
          if (zone && valid && speed > ENTER_SPEED * k && cooled) fire(zone, speed);
          else { tr.low = h.my; tr.armed = false; }
        } else {
          // FLICK: re-armed by a real lift, then a fast downward move.
          tr.low = Math.max(tr.low, h.my);
          if (!tr.armed && tr.low - h.my > LIFT * k) { tr.armed = true; tr.low = h.my; }
          if (tr.armed) tr.low = Math.max(tr.low, h.my);
          if (zone && tr.armed && vy > FLICK_VY * k && cooled) fire(zone, vy);
        }
      } else if (tr.inst && ++tr.outFrames >= EXIT_FRAMES) {
        tr.inst = null;
      }
      tr.x = h.x; tr.y = h.y; tr.my = h.my; tr.capMs = h.capMs;
    }
    for (const key of [...this.tracks.keys()]) if (!seen.has(key)) this.tracks.delete(key);
    return out;
  }
}
