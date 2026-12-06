/**
 * One-euro filter (Casiez et al. 2012): a low-pass filter whose cutoff rises with speed, so slow jitter is
 * smoothed hard while fast motion follows with little lag. Time is in seconds.
 */
export interface OneEuroParams {
  minCutoff: number;
  beta: number;
  dCutoff: number;
}

const alpha = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuroFilter {
  private x?: number;
  private dx = 0;
  private lastT = 0;

  constructor(private readonly p: OneEuroParams) {}

  /** Filters `value` sampled at `tSec`; non-increasing timestamps return the previous output. */
  filter(value: number, tSec: number): number {
    if (this.x === undefined) {
      this.x = value;
      this.dx = 0;
      this.lastT = tSec;
      return value;
    }
    const dt = tSec - this.lastT;
    if (dt <= 0) return this.x;
    this.lastT = tSec;
    this.dx += alpha(this.p.dCutoff, dt) * ((value - this.x) / dt - this.dx);
    const cutoff = this.p.minCutoff + this.p.beta * Math.abs(this.dx);
    this.x += alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }

  reset(): void {
    this.x = undefined;
    this.dx = 0;
  }
}
