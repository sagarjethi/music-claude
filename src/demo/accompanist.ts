/**
 * The ensemble's musical answers to the player, pure logic (no audio).
 *
 * Positions are teentaal sixteenths (64 per cycle, 4 per beat). The current
 * sixteenth length is read through `sixteenthSec()` on every call so the rules
 * follow tempo changes. All rules are deterministic and every event-like
 * reaction (manjira, melodyAnswer, tihaiResponse) fires at most once per cycle;
 * droneSwell is a continuous level and is instead limited to one update every
 * DRONE_INTERVAL seconds.
 */

export type Reaction =
  /** Cymbal on the next beat when the player lands a strong Dha on Sam. */
  | { kind: "manjira"; at: number }
  /** A melody phrase answering after the player stops for >= 1 beat following a burst of >= 6 strokes. */
  | { kind: "melodyAnswer"; at: number }
  /** Tanpura level 0..1 following playing density over the last 2 cycles. */
  | { kind: "droneSwell"; level: number }
  /** The backing plays a tihai landing on Sam at `at`, after a fast run (>= 8 strokes spanning at most 7 sixteenths). */
  | { kind: "tihaiResponse"; at: number };

export interface PlayerHit {
  /** Onset time in seconds (audio clock). */
  t: number;
  /** Sixteenths in the cycle, 0..63 (fractional allowed). */
  pos: number;
  strokes: string[];
  vel: number;
}

const CYCLE = 64;
const BEAT = 4;
/** A hit this close to Sam (sixteenths, either side) counts as on Sam; gesture onsets jitter by tens of ms. */
const SAM_TOL = 1;
const MANJIRA_MIN_VEL = 0.6;
/** Consecutive strokes closer than this (beats) belong to one burst; steady quarter notes are not a burst. */
const BURST_GAP = 0.75;
const BURST_MIN = 6;
/** Silence (beats) after a burst before the melody answers. */
const ANSWER_SILENCE = 1;
const RUN_MIN = 8;
/** A run is RUN_MIN strokes whose first-to-last span is at most this many sixteenths (8 straight sixteenths qualify). */
const RUN_SPAN = 7;
/** A tihai needs at least this many sixteenths before its Sam, else it lands on the Sam after. */
const TIHAI_MIN_LEAD = 4;
/** Hits per two cycles that count as full drone level (about one stroke every 2.7 sixteenths). */
const DRONE_FULL = 48;
const DRONE_INTERVAL = 0.5;
/** Smallest drone level change worth reporting. */
const DRONE_STEP = 0.01;
/** Rate limit tolerance: a once-per-cycle reaction may repeat after a cycle minus this many sixteenths (timing jitter). */
const RATE_TOL = 2;
/** Float slack for time comparisons (seconds). */
const EPS = 1e-9;

type EventKind = "manjira" | "melodyAnswer" | "tihaiResponse";

function isDha(strokes: readonly string[]): boolean {
  const s = strokes.map((x) => x.toLowerCase());
  return s.includes("dha") || (s.includes("na") && s.includes("ge"));
}

export class Accompanist {
  /** Onset times within the last two cycles, oldest first. */
  private hits: number[] = [];
  private lastHit = -Infinity;
  /** Strokes in the current burst (reset by a gap or by an answer). */
  private burstLen = 0;
  private lastFired: Record<EventKind, number> = {
    manjira: -Infinity,
    melodyAnswer: -Infinity,
    tihaiResponse: -Infinity,
  };
  private droneLevel = 0;
  private lastDroneAt = -Infinity;

  constructor(private readonly sixteenthSec: () => number) {}

  onPlayerHit(e: PlayerHit): Reaction[] {
    const s = this.sixteenthSec();
    if (!Number.isFinite(e.t) || !(s > 0) || e.t < this.lastHit) return [];
    const out: Reaction[] = [];

    this.burstLen = e.t - this.lastHit < BURST_GAP * BEAT * s ? this.burstLen + 1 : 1;
    this.lastHit = e.t;
    this.hits.push(e.t);
    this.prune(e.t, s);

    const onSam = e.pos <= SAM_TOL || e.pos >= CYCLE - SAM_TOL;
    if (onSam && e.vel >= MANJIRA_MIN_VEL && isDha(e.strokes) && this.fire("manjira", e.t, s)) {
      const samPos = e.pos >= CYCLE / 2 ? CYCLE : 0;
      out.push({ kind: "manjira", at: e.t + (samPos + BEAT - e.pos) * s });
    }

    const runStart = this.hits[this.hits.length - RUN_MIN];
    if (runStart !== undefined && e.t - runStart <= RUN_SPAN * s + EPS && this.fire("tihaiResponse", e.t, s)) {
      let lead = CYCLE - e.pos;
      if (lead < TIHAI_MIN_LEAD) lead += CYCLE;
      out.push({ kind: "tihaiResponse", at: e.t + lead * s });
    }
    return out;
  }

  /** `nextSamTime` is part of the clock contract; no current rule needs it (tihai Sams come from hit positions). */
  tick(t: number, nextBeatTime: number, nextSamTime: number): Reaction[] {
    void nextSamTime;
    const s = this.sixteenthSec();
    if (!Number.isFinite(t) || !(s > 0)) return [];
    const out: Reaction[] = [];

    if (this.burstLen >= BURST_MIN && t - this.lastHit >= ANSWER_SILENCE * BEAT * s - EPS) {
      // The burst is consumed either way so a rate-limited answer never arrives late.
      this.burstLen = 0;
      if (this.fire("melodyAnswer", t, s)) out.push({ kind: "melodyAnswer", at: nextBeatTime });
    }

    if (t - this.lastDroneAt >= DRONE_INTERVAL) {
      this.prune(t, s);
      const level = Math.min(1, this.hits.length / DRONE_FULL);
      if (Math.abs(level - this.droneLevel) >= DRONE_STEP || (level === 0 && this.droneLevel !== 0)) {
        this.droneLevel = level;
        this.lastDroneAt = t;
        out.push({ kind: "droneSwell", level });
      }
    }
    return out;
  }

  /** Marks `kind` fired at `t` unless it already fired within the last cycle. */
  private fire(kind: EventKind, t: number, s: number): boolean {
    if (t - this.lastFired[kind] < (CYCLE - RATE_TOL) * s) return false;
    this.lastFired[kind] = t;
    return true;
  }

  private prune(t: number, s: number): void {
    const from = t - 2 * CYCLE * s;
    let i = 0;
    while (i < this.hits.length && this.hits[i]! < from) i++;
    if (i > 0) this.hits.splice(0, i);
  }
}
