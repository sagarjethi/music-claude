import type { AudioEngine } from "../engine/audioEngine";
import { LOOKAHEAD_S } from "../engine/scheduler";
import { TALAS, nextSamTime, nextSixteenthTime, nextVibhagTime, posAt, sixteenthDur, type Tala } from "../engine/tala";
import type { Intent } from "../gestures/intents";
import { TIRAKITA, bolToStrokes, type Bol } from "../instruments/bols";
import { DEFAULT_STAGE, hitTest, toStage, type Layout, type StageView } from "../layout/stageLayout";
import type { Template } from "../templates";

type Level = 0 | 1 | 2 | 3;

/** The softest strike still sounds clearly; strength scales the rest of the range. */
const MIN_VELOCITY = 0.3;
const BACKING_VELOCITY = 0.7;
const SAM_VELOCITY = 0.85;
/** Strikes needed within STRIKE_WINDOW_S to start the backing without a nod. */
const STRIKES_TO_START = 4;
const STRIKE_WINDOW_S = 4;
/**
 * The tihai, one bol per sixteenth: Dha - - Dha - - Dha, a phrase played three times so the last Dha lands on
 * Sam. Templates do not carry a tihai yet, so Jam mode uses this one for every template.
 */
const TIHAI: readonly Bol[] = ["Dha", "-", "-", "Dha", "-", "-", "Dha"];
/** A tihai asked for with fewer beats than this before the next Sam lands on the Sam after. */
const TIHAI_MIN_BEATS = 2;
/** Half a sixteenth at any sane tempo: absorbs float error when comparing grid times. */
const EPS = 1e-6;

/** A value that changes at given times, so a decision taken now can apply at a later grid line. */
class Timeline<T> {
  private readonly changes: { at: number; value: T }[];

  constructor(initial: T) {
    this.changes = [{ at: -Infinity, value: initial }];
  }

  /** From `at` on the value is `value`; any change already planned at or after `at` is dropped. */
  set(at: number, value: T): void {
    while (this.changes.length > 1 && (this.changes[this.changes.length - 1]?.at ?? -Infinity) >= at - EPS) {
      this.changes.pop();
    }
    this.changes.push({ at, value });
  }

  /** Times of the planned changes after `t`. */
  changesAfter(t: number): number[] {
    return this.changes.filter((c) => c.at > t + EPS).map((c) => c.at);
  }

  valueAt(t: number): T {
    let v = this.changes[0]!.value;
    for (const c of this.changes) if (c.at <= t + EPS) v = c.value;
    return v;
  }
}

/**
 * Jam mode: the player's strikes are quantized to the next sixteenth of the tala grid and played on the
 * instrument zone they hit, over a backing theka that starts on Sam once the player nods or plays four strikes
 * within 4 s. The tanpura drone starts when the person appears and keeps playing alone while the backing is off.
 *
 * The theka is queued about one beat ahead from the engine's tick. Grid lines within the scheduler's lookahead
 * are already committed to Web Audio, so every decision that waits for a grid line (intensity, spread, stop,
 * resume, tihai, starting the backing) targets the first one strictly after now + LOOKAHEAD_S.
 */
export class JamMode {
  private readonly tala: Tala;
  private readonly beatDur: number;
  private readonly level = new Timeline<Level>(1);
  private readonly theka = new Timeline<boolean>(false);
  /** False from the beat after a stop gesture until the Sam after resume. */
  private readonly backingActive = new Timeline<boolean>(true);
  /** False from the beat after a stop gesture until resume. */
  private readonly droneActive = new Timeline<boolean>(true);
  /** True once the person has appeared (a presence, nod or strike intent). */
  private readonly droneStarted = new Timeline<boolean>(false);
  /** Assumed until told otherwise: nothing sounds before a presence, nod or strike intent, which all need a person. */
  private readonly present = new Timeline<boolean>(true);
  private readonly spread = new Timeline<boolean>(false);
  /** The pending or last tihai: [from, sam] during which it replaces the theka. */
  private tihaiSpan: { from: number; sam: number } | null = null;
  /** Set by the stop gesture: strikes are ignored until resume. */
  private stopped = false;
  private disposed = false;
  private recentStrikes: number[] = [];
  private started = false;
  /** Bumped by stop() so beats already queued on the scheduler do nothing. */
  private generation = 0;
  /** Grid index of the next theka beat to queue. */
  private nextBeatIndex = 0;
  private readonly unsubscribeTick: () => void;

  constructor(
    private readonly engine: AudioEngine,
    private readonly template: Template,
    private readonly layoutRef: () => Layout,
    private readonly view: StageView = DEFAULT_STAGE,
  ) {
    this.tala = TALAS[template.tala];
    this.beatDur = 60 / template.bpm;
    this.unsubscribeTick = engine.onTick((now) => this.queueBeats(now));
  }

  /** Reacts to one intent. `now` is the AudioContext time; quantizing uses it, not the intent's own timestamp. */
  handle(i: Intent, now: number): void {
    if (this.disposed) return;
    const committed = now + LOOKAHEAD_S;
    switch (i.type) {
      case "strike":
        this.strike(i, now);
        break;
      case "nod":
        this.appear(now);
        this.startBacking(now);
        break;
      case "intensity":
        this.level.set(nextVibhagTime(committed, this.engine.startTime, this.template.bpm, this.tala), i.level);
        break;
      case "spread": {
        const sam = this.nextSam(committed);
        this.spread.set(sam, i.on);
        this.applyLayers(sam);
        break;
      }
      case "tihai":
        this.tihai(now);
        break;
      case "stop": {
        if (this.stopped) break;
        this.stopped = true;
        const beat = this.nextBeat(committed);
        this.backingActive.set(beat, false);
        this.droneActive.set(beat, false);
        this.applyLayers(beat);
        break;
      }
      case "resume": {
        if (!this.stopped) break;
        this.stopped = false;
        this.droneActive.set(now, true);
        this.backingActive.set(this.nextSam(committed), true);
        this.applyLayers(now);
        break;
      }
      case "presence":
        if (i.present) {
          this.appear(now);
          const sam = this.nextSam(committed);
          this.present.set(sam, true);
          this.applyLayers(now);
        } else {
          // From the first beat not yet committed, so a committed beat is heard whole.
          const beat = this.nextBeat(committed);
          this.present.set(beat, false);
          this.applyLayers(beat);
        }
        break;
    }
  }

  /** Ends Jam mode: the backing stops queuing beats and every layer fades out now. */
  stop(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation++;
    this.unsubscribeTick();
    const now = this.engine.now;
    for (const layer of ["rhythm", "melody", "drone"]) this.engine.setLayer(layer, false, now);
  }

  private strike(i: Extract<Intent, { type: "strike" }>, now: number): void {
    if (this.stopped) return;
    this.appear(now);
    const hit = hitTest(toStage(i.at, this.view), this.layoutRef(), this.template);
    if (!hit) return;
    // A closed hand on the dayan rim is a damped slap.
    const stroke = hit.instrument === "dayan" && hit.zone.stroke === "na" && !i.open ? "te" : hit.zone.stroke;
    const time = nextSixteenthTime(now, this.engine.startTime, this.template.bpm);
    const velocity = MIN_VELOCITY + (1 - MIN_VELOCITY) * Math.min(1, Math.max(0, i.strength));
    this.engine.playStroke(hit.instrument, stroke, time, velocity, { source: "player", zoneId: hit.zone.id });

    this.recentStrikes = [...this.recentStrikes.filter((t) => t > now - STRIKE_WINDOW_S), now];
    if (this.recentStrikes.length >= STRIKES_TO_START) this.startBacking(now);
  }

  /** The person is evidently here: the drone starts now if it has not yet. */
  private appear(now: number): void {
    if (this.droneStarted.valueAt(now)) return;
    this.droneStarted.set(now, true);
    this.applyLayers(now);
  }

  private startBacking(now: number): void {
    if (this.started) return;
    this.started = true;
    const sam = this.nextSam(now + LOOKAHEAD_S);
    this.theka.set(sam, true);
    this.applyLayers(sam);
    this.nextBeatIndex = Math.round((sam - this.engine.startTime) / this.beatDur);
  }

  /**
   * Queues the theka beats that start within one beat of `now`, so at most about one beat is ever queued.
   * Beats already in the past (after a stalled timer) are skipped rather than played late.
   */
  private queueBeats(now: number): void {
    if (!this.started) return;
    const start = this.engine.startTime;
    const firstFuture = Math.ceil((now - start) / this.beatDur - EPS);
    let n = Math.max(this.nextBeatIndex, firstFuture);
    const generation = this.generation;
    for (; start + n * this.beatDur < now + this.beatDur; n++) {
      this.engine.schedule(start + n * this.beatDur, (time) => {
        if (generation === this.generation && this.thekaPlays(time)) this.playBeat(time);
      });
    }
    this.nextBeatIndex = n;
  }

  /** Whether backing strokes (theka or tihai) may sound at `t`. */
  private backingAudible(t: number): boolean {
    return this.backingActive.valueAt(t) && this.present.valueAt(t);
  }

  private thekaPlays(t: number): boolean {
    const w = this.tihaiSpan;
    const inTihai = w !== null && t > w.from - this.beatDur + EPS && t <= w.sam + EPS;
    return this.theka.valueAt(t) && this.backingAudible(t) && !inTihai;
  }

  /**
   * Sets each layer for the state from `at`, then again at every change already planned after it, because
   * setting a layer cancels its later automation. The drone runs once the person has appeared, unless stopped.
   */
  private applyLayers(at: number): void {
    const timelines = [this.backingActive, this.droneActive, this.droneStarted, this.present, this.spread];
    const later = timelines.flatMap((tl) => tl.changesAfter(at));
    for (const t of [at, ...new Set(later)].sort((a, b) => a - b)) {
      const backing = this.backingAudible(t);
      this.engine.setLayer("rhythm", backing, t);
      this.engine.setLayer("melody", backing && this.spread.valueAt(t), t);
      this.engine.setLayer("drone", this.droneActive.valueAt(t) && this.droneStarted.valueAt(t), t);
    }
  }

  private tihai(now: number): void {
    if (this.stopped || (this.tihaiSpan !== null && this.tihaiSpan.sam > now)) return;
    const next = this.nextSam(now + LOOKAHEAD_S);
    const sam = (next - now) / this.beatDur < TIHAI_MIN_BEATS ? this.nextSam(next) : next;
    const d = sixteenthDur(this.template.bpm);
    const from = sam - (TIHAI.length - 1) * d;
    this.tihaiSpan = { from, sam };
    const voice = this.template.layers.rhythm;
    TIHAI.forEach((bol, k) => {
      if (bol === "-") return;
      const generation = this.generation;
      this.engine.schedule(from + k * d, (time) => {
        if (generation !== this.generation || !this.backingAudible(time)) return;
        const velocity = k === TIHAI.length - 1 ? 1 : SAM_VELOCITY;
        for (const stroke of bolToStrokes(bol)) this.engine.playStroke(voice, stroke, time, velocity, { source: "backing", bol });
      });
    });
  }

  private playBeat(time: number): void {
    const { beat } = posAt(time + EPS, this.engine.startTime, this.template.bpm, this.tala);
    const bol = this.bolAt(this.template.patterns[this.level.valueAt(time)], beat);
    const velocity = beat === 0 ? SAM_VELOCITY : BACKING_VELOCITY;
    const voice = this.template.layers.rhythm;
    if (bol === "Tirakita") {
      const d = sixteenthDur(this.template.bpm);
      TIRAKITA.forEach((stroke, k) => {
        this.engine.playStroke(voice, stroke, time + k * d, velocity, { source: "backing", bol });
      });
      return;
    }
    for (const stroke of bolToStrokes(bol)) this.engine.playStroke(voice, stroke, time, velocity, { source: "backing", bol });
  }

  /** The pattern's bol for tala beat `beat`; patterns list one row of bols per vibhag. */
  private bolAt(pattern: Bol[][], beat: number): Bol {
    let first = 0;
    for (const [v, len] of this.tala.vibhags.entries()) {
      if (beat < first + len) return pattern[v]?.[beat - first] ?? "-";
      first += len;
    }
    return "-";
  }

  /** Next beat boundary strictly after `t`. */
  private nextBeat(t: number): number {
    const start = this.engine.startTime;
    if (t < start) return start;
    return start + (Math.floor((t - start) / this.beatDur + EPS) + 1) * this.beatDur;
  }

  private nextSam(t: number): number {
    return nextSamTime(t, this.engine.startTime, this.template.bpm, this.tala);
  }
}
