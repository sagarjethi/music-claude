import { createTablaVoice } from "../instruments/synth/tabla";
import { createTanpuraVoice, type TanpuraVoice } from "../instruments/synth/tanpura";
import type { Voice } from "../instruments/voice";
import type { Template } from "../templates";
import { Mixer, type Layer } from "./mixer";
import { NoteBus, type NoteEvent } from "./noteEvents";
import { LOOKAHEAD_S, Scheduler, TICK_INTERVAL_MS } from "./scheduler";
import { TALAS, posAt } from "./tala";

const LAYERS: readonly Layer[] = ["rhythm", "drone", "melody", "player"];
/** Time constant of a layer fade, in seconds: about 95% of the way after three of these. */
const LAYER_FADE_TC = 0.03;
/** A fade-in starts this long before its time, so the stroke on that grid line sounds at full level. */
const FADE_IN_LEAD_S = 0.1;

/** Test seams: replace the sound-producing parts while keeping the engine's timing and routing. */
export interface AudioEngineDeps {
  mixer?: Mixer;
  /** Voices by voice id (the ids a template names, e.g. "tabla"). */
  voices?: Record<string, Voice>;
  drone?: TanpuraVoice;
  /** False to run no timer, so the caller drives `tick()` (fake clocks, offline rendering). Default true. */
  timer?: boolean;
}

/** Voices for a template's voice ids. Melody voices do not exist yet (Tasks 12-13), so melody layers are silent. */
function voicesFor(template: Template): Record<string, Voice> {
  const voices: Record<string, Voice> = {};
  const ids = new Set([template.layers.rhythm, ...template.instruments.map((i) => i.voice)]);
  for (const id of ids) {
    if (id === "tabla") voices[id] = createTablaVoice(template.keyHz);
  }
  return voices;
}

/**
 * Owns the audio side of a session: the mixer, the voices, the lookahead scheduler and the note bus. The grid
 * starts at `startTime`, the AudioContext time when the engine was made. The mixer is built here, before the
 * first stroke, because Chromium's limiter squashes the first ~100 ms after it is created.
 */
export class AudioEngine {
  readonly startTime: number;
  readonly mixer: Mixer;
  readonly notes = new NoteBus();

  private readonly ctx: BaseAudioContext;
  private readonly template: Template;
  private readonly voices: Record<string, Voice>;
  private readonly drone: TanpuraVoice;
  /** Whether a drone source is playing (or started for a time already handed to Web Audio). */
  private droneOn = false;
  /** Planned drone transitions, in time order, not yet handed to the voice. */
  private dronePlan: { at: number; on: boolean }[] = [];
  /** Time of the last drone transition handed to the voice; it cannot be undone, so later plans start after it. */
  private droneHandedAt = -Infinity;
  private readonly logged = new Set<string>();
  private readonly scheduler: Scheduler;
  private readonly pumps = new Set<(now: number) => void>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(ctx: BaseAudioContext, template: Template, deps: AudioEngineDeps = {}) {
    this.ctx = ctx;
    this.template = template;
    this.mixer = deps.mixer ?? new Mixer(ctx);
    this.voices = deps.voices ?? voicesFor(template);
    this.drone = deps.drone ?? createTanpuraVoice(template.keyHz);
    this.startTime = ctx.currentTime;
    this.scheduler = new Scheduler(() => this.ctx.currentTime);
    if (deps.timer ?? true) this.timer = setInterval(() => this.tick(), TICK_INTERVAL_MS);
  }

  /**
   * One scheduler tick: runs every `onTick` function, then fires the queued callbacks due within the lookahead.
   * Runs every 25 ms from the engine's timer.
   */
  tick(): void {
    const now = this.ctx.currentTime;
    for (const fn of this.pumps) {
      try {
        fn(now);
      } catch (err) {
        this.logOnce("tick function failed", err);
      }
    }
    this.applyDroneDue(now);
    this.scheduler.tick();
  }

  /** Logs the first error per key only, so a broken voice does not flood the console every beat. */
  private logOnce(key: string, err: unknown): void {
    if (this.logged.has(key)) return;
    this.logged.add(key);
    console.error(`[audio] ${key}`, err);
  }

  /**
   * Calls `fn(now)` on every tick, before queued callbacks fire, so a repeating part can queue what falls in
   * its window. Unlike a callback that queues its own successor, it survives a stalled timer (a hidden tab),
   * where the scheduler drops late callbacks. Returns the unsubscribe function.
   */
  onTick(fn: (now: number) => void): () => void {
    this.pumps.add(fn);
    return () => this.pumps.delete(fn);
  }

  get now(): number {
    return this.ctx.currentTime;
  }

  /** Queues `fn` on the lookahead scheduler; an exception is logged once and does not stop the other callbacks. */
  schedule(time: number, fn: (time: number) => void): void {
    this.scheduler.schedule(time, (t) => {
      try {
        fn(t);
      } catch (err) {
        this.logOnce("scheduled callback failed", err);
      }
    });
  }

  /**
   * Plays a stroke at `time` and announces it on the note bus. `instrument` is a template instrument id (its
   * voice is looked up) or a voice id. Backing strokes go to the rhythm bus, player strokes to the player bus.
   */
  playStroke(instrument: string, stroke: string, time: number, vel: number, meta: Partial<NoteEvent>): void {
    const voiceId = this.template.instruments.find((i) => i.id === instrument)?.voice ?? instrument;
    const voice = this.voices[voiceId];
    const source = meta.source ?? "player";
    if (!voice) {
      this.logOnce(`no voice "${voiceId}"`, new Error(`no voice for ${instrument}`));
      return;
    }
    try {
      voice.play(this.ctx, this.mixer.bus(source === "backing" ? "rhythm" : "player"), time, stroke, vel);
    } catch (err) {
      this.logOnce(`voice "${voiceId}" failed`, err);
      return;
    }
    this.notes.emitAt({
      ...meta,
      time,
      instrument,
      stroke,
      velocity: vel,
      source,
      grid: posAt(time, this.startTime, this.template.bpm, TALAS[this.template.tala]),
    });
  }

  /**
   * Fades a mixer layer in or out from `at`, replacing any automation planned for that layer from the fade's
   * start on. A fade-in starts 0.1 s before `at` (not before now), so the layer is at full level on `at`.
   * For the drone this also plans the tanpura's start or stop at `at`; planned transitions are handed to the
   * voice only once they fall within the lookahead, so a later change can still replace them, and a source is
   * never started while another plays.
   */
  setLayer(layer: string, on: boolean, at: number): void {
    if (!(LAYERS as readonly string[]).includes(layer)) throw new RangeError(`unknown layer: ${layer}`);
    const bus = this.mixer.bus(layer as Layer);
    const now = this.ctx.currentTime;
    const t = Math.max(at, now);
    const fadeAt = on ? Math.max(at - FADE_IN_LEAD_S, now) : t;
    bus.gain.cancelScheduledValues(fadeAt);
    bus.gain.setTargetAtTime(on ? 1 : 0, fadeAt, LAYER_FADE_TC);
    if (layer !== "drone") return;
    const planAt = Math.max(t, this.droneHandedAt);
    this.dronePlan = [...this.dronePlan.filter((p) => p.at < planAt), { at: planAt, on }];
    this.applyDroneDue(this.ctx.currentTime);
  }

  /** Hands the planned drone transitions due within the lookahead to the voice, skipping ones that change nothing. */
  private applyDroneDue(now: number): void {
    while (this.dronePlan.length > 0 && (this.dronePlan[0]?.at ?? Infinity) < now + LOOKAHEAD_S) {
      const { at, on } = this.dronePlan.shift()!;
      if (on === this.droneOn) continue;
      this.droneOn = on;
      this.droneHandedAt = Math.max(at, now);
      try {
        if (on) this.drone.start(this.ctx, this.mixer.bus("drone"), Math.max(at, now));
        else this.drone.stop(Math.max(at, now));
      } catch (err) {
        this.logOnce("drone failed", err);
      }
    }
  }

  dispose(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.pumps.clear();
    if (this.droneOn) this.drone.stop(this.ctx.currentTime);
    this.droneOn = false;
    this.dronePlan = [];
    this.notes.clear();
  }
}
