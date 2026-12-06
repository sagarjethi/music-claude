import type { Bol } from "../instruments/bols";
import type { Stroke } from "../instruments/voice";
import type { GridPos } from "./tala";

/** One sounded stroke, for visuals and scoring. `time` is in AudioContext seconds. */
export interface NoteEvent {
  time: number;
  instrument: string;
  stroke: Stroke | string;
  bol?: Bol;
  velocity: number;
  source: "player" | "backing";
  zoneId?: string;
  grid: GridPos;
}

/**
 * Holds note events scheduled ahead of the audio and hands each to the listeners once the audio clock reaches
 * it. The render loop calls `flush(ctx.currentTime)` every frame, so visuals fire when the sound is heard, not
 * when it was scheduled.
 */
export class NoteBus {
  private readonly listeners = new Set<(e: NoteEvent) => void>();
  /** Pending events, kept in time order. */
  private pending: NoteEvent[] = [];

  /** Subscribes; returns the unsubscribe function. */
  on(fn: (e: NoteEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emitAt(e: NoteEvent): void {
    let i = this.pending.length;
    while (i > 0 && (this.pending[i - 1]?.time ?? 0) > e.time) i--;
    this.pending.splice(i, 0, e);
  }

  /** Delivers, in time order, every pending event at or before `now`. */
  flush(now: number): void {
    let n = 0;
    while (n < this.pending.length && (this.pending[n]?.time ?? Infinity) <= now) n++;
    if (n === 0) return;
    const due = this.pending.slice(0, n);
    this.pending = this.pending.slice(n);
    for (const e of due) for (const fn of this.listeners) fn(e);
  }

  /** Drops pending events and listeners. */
  clear(): void {
    this.pending = [];
    this.listeners.clear();
  }
}
