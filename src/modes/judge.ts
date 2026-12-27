export type Result = "perfect" | "good" | "miss";
export type Grade = "S" | "A" | "B" | "C";

export const PERFECT_MS = 70;
export const GOOD_MS = 140;
/** Absorbs float error, so a hit exactly on the edge of a window is inside it. */
const EPS_MS = 1e-6;

/**
 * `note` is the index of the note. `deltaMs` is how late the hit was after the player's offset, negative for early; a
 * missed note has no hit and carries GOOD_MS, the window it ran out of.
 */
export type Judgment = { note: number; result: Result; deltaMs: number };

export interface JudgeNote {
  /** Any clock, in seconds, as long as hits and `expire` use the same one. */
  time: number;
  zoneId: string;
  /** Zones that count as a hit on this note. Default: only `zoneId`. */
  accepts?: readonly string[];
}

export interface Summary {
  /** (perfect + good / 2) / total, 0 to 1. Notes not judged yet count as misses. */
  accuracy: number;
  bestStreak: number;
  grade: Grade;
  total: number;
  perfect: number;
  good: number;
  miss: number;
  /** Hits that matched no note. They do not lower the accuracy. */
  strays: number;
}

/** How late a hit is in ms. A positive offset means this player's hits register late, and is taken off. */
const lateness = (hitTime: number, noteTime: number, offsetMs: number): number => (hitTime - noteTime) * 1000 - offsetMs;

function rate(deltaMs: number): Result {
  const off = Math.abs(deltaMs);
  return off <= PERFECT_MS + EPS_MS ? "perfect" : off <= GOOD_MS + EPS_MS ? "good" : "miss";
}

/** Times in seconds. Both windows include their edges. */
export function judge(hitTime: number, noteTime: number, offsetMs: number): Result {
  return rate(lateness(hitTime, noteTime, offsetMs));
}

/** Scores one run through `notes`, which are in time order. Every note is judged exactly once, by a hit or by expiring. */
export class Judge {
  private readonly results: (Result | null)[];
  private strays = 0;

  constructor(
    private readonly notes: readonly JudgeNote[],
    private readonly offsetMs: number,
  ) {
    this.results = notes.map(() => null);
  }

  /**
   * Gives the hit the nearest open note within the Good window that accepts the zone, the earlier one of two equally
   * near. Null when there is none: the hit is a stray and uses nothing up.
   */
  hit(time: number, zoneId: string): Judgment | null {
    let best: Judgment | null = null;
    for (const [note, n] of this.notes.entries()) {
      if (this.results[note] !== null || !(n.accepts ?? [n.zoneId]).includes(zoneId)) continue;
      const deltaMs = lateness(time, n.time, this.offsetMs);
      const result = rate(deltaMs);
      if (result === "miss" || (best && Math.abs(deltaMs) >= Math.abs(best.deltaMs) - EPS_MS)) continue;
      best = { note, result, deltaMs };
    }
    if (best) this.results[best.note] = best.result;
    else this.strays++;
    return best;
  }

  /** Misses the open notes that a hit at `now` would be too late for. */
  expire(now: number): Judgment[] {
    const missed: Judgment[] = [];
    for (const [note, n] of this.notes.entries()) {
      if (this.results[note] !== null || lateness(now, n.time, this.offsetMs) <= GOOD_MS + EPS_MS) continue;
      this.results[note] = "miss";
      missed.push({ note, result: "miss", deltaMs: GOOD_MS });
    }
    return missed;
  }

  isOpen(note: number): boolean {
    return this.results[note] === null;
  }

  /** Whether every note is judged. */
  get done(): boolean {
    return !this.results.includes(null);
  }

  /** Notes hit in a row up to the latest judged one, in the order of the notes. */
  get streak(): number {
    return this.streaks().current;
  }

  /** Accuracy over the notes judged so far; null before the first. */
  get accuracySoFar(): number | null {
    const judged = this.results.filter((r) => r !== null).length;
    return judged > 0 ? this.points() / judged : null;
  }

  summary(): Summary {
    const total = this.notes.length;
    const accuracy = total > 0 ? this.points() / total : 0;
    return {
      accuracy,
      bestStreak: this.streaks().best,
      grade: accuracy >= 0.95 ? "S" : accuracy >= 0.85 ? "A" : accuracy >= 0.7 ? "B" : "C",
      total,
      perfect: this.count("perfect"),
      good: this.count("good"),
      miss: this.count("miss"),
      strays: this.strays,
    };
  }

  private count(result: Result): number {
    return this.results.filter((r) => r === result).length;
  }

  private points(): number {
    return this.count("perfect") + 0.5 * this.count("good");
  }

  private streaks(): { current: number; best: number } {
    let current = 0;
    let best = 0;
    for (const r of this.results) {
      if (r === null) continue;
      current = r === "miss" ? 0 : current + 1;
      best = Math.max(best, current);
    }
    return { current, best };
  }
}
