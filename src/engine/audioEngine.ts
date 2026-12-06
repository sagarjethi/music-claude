import { createTablaVoice } from "../instruments/synth/tabla";
import { createTanpuraVoice, type TanpuraVoice } from "../instruments/synth/tanpura";
import type { Voice } from "../instruments/voice";
import type { Template } from "../templates";
import { Mixer, type Layer } from "./mixer";
import { NoteBus, type NoteEvent } from "./noteEvents";
import { Scheduler, TICK_INTERVAL_MS } from "./scheduler";
import { TALAS, posAt } from "./tala";

const LAYERS: readonly Layer[] = ["rhythm", "drone", "melody", "player"];
/** Time constant of a layer fade, in seconds: about 95% of the way after three of these. */
const LAYER_FADE_TC = 0.03;

/** Test seams: replace the sound-producing parts while keeping the engine's timing and routing. */
export interface AudioEngineDeps {
  mixer?: Mixer;
  /** Voices by voice id (the ids a template names, e.g. "tabla"). */
  voices?: Record<string, Voice>;
  drone?: TanpuraVoice;
  /** False to run no timer, so the caller drives `tick()` (fake clocks, offline rendering). Default true. */
  timer?: boolean;
}

const logged = new Set<string>();
/** Logs the first error per key only, so a broken voice does not flood the console every beat. */
function logOnce(key: string, err: unknown): void {
  if (logged.has(key)) return;
  logged.add(key);
  console.error(`[audio] ${key}`, err);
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
  private droneOn = false;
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
        logOnce("tick function failed", err);
      }
    }
    this.scheduler.tick();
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
        logOnce("scheduled callback failed", err);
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
      logOnce(`no voice "${voiceId}"`, new Error(`no voice for ${instrument}`));
      return;
    }
    try {
      voice.play(this.ctx, this.mixer.bus(source === "backing" ? "rhythm" : "player"), time, stroke, vel);
    } catch (err) {
      logOnce(`voice "${voiceId}" failed`, err);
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

  /** Fades a mixer layer in or out from `at`. Turning the drone on starts the tanpura; turning it off stops it. */
  setLayer(layer: string, on: boolean, at: number): void {
    if (!(LAYERS as readonly string[]).includes(layer)) throw new RangeError(`unknown layer: ${layer}`);
    const bus = this.mixer.bus(layer as Layer);
    const t = Math.max(at, this.ctx.currentTime);
    bus.gain.cancelScheduledValues(t);
    bus.gain.setTargetAtTime(on ? 1 : 0, t, LAYER_FADE_TC);
    if (layer !== "drone" || on === this.droneOn) return;
    this.droneOn = on;
    try {
      if (on) this.drone.start(this.ctx, bus, t);
      else this.drone.stop(t);
    } catch (err) {
      logOnce("drone failed", err);
    }
  }

  dispose(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.pumps.clear();
    if (this.droneOn) this.drone.stop(this.ctx.currentTime);
    this.droneOn = false;
    this.notes.clear();
  }
}
