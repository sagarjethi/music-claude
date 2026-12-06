/**
 * The quality ladder from the visual spec (section 9). The stage steps down one rung whenever the frame time
 * averages over 30 ms for two seconds, and never steps back up, so the look cannot flicker between rungs and a
 * recording keeps the rung it started on.
 *
 * 0 full quality
 * 1 half the particles, bloom at 3 mip levels
 * 2 head parallax and water displacement off
 * 3 window-mode player and textured-quad instruments (what v1 always draws, so this rung changes nothing yet)
 * 4 render at 720 x 1280 and upscale
 */
export type QualityStep = 0 | 1 | 2 | 3 | 4;

const WINDOW_MS = 2000;
const SLOW_FRAME_MS = 30;
/** Gaps this long are a hidden tab or a breakpoint, not a slow frame. */
const STALL_MS = 250;

export class QualityLadder {
  step: QualityStep = 0;
  private sum = 0;
  private frames = 0;

  /** Feeds one frame time in milliseconds; returns true when the rung changed. */
  tick(frameMs: number): boolean {
    if (!(frameMs > 0) || frameMs > STALL_MS) return false;
    this.sum += frameMs;
    this.frames++;
    if (this.sum < WINDOW_MS) return false;
    const average = this.sum / this.frames;
    this.sum = 0;
    this.frames = 0;
    if (average <= SLOW_FRAME_MS || this.step === 4) return false;
    this.step = (this.step + 1) as QualityStep;
    return true;
  }
}
