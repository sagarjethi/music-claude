export const LOOKAHEAD_S = 0.1;
export const TICK_INTERVAL_MS = 25;
/** Callbacks older than this (seconds) are dropped, e.g. after a hidden tab resumes. */
const STALE_S = 0.05;

interface Entry {
  time: number;
  fn: (time: number) => void;
}

export class Scheduler {
  private readonly queue: Entry[] = [];
  private readonly lookahead: number;
  private readonly interval: number;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly clock: () => number,
    opts: { lookahead?: number; interval?: number } = {},
  ) {
    this.lookahead = opts.lookahead ?? LOOKAHEAD_S;
    this.interval = opts.interval ?? TICK_INTERVAL_MS;
  }

  schedule(time: number, fn: (time: number) => void): void {
    this.queue.push({ time, fn });
    this.queue.sort((a, b) => a.time - b.time);
  }

  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.tick(), this.interval);
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  tick(): void {
    const now = this.clock();
    const horizon = now + this.lookahead;
    const stale = now - STALE_S;
    while (this.queue.length > 0) {
      const next = this.queue[0];
      if (!next || next.time >= horizon) break;
      this.queue.shift();
      if (next.time >= stale) next.fn(next.time);
    }
  }
}
