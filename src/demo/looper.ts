/**
 * Loop recorder with overdub, pure logic (no audio).
 *
 * Every position is in sixteenths so a loop survives tempo changes: the clock
 * converts sixteenths to seconds at schedule time, the loop never stores time.
 *
 * Lifecycle: off -> arm() -> armed -> (cycle start) -> recording -> (cycle start)
 * -> playing. While playing, arm() turns overdub on; every cycle pass that
 * receives at least one hit becomes its own layer so undoLayer() peels them
 * off one pass at a time.
 */

export interface LoopEvent {
  /** Sixteenths from cycle start, 0 <= pos < cycleLen. */
  pos: number;
  instrument: string;
  stroke: string;
  vel: number;
}

export type LoopState = "off" | "armed" | "recording" | "playing";

/** Grid the recorded hits snap to, in sixteenths (a 32nd note). */
const QUANTUM = 0.5;
/** Same instrument+stroke closer than this (in sixteenths) counts as a duplicate. */
const DUPLICATE_WINDOW = 0.25;

interface Layer {
  events: LoopEvent[];
  /** Absolute position (sixteenths) from which the layer is audible. */
  audibleFrom: number;
}

export class Looper {
  private _state: LoopState = "off";
  private layers: Layer[] = [];
  /** Cycle index being (or last) recorded into the base layer. */
  private recCycle = -1;
  private overdub = false;
  /** Cycle index of the pass whose overdub layer is open, or -1. */
  private overdubCycle = -1;
  /** Hits in the armed state that quantize onto the upcoming Sam (player slightly early). */
  private early: { abs: number; e: Omit<LoopEvent, "pos"> }[] = [];

  constructor(private readonly cycleLen: number) {
    if (!(cycleLen > 0)) throw new Error(`Looper: cycleLen must be > 0, got ${cycleLen}`);
  }

  get state(): LoopState {
    return this._state;
  }

  get layerCount(): number {
    return this.layers.length;
  }

  /** True while playing with overdub recording enabled. */
  get overdubbing(): boolean {
    return this._state === "playing" && this.overdub;
  }

  arm(): void {
    if (this._state === "off") {
      this._state = "armed";
      this.early = [];
    } else if (this._state === "playing") {
      this.overdub = true;
    }
  }

  onCycleStart(cycle: number): void {
    if (this._state === "armed") {
      this._state = "recording";
      this.recCycle = cycle;
      const start = cycle * this.cycleLen;
      this.layers = [{ events: [], audibleFrom: start + this.cycleLen }];
      for (const h of this.early) if (h.abs === start) this.add(this.layers[0]!, 0, h.e);
      this.early = [];
    } else if (this._state === "recording" && cycle > this.recCycle) {
      this._state = "playing";
      this.overdub = false;
      this.overdubCycle = -1;
    } else if (this._state === "playing" && cycle !== this.overdubCycle) {
      // The previous pass's overdub layer (if any) is closed; the next hit opens a new one.
      this.overdubCycle = -1;
    }
  }

  record(absPos: number, e: Omit<LoopEvent, "pos">): void {
    if (!Number.isFinite(absPos)) return;
    const q = Math.round(absPos / QUANTUM) * QUANTUM;
    const cycle = Math.floor(q / this.cycleLen);
    const pos = q - cycle * this.cycleLen;

    if (this._state === "armed") {
      // Remember hits that snap onto a cycle start: if that cycle turns out to
      // be the recording cycle, the early Sam is kept instead of lost.
      if (pos === 0) this.early.push({ abs: q, e });
      return;
    }
    const base = this.layers[0];
    if (!base) return;
    if (this._state === "recording" || (this._state === "playing" && cycle <= this.recCycle)) {
      // A late-arriving hit from the recorded cycle still belongs to the base layer.
      this.add(base, pos, e);
      return;
    }
    if (this._state !== "playing" || !this.overdub) return;
    if (this.isDuplicate(pos, e)) return;
    let layer = this.overdubCycle === cycle ? this.layers[this.layers.length - 1] : undefined;
    if (!layer) {
      // Audible from the next pass so the live hit is not doubled by its own echo.
      layer = { events: [], audibleFrom: (cycle + 1) * this.cycleLen };
      this.layers.push(layer);
      this.overdubCycle = cycle;
    }
    layer.events.push({ pos, ...e });
  }

  eventsBetween(fromAbs: number, toAbs: number): (LoopEvent & { abs: number })[] {
    if (this._state !== "playing" || !(toAbs > fromAbs)) return [];
    const out: (LoopEvent & { abs: number })[] = [];
    const L = this.cycleLen;
    for (let c = Math.floor(fromAbs / L); c * L < toAbs; c++) {
      for (const layer of this.layers) {
        for (const ev of layer.events) {
          const abs = c * L + ev.pos;
          if (abs >= fromAbs && abs < toAbs && abs >= layer.audibleFrom) out.push({ ...ev, abs });
        }
      }
    }
    return out.sort((a, b) => a.abs - b.abs);
  }

  undoLayer(): void {
    if (this.layers.length <= 1) {
      this.clear();
      return;
    }
    this.layers.pop();
    this.overdubCycle = -1;
  }

  clear(): void {
    this._state = "off";
    this.layers = [];
    this.recCycle = -1;
    this.overdub = false;
    this.overdubCycle = -1;
    this.early = [];
  }

  private add(layer: Layer, pos: number, e: Omit<LoopEvent, "pos">): void {
    if (!this.isDuplicate(pos, e)) layer.events.push({ pos, ...e });
  }

  /** Same instrument+stroke within DUPLICATE_WINDOW of an existing event (circular distance). */
  private isDuplicate(pos: number, e: Omit<LoopEvent, "pos">): boolean {
    const L = this.cycleLen;
    return this.layers.some((layer) =>
      layer.events.some((ev) => {
        if (ev.instrument !== e.instrument || ev.stroke !== e.stroke) return false;
        const d = Math.abs(ev.pos - pos) % L;
        return Math.min(d, L - d) <= DUPLICATE_WINDOW;
      }),
    );
  }
}
