import { recordingUnsupportedReason, type RecordingError } from "./record/recorder";
import type { Session, SessionError } from "./session";
import { TEMPLATES, type Template } from "./templates";
import { fromMarkup, part } from "./ui/dom";
import { createFraming } from "./ui/framing";
import { isPlayable, openPreview } from "./ui/preview";
import { createRecordButton, type RecordState } from "./ui/recordButton";
import { createStartScreen } from "./ui/startScreen";
import { createWakeLock } from "./ui/wakeLock";
import "./ui/styles.css";

export interface AppOptions {
  /** Plays a body-frame fixture in place of the camera. Works in dev builds only. */
  replay?: string;
  /** Template id to preselect. */
  template?: string;
}

const JAM_SECONDS = 30;
const TOAST_MS = 6000;

/** three.js, the tracker and the sound come as their own file, so the start screen does not wait for them. */
const loadSession = () => import("./session");

/**
 * The studio: start screen, live stage, recording and preview, in `root`. One session (camera, sound, stage) exists
 * from a Start tap until a failure or destroy(), which releases everything and empties `root`.
 */
export function startApp(root: HTMLElement, opts: AppOptions = {}): { destroy(): void } {
  const app = fromMarkup(`
    <div class="at-app">
      <div class="at-frame">
        <div class="at-stage"></div>
        <div class="at-live" hidden></div>
      </div>
    </div>`);
  const frame = part(app, ".at-frame");
  const live = part(app, ".at-live");
  let current: { failed(e: SessionError): void; end(): void } | null = null;
  let destroyed = false;
  let reloadOnRetry = false;

  const start = createStartScreen({
    templates: TEMPLATES,
    selected: TEMPLATES.find((t) => t.id === opts.template) ?? TEMPLATES[0]!,
    onStart: (template) => void play(template),
  });
  frame.append(start.el);
  root.replaceChildren(app);
  // Fetched ahead of the tap. If it fails, the tap asks again and reports it.
  loadSession().catch(() => undefined);

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    current?.end();
    current = null;
    root.replaceChildren();
  };
  const debug = import.meta.env.DEV ? { notesPlayed: 0, playerNotes: 0, audioState: () => "none", destroy } : null;
  if (debug) Object.assign(window, { __airtaal: debug });

  async function play(template: Template): Promise<void> {
    if (start.el.dataset.state === "loading") return;
    // Browsers may remember that a module failed to load, so only a fresh page asks for it again.
    if (reloadOnRetry) return location.reload();
    start.showLoading();
    // In the tap itself, before any await: browsers only let audio start from a user gesture.
    let ctx: AudioContext;
    try {
      ctx = new AudioContext();
      ctx.resume().catch(() => undefined);
    } catch {
      return start.showError("audio");
    }
    let module: Awaited<ReturnType<typeof loadSession>>;
    try {
      module = await loadSession();
    } catch {
      void ctx.close();
      reloadOnRetry = true;
      if (!destroyed) start.showError("appLoad");
      return;
    }
    if (destroyed) return void ctx.close();

    const framing = createFraming();
    const session = new module.Session({
      host: part(app, ".at-stage"),
      ctx,
      template,
      openSource: async () => {
        if (import.meta.env.DEV && opts.replay) return (await import("./dev/replay")).openReplaySource(opts.replay);
        return module.openCameraSource();
      },
      onStep: start.stepDone,
      onStanding: framing.see,
      onNote(e) {
        if (e.source === "player") framing.played();
        if (!debug) return;
        debug.notesPlayed++;
        if (e.source === "player") debug.playerNotes++;
      },
      onAudioStopped: () => controls?.audioStopped(),
      onFailure: (e) => own.failed(e),
    });
    let controls: LiveControls | null = null;
    const own = {
      end() {
        controls?.destroy();
        session.destroy();
        live.hidden = true;
        live.replaceChildren();
      },
      /** The session is over, at once or, when a clip is being made or watched, once that is done. */
      failed(e: SessionError) {
        if (current !== own || controls?.holdFailure(e)) return;
        console.warn(e);
        current = null;
        own.end();
        start.showError(e.kind);
      },
    };
    current = own;
    if (debug) debug.audioState = () => ctx.state;
    try {
      await session.start();
    } catch (e) {
      return own.failed(e instanceof module.SessionError ? e : new module.SessionError("stageLoad", e));
    }
    if (current !== own) return;
    controls = createLiveControls(app, session, own.failed);
    live.replaceChildren(framing.el, controls.el);
    live.hidden = false;
    start.hide();
    // The Start button that had the focus is gone.
    controls.el.querySelector<HTMLButtonElement>("button:not([hidden])")?.focus();
  }

  return { destroy };
}

interface LiveControls {
  el: HTMLElement;
  audioStopped(): void;
  /** Keeps `e` until the clip being made or watched is done with; false when there is none. */
  holdFailure(e: SessionError): boolean;
  destroy(): void;
}

/** Everything over the running stage: the record button with the clip it makes, the sound gate and short messages. */
function createLiveControls(app: HTMLElement, session: Session, fail: (e: SessionError) => void): LiveControls {
  const el = fromMarkup(`
    <div class="at-controls">
      <p class="at-toast" role="alert" hidden></p>
      <button type="button" class="at-gate" hidden><span>Tap to continue</span></button>
    </div>`);
  const toast = part(el, ".at-toast");
  const gate = part<HTMLButtonElement>(el, ".at-gate");
  const ended = new AbortController();
  const awake = createWakeLock();
  const recorder = session.recorder;
  const unsupported = recordingUnsupportedReason() ?? (recorder ? null : "This browser cannot record the sound.");

  let state: RecordState["type"] | "preview" = "idle";
  let countdown: AbortController | null = null;
  let preview: { close(): void } | null = null;
  let heldFailure: SessionError | null = null;
  let toastTimer = 0;

  const button = createRecordButton(() => {
    if (state === "idle") void count();
    else if (state === "countdown") cancelCountdown();
    else if (state === "recording") stop();
  });
  el.prepend(button.el);
  const set = (next: RecordState) => {
    state = next.type;
    button.set(next);
  };
  set(unsupported ? { type: "unsupported", reason: unsupported } : { type: "idle" });

  const say = (text: string) => {
    clearTimeout(toastTimer);
    toast.textContent = text;
    toast.hidden = false;
    toastTimer = window.setTimeout(() => void (toast.hidden = true), TOAST_MS);
  };

  /** Gets the sound going, or puts up the gate: some browsers only let it start again from a tap. */
  async function ensureAudio(): Promise<boolean> {
    if (document.hidden) return false;
    const running = await session.resumeAudio();
    if (ended.signal.aborted || state === "preview") return false;
    // The tab may have been left while waiting; coming back tries again. While a clip is made nothing may cover the
    // dock, and the gate goes up after it, in backToLive.
    if (running) gate.hidden = true;
    else if (!document.hidden && state !== "recording" && state !== "saving") gate.hidden = false;
    return running;
  }

  gate.onclick = () => void ensureAudio();

  async function count(): Promise<void> {
    const own = (countdown = new AbortController());
    const signal = own.signal;
    set({ type: "countdown", beat: null });
    let ready = await ensureAudio();
    if (signal.aborted) return;
    if (ready) {
      await wait(session.untilBeatMs, signal);
      for (const beat of [3, 2, 1] as const) {
        if (signal.aborted) return;
        set({ type: "countdown", beat });
        await wait(session.beatMs, signal);
      }
      if (signal.aborted) return;
      // A recording of a suspended context has no sound, or no content at all.
      ready = await ensureAudio();
      if (signal.aborted) return;
    }
    countdown = null;
    if (ready) record();
    else set({ type: "idle" });
  }

  function cancelCountdown(): void {
    countdown?.abort();
    countdown = null;
    if (state === "countdown") set({ type: "idle" });
  }

  function record(): void {
    try {
      recorder!.start({
        maxSeconds: JAM_SECONDS,
        onTick(secondsLeft) {
          if (state === "recording") showTime(secondsLeft ?? 0);
        },
        onStop: (clip) => showClip(clip),
        onError: (e) => void recordingFailed(e),
      });
    } catch (e) {
      console.warn(e);
      set({ type: "idle" });
      say("The recording could not start. Try again.");
      return;
    }
    showTime(JAM_SECONDS);
  }

  function showTime(secondsLeft: number): void {
    set({ type: "recording", secondsLeft, of: JAM_SECONDS });
    session.setRecording(secondsLeft);
  }

  function stop(): void {
    set({ type: "saving" });
    // The clip arrives in onStop or onError, as it does when the time runs out.
    recorder!.stop().catch(() => undefined);
  }

  async function recordingFailed(e: RecordingError): Promise<void> {
    if (ended.signal.aborted) return;
    console.warn(e);
    set({ type: "saving" });
    const playable = e.partial !== null && (await isPlayable(e.partial));
    if (ended.signal.aborted) return;
    if (playable) return showClip(e.partial!, "The recording stopped early. This is the part that was saved.");
    say("The recording failed and nothing was saved. Try again.");
    backToLive();
  }

  function showClip(clip: Blob, note?: string): void {
    if (ended.signal.aborted) return;
    set({ type: "idle" });
    state = "preview";
    session.setRecording(null);
    session.pause();
    awake.release();
    gate.hidden = true;
    preview = openPreview(app, { clip, ...(note ? { note } : {}), onRetake: backToLive });
  }

  function backToLive(): void {
    preview = null;
    set({ type: "idle" });
    session.setRecording(null);
    if (heldFailure) return fail(takeFailure()!);
    awake.hold();
    // Coming back to the tab starts the sound again.
    if (!document.hidden) void session.resume().then(() => ensureAudio());
  }

  function takeFailure(): SessionError | null {
    const e = heldFailure;
    heldFailure = null;
    return e;
  }

  /** The stage or the sound cannot go on for now: a countdown is called off, and a clip ends here, not in a freeze. */
  function interrupted(): void {
    cancelCountdown();
    if (state === "recording") stop();
  }

  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) {
        interrupted();
        session.suspendAudio();
        return;
      }
      session.wakePicture();
      if (state !== "preview") void ensureAudio();
    },
    { signal: ended.signal },
  );
  awake.hold();
  // The tab may have been left while the stage was loading.
  if (document.hidden) session.suspendAudio();
  else void ensureAudio();

  return {
    el,
    audioStopped() {
      interrupted();
      if (state !== "preview") void ensureAudio();
    },
    holdFailure(e) {
      interrupted();
      if (state !== "saving" && state !== "preview") return false;
      heldFailure ??= e;
      return true;
    },
    destroy() {
      ended.abort();
      awake.release();
      countdown?.abort();
      clearTimeout(toastTimer);
      preview?.close();
    },
  };
}

/** Resolves after `ms`, or at once when `signal` aborts. */
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    if (signal.aborted) return done();
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), done()), { once: true });
  });
}
