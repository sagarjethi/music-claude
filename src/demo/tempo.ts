/**
 * Follows the player's tempo from stroke onsets, pure logic (no audio).
 *
 * Algorithm, per onset:
 *  1. Keep the last HISTORY onsets. An inter-onset interval (IOI) shorter than
 *     MIN_IOI is a double trigger: the onset is dropped. A gap longer than
 *     MAX_IOI means the player paused: history is cleared, bpm is kept.
 *  2. Each IOI is read as k sixteenths, k in K_CHOICES. The k whose implied
 *     beat length (IOI * 4 / k) is closest (in ratio) to the current beat
 *     length wins, so eighths at 100 BPM read as 100, not 200.
 *  3. Over the implied beats of the last WINDOW IOIs take the median, drop
 *     outliers more than OUTLIER_TOL off it, and take the median of the rest
 *     as the estimate.
 *  4. Move bpm toward the estimate by ALPHA of the difference, at most
 *     MAX_STEP bpm per hit, clamped to [min, max].
 * locked is true while at least LOCK_COUNT implied beats in the window agree
 * with the estimate within LOCK_TOL.
 */

const HISTORY = 12;
const WINDOW = 8;
const MIN_IOI = 0.12;
const MAX_IOI = 2;
const K_CHOICES = [1, 2, 3, 4, 6, 8] as const;
const OUTLIER_TOL = 0.25;
const ALPHA = 0.3;
const MAX_STEP = 8;
const LOCK_COUNT = 4;
const LOCK_TOL = 0.1;

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export class TempoFollower {
  private _bpm: number;
  private _locked = false;
  private onsets: number[] = [];
  /** Implied beat length (seconds) of each accepted IOI, newest last. */
  private beats: number[] = [];
  private readonly min: number;
  private readonly max: number;

  constructor(bpm: number, opts: { min?: number; max?: number } = {}) {
    this.min = opts.min ?? 60;
    this.max = opts.max ?? 160;
    if (!(this.min > 0 && this.max >= this.min)) {
      throw new Error(`TempoFollower: invalid range ${this.min}..${this.max}`);
    }
    this._bpm = this.clamp(bpm);
  }

  get bpm(): number {
    return this._bpm;
  }

  get locked(): boolean {
    return this._locked;
  }

  reset(bpm: number): void {
    this._bpm = this.clamp(bpm);
    this.onsets = [];
    this.beats = [];
    this._locked = false;
  }

  onHit(t: number): void {
    if (!Number.isFinite(t)) return;
    const prev = this.onsets[this.onsets.length - 1];
    if (prev !== undefined) {
      const ioi = t - prev;
      if (ioi < MIN_IOI) return; // double trigger or out-of-order onset
      if (ioi > MAX_IOI) {
        // Player paused: start over from this onset, keep the tempo.
        this.onsets = [];
        this.beats = [];
        this._locked = false;
      } else {
        this.beats.push(this.impliedBeat(ioi));
        if (this.beats.length > WINDOW) this.beats.shift();
        this.update();
      }
    }
    this.onsets.push(t);
    if (this.onsets.length > HISTORY) this.onsets.shift();
  }

  /** Beat length implied by an IOI, reading it as the k sixteenths closest to the current beat. */
  private impliedBeat(ioi: number): number {
    const beat = 60 / this._bpm;
    let best = (ioi * 4) / K_CHOICES[0];
    for (const k of K_CHOICES) {
      const cand = (ioi * 4) / k;
      if (Math.abs(Math.log(cand / beat)) < Math.abs(Math.log(best / beat))) best = cand;
    }
    return best;
  }

  private update(): void {
    const m = median(this.beats);
    const inliers = this.beats.filter((b) => Math.abs(b - m) <= OUTLIER_TOL * m);
    if (inliers.length === 0) return;
    const estBeat = median(inliers);
    const target = 60 / estBeat;
    const step = Math.max(-MAX_STEP, Math.min(MAX_STEP, ALPHA * (target - this._bpm)));
    this._bpm = this.clamp(this._bpm + step);
    this._locked = this.beats.filter((b) => Math.abs(b - estBeat) <= LOCK_TOL * estBeat).length >= LOCK_COUNT;
  }

  private clamp(bpm: number): number {
    return Math.min(this.max, Math.max(this.min, bpm));
  }
}
