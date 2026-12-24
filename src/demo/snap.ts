import { sixteenthDur } from "../engine/tala";

/**
 * When a free-jam hit should sound. The hit belongs to the sixteenth nearest to the gesture: an early hit
 * waits for it (at most half a sixteenth), a late one sounds at once. Waiting for the following grid line
 * instead would keep the grid cleaner but reads as lag, because the hand has already landed.
 */
export function snapHit(gestureT: number, now: number, start: number, bpm: number): number {
  const d = sixteenthDur(bpm);
  return Math.max(now, start + Math.round((gestureT - start) / d) * d);
}
