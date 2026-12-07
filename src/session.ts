import { CameraError, openCamera } from "./camera/camera";
import { AudioEngine } from "./engine/audioEngine";
import type { NoteEvent } from "./engine/noteEvents";
import { TALAS, posAt } from "./engine/tala";
import { GestureEngine } from "./gestures/detectors";
import { DEFAULT_STAGE, HipLine, computeLayout, type Layout, type StageView } from "./layout/stageLayout";
import { standingOf, type Standing } from "./layout/standing";
import { JamMode } from "./modes/jam";
import { Recorder } from "./record/recorder";
import { Stage, type HudState } from "./render/stage";
import type { Template } from "./templates";
import type { BodyFrame } from "./tracking/bodyFrame";
import { createMediaPipeTracker } from "./tracking/tracker";

/** What a start waits for. The camera and the stage load side by side, the tracking once the camera is open. */
export type StartStep = "camera" | "tracking" | "stage";

export type SessionFailure =
  | "denied"
  | "notFound"
  | "busy"
  | "camera"
  | "webgl"
  | "stageLoad"
  | "trackingLoad"
  /** These end a session that was already running. */
  | "trackingLost"
  | "cameraLost"
  | "pictureLost";

export class SessionError extends Error {
  readonly kind: SessionFailure;
  constructor(kind: SessionFailure, cause?: unknown) {
    super(`${kind}: ${cause instanceof Error ? cause.message : String(cause ?? "")}`, { cause });
    this.name = "SessionError";
    this.kind = kind;
  }
}

/** The player: a picture of them and the body tracked in it. The camera in the product, a recording in tests. */
export interface BodySource {
  readonly picture: HTMLVideoElement | HTMLCanvasElement;
  /** The picture's width / height now. A phone that is turned changes it. */
  aspect(): number;
  /** Starts tracking, or starts it again after stop(). `onError` is called when the source gives up for good. */
  start(onFrame: (f: BodyFrame) => void, onError: (e: SessionError) => void): Promise<void>;
  /** Gets the picture moving again if the browser paused it, as some do when the tab is left. */
  wake(): void;
  /** Stops tracking; the picture stays. */
  stop(): void;
  /** Stops tracking and lets go of the camera. */
  close(): void;
}

export async function openCameraSource(): Promise<BodySource> {
  const { video, stream } = await openCamera();
  const tracker = createMediaPipeTracker();
  let lost: ((e: SessionError) => void) | undefined;
  // Unplugged, or taken back in the browser's own controls. Our own stop() does not fire this.
  for (const track of stream.getTracks()) track.addEventListener("ended", () => lost?.(new SessionError("cameraLost")));
  return {
    picture: video,
    aspect: () => video.videoWidth / video.videoHeight,
    start: (onFrame, onError) => {
      lost = onError;
      return tracker.start(video, onFrame, (e) => onError(new SessionError("trackingLost", e)));
    },
    wake() {
      if (video.paused) video.play().catch(() => undefined);
    },
    stop: () => tracker.stop(),
    close() {
      lost = undefined;
      tracker.stop();
      for (const track of stream.getTracks()) track.stop();
      video.srcObject = null;
    },
  };
}

export interface SessionOptions {
  /** The stage's canvas goes in here. */
  host: HTMLElement;
  /** Made in the user's tap, which is what lets it sound. The session owns it from here on and closes it. */
  ctx: AudioContext;
  template: Template;
  openSource: () => Promise<BodySource>;
  onStep: (done: StartStep) => void;
  /** Called for every tracked frame, with where the player stands in it. `t` is the frame's time in ms. */
  onStanding: (t: number, standing: Standing | null) => void;
  onNote: (e: NoteEvent) => void;
  /** The audio stopped without being asked to, as when a call comes in on a phone. */
  onAudioStopped: () => void;
  /** The session cannot go on, though nothing start() waits for failed. Most often long after the start. */
  onFailure: (e: SessionError) => void;
}

const NOBODY: BodyFrame = { t: 0, present: false, wrists: {}, hands: {} };
/** iOS leaves resume() pending for as long as a call or another app holds the audio. */
const RESUME_TIMEOUT_MS = 1000;

/**
 * One jam, from the Start tap to destroy(): the camera, the tracker, the gestures, the jam, the sound and the stage,
 * wired together. Whatever happened to start(), destroy() releases all of it.
 */
export class Session {
  private readonly opts: SessionOptions;
  private readonly beatS: number;
  /** One object for the whole session, shared with Jam mode, so a change of aspect reaches its hit tests. */
  private readonly view: StageView = { ...DEFAULT_STAGE };
  private readonly gestures = new GestureEngine();
  private readonly hips = new HipLine();
  private hud: HudState = { mode: "jam", intensity: 1, recording: null };
  private source: BodySource | null = null;
  private stage: Stage | null = null;
  private engine: AudioEngine | null = null;
  private jam: JamMode | null = null;
  private recorderRef: Recorder | null = null;
  private frame: BodyFrame = NOBODY;
  private layout: Layout = {};
  private raf = 0;
  private audioWanted = true;
  private running = false;
  private destroyed = false;

  constructor(opts: SessionOptions) {
    this.opts = opts;
    this.beatS = 60 / opts.template.bpm;
    opts.ctx.addEventListener("statechange", this.onAudioState);
  }

  /** Resolves when the player can play. Rejects with a SessionError; the caller then calls destroy(). */
  async start(): Promise<void> {
    if (!hasWebGl2()) throw new SessionError("webgl");
    const [stage, source] = await Promise.all([this.loadStage(), this.openSource()]);
    if (this.destroyed) return;
    const { ctx, template } = this.opts;
    const engine = new AudioEngine(ctx, template);
    this.engine = engine;
    this.followAspect(stage, source);
    this.jam = new JamMode(engine, template, () => this.layout, this.view);
    engine.notes.on((e) => {
      stage.onNote(e);
      this.opts.onNote(e);
    });
    const tap = engine.mixer.recordTap;
    this.recorderRef = tap && new Recorder(stage.canvas, tap.stream);
    stage.setVideo(source.picture);
    stage.setHud(this.hud);
    stage.canvas.addEventListener("webglcontextlost", this.onPictureLost);
    this.running = true;
    this.draw();
  }

  /** Null when this browser gives no audio to record. */
  get recorder(): Recorder | null {
    return this.recorderRef;
  }

  get beatMs(): number {
    return this.beatS * 1000;
  }

  /** Milliseconds until the next beat of the tala. */
  get untilBeatMs(): number {
    const since = this.opts.ctx.currentTime - (this.engine?.startTime ?? 0);
    return (this.beatS - (since % this.beatS)) * 1000;
  }

  setRecording(secondsLeft: number | null): void {
    this.setHud({ recording: secondsLeft === null ? null : { secondsLeft } });
  }

  /** Tries to get the sound going; false when the browser does not let it. Best called from a tap. */
  async resumeAudio(): Promise<boolean> {
    const { ctx } = this.opts;
    this.audioWanted = true;
    if (ctx.state !== "running" && ctx.state !== "closed") {
      const timeout = new Promise<void>((done) => setTimeout(done, RESUME_TIMEOUT_MS));
      await Promise.race([ctx.resume().catch(() => undefined), timeout]);
    }
    return ctx.state === "running";
  }

  /** Silence, with the beat standing still, until resumeAudio(). */
  suspendAudio(): void {
    this.audioWanted = false;
    if (this.opts.ctx.state !== "closed") void this.opts.ctx.suspend().catch(() => undefined);
  }

  /** Call when the page is visible again. */
  wakePicture(): void {
    this.source?.wake();
  }

  /** Freezes the stage, the sound and the tracking, as while a clip is being watched. */
  pause(): void {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.source?.stop();
    this.suspendAudio();
  }

  /** Goes on after pause(); false when the sound does not come back. Best called from a tap. */
  resume(): Promise<boolean> {
    const audio = this.resumeAudio();
    if (!this.running && !this.destroyed && this.source) {
      this.running = true;
      this.source.start(this.onBody, this.onSourceError).catch((e: unknown) => this.onSourceError(new SessionError("trackingLost", e)));
      this.draw();
    }
    return audio;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.running = false;
    this.audioWanted = false;
    cancelAnimationFrame(this.raf);
    this.source?.close();
    // Rejects when nothing is being recorded; a clip still running ends here and goes nowhere.
    this.recorderRef?.stop().catch(() => undefined);
    this.jam?.stop();
    this.engine?.dispose();
    this.stage?.canvas.removeEventListener("webglcontextlost", this.onPictureLost);
    this.stage?.destroy();
    this.opts.ctx.removeEventListener("statechange", this.onAudioState);
    if (this.opts.ctx.state !== "closed") void this.opts.ctx.close().catch(() => undefined);
  }

  private async loadStage(): Promise<Stage> {
    try {
      const stage = await Stage.create(this.opts.host, { width: 1080, height: 1920 });
      this.stage = stage;
      if (this.destroyed) stage.destroy();
      else await stage.setTemplate(this.opts.template);
      this.step("stage");
      return stage;
    } catch (e) {
      throw new SessionError("stageLoad", e);
    }
  }

  private async openSource(): Promise<BodySource> {
    let source: BodySource;
    try {
      source = await this.opts.openSource();
    } catch (e) {
      throw new SessionError(e instanceof CameraError && e.kind !== "other" ? e.kind : "camera", e);
    }
    this.source = source;
    if (this.destroyed) {
      source.close();
      return source;
    }
    this.step("camera");
    try {
      await source.start(this.onBody, this.onSourceError);
    } catch (e) {
      throw new SessionError("trackingLoad", e);
    }
    this.step("tracking");
    return source;
  }

  private step(done: StartStep): void {
    if (!this.destroyed) this.opts.onStep(done);
  }

  private readonly onSourceError = (e: SessionError): void => {
    if (!this.destroyed) this.opts.onFailure(e);
  };

  private readonly onPictureLost = (): void => this.opts.onFailure(new SessionError("pictureLost"));

  private readonly onAudioState = (): void => {
    const running = this.opts.ctx.state === "running";
    if (this.audioWanted && !running) this.opts.onAudioStopped();
    // A start still under way when suspend() was called can win over it.
    else if (!this.audioWanted && running) this.suspendAudio();
  };

  private readonly onBody = (f: BodyFrame): void => {
    const { stage, source, jam } = this;
    if (!this.running || !stage || !source || !jam) return;
    this.followAspect(stage, source);
    this.frame = f;
    this.layout = computeLayout(this.hips.update(f, stage.view), this.opts.template, this.layout, stage.view);
    for (const intent of this.gestures.update(f)) {
      if (intent.type === "intensity") this.setHud({ intensity: intent.level });
      jam.handle(intent, this.opts.ctx.currentTime);
    }
    this.opts.onStanding(f.t, standingOf(f, this.layout, this.opts.template, stage.view));
  };

  private followAspect(stage: Stage, source: BodySource): void {
    const aspect = source.aspect();
    if (!(aspect > 0) || !Number.isFinite(aspect) || (aspect === stage.view.videoAspect && aspect === this.view.videoAspect)) return;
    this.view.videoAspect = aspect;
    stage.setView(this.view);
  }

  private setHud(change: Partial<HudState>): void {
    this.hud = { ...this.hud, ...change };
    this.stage?.setHud(this.hud);
  }

  private readonly draw = (): void => {
    const { stage, engine } = this;
    if (!this.running || !stage || !engine) return;
    this.raf = requestAnimationFrame(this.draw);
    const { ctx, template } = this.opts;
    const now = ctx.currentTime;
    engine.notes.flush(now);
    stage.update(this.frame, this.layout, posAt(now, engine.startTime, template.bpm, TALAS[template.tala]), now);
  };
}

function hasWebGl2(): boolean {
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return !!gl;
}
