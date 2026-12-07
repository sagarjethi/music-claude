/** Most shareable first: H.264 + AAC in MP4 plays everywhere, WebM is the fallback. */
const MIME_TYPES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  // For Safari versions that record MP4 but reject the explicit codec string above.
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
] as const;

/** The best clip format `isSupported` accepts, or null when there is none. */
export function pickMimeType(isSupported: (m: string) => boolean): string | null {
  return MIME_TYPES.find(isSupported) ?? null;
}

/** One line to show in place of the record button, or null when this browser can record. */
export function recordingUnsupportedReason(): string | null {
  if (typeof MediaRecorder === "undefined") return "This browser cannot record video.";
  if (typeof HTMLCanvasElement === "undefined" || !("captureStream" in HTMLCanvasElement.prototype)) {
    return "This browser cannot record the stage.";
  }
  if (!pickMimeType((m) => MediaRecorder.isTypeSupported(m))) return "This browser has no video format to record in.";
  return null;
}

const FPS = 30;
/** Asks for encoded data this often, so a failure loses only the last piece. Chrome hands MP4 over in longer ones. */
const TIMESLICE_MS = 1000;
const VIDEO_BITS_PER_SECOND = 8_000_000;
const AUDIO_BITS_PER_SECOND = 192_000;
/** How long the encoder may take to hand over the last piece after stop. */
const FINISH_TIMEOUT_MS = 10_000;

export interface RecordOptions {
  /** The recording stops itself after this long; null records until stop(). */
  maxSeconds: number | null;
  /** Called about once a second while recording, first after one second: whole seconds left, or null with no cap. */
  onTick: (secondsLeft: number | null) => void;
  /** The finished clip, however the recording ended. The same blob that stop() resolves to. */
  onStop?: (blob: Blob) => void;
  /** The recording failed, however it ended. The same error that stop() rejects with. */
  onError?: (error: RecordingError) => void;
}

/** Why a recording gave no clip. */
export class RecordingError extends Error {
  /** Everything the encoder delivered, so the end may be missing; null when that was nothing. */
  readonly partial: Blob | null;

  constructor(message: string, partial: Blob | null) {
    super(message);
    this.name = "RecordingError";
    this.partial = partial;
  }
}

interface Session {
  result: Promise<Blob>;
  settled: boolean;
  requestStop: () => void;
}

/**
 * Records the stage canvas and the mixer's record tap into one clip at a time.
 *
 * A recording ends by stop(), by the `maxSeconds` cap or by a failure. However it ends, exactly one of
 * `onStop(blob)` and `onError(error)` is called, and stop() settles with that same blob or error, also when it is
 * called afterwards. So a caller can do everything in the callbacks and use stop() only to end the clip.
 */
export class Recorder {
  private readonly canvas: HTMLCanvasElement;
  private readonly audio: MediaStream;
  private session: Session | null = null;

  constructor(canvas: HTMLCanvasElement, audio: MediaStream) {
    this.canvas = canvas;
    this.audio = audio;
  }

  static supported(): boolean {
    return recordingUnsupportedReason() === null;
  }

  /**
   * Starts a new clip. Throws when one is still being recorded or finished, or when recording cannot start.
   * The audio context behind the tap must be running: a suspended one gives an empty or near-empty clip.
   */
  start(opts: RecordOptions): void {
    const { maxSeconds } = opts;
    if (this.session && !this.session.settled) throw new Error("Recorder: already recording");
    if (maxSeconds !== null && !(maxSeconds > 0 && maxSeconds < Infinity)) {
      throw new Error(`Recorder: maxSeconds must be a positive number or null, got ${maxSeconds}`);
    }
    const unsupported = recordingUnsupportedReason();
    if (unsupported) throw new Error(unsupported);
    this.session = startSession(this.canvas, this.audio, opts);
  }

  /** Ends the recording and resolves to the clip. Calling it again gives the same clip. */
  stop(): Promise<Blob> {
    if (!this.session) return Promise.reject(new Error("Recorder: not started"));
    this.session.requestStop();
    return this.session.result;
  }
}

function startSession(canvas: HTMLCanvasElement, audio: MediaStream, opts: RecordOptions): Session {
  const mimeType = pickMimeType((m) => MediaRecorder.isTypeSupported(m))!;
  // The audio tap is shared with the next clip, so this one records clones it can stop.
  const tracks = [...canvas.captureStream(FPS).getVideoTracks(), ...audio.getAudioTracks().map((t) => t.clone())];
  const releaseTracks = () => {
    for (const track of tracks) track.stop();
  };

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(new MediaStream(tracks), {
      mimeType,
      videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
      audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
    });
    recorder.start(TIMESLICE_MS);
  } catch (error) {
    releaseTracks();
    throw error;
  }

  const chunks: Blob[] = [];
  const clip = () => new Blob(chunks, { type: mimeType.split(";")[0] });
  const { promise: result, resolve, reject } = withResolvers<Blob>();
  let finishTimer = 0;
  let failure: string | null = null;

  const settle = () => {
    if (session.settled) return;
    session.settled = true;
    stopClock();
    clearTimeout(finishTimer);
    releaseTracks();
    const blob = clip();
    if (failure === null && blob.size > 0) resolve(blob);
    else reject(new RecordingError(failure ?? "The recording is empty.", blob.size > 0 ? blob : null));
  };

  const requestStop = () => {
    if (session.settled || finishTimer) return;
    stopClock();
    finishTimer = window.setTimeout(() => {
      failure ??= "The recording did not finish.";
      settle();
    }, FINISH_TIMEOUT_MS);
    // Already inactive when the browser ended the recording itself, as after an error; its stop event is on the way.
    if (recorder.state !== "inactive") recorder.stop();
  };

  const session: Session = { result, settled: false, requestStop };
  recorder.addEventListener("dataavailable", (e) => chunks.push(e.data));
  recorder.addEventListener("stop", settle);
  recorder.addEventListener("error", (e) => {
    const cause = (e as Event & { error?: DOMException }).error;
    failure ??= `The recording failed: ${cause?.message || cause?.name || "unknown error"}`;
    // Not settled yet: the browser still delivers what the encoder holds, often most of an MP4, and then stops.
    requestStop();
  });
  const stopClock = startClock(opts, requestStop);
  void result.then(
    (blob) => opts.onStop?.(blob),
    (error: unknown) => opts.onError?.(error as RecordingError),
  );
  return session;
}

/** Promise.withResolvers, which the ES2022 target does not have. */
function withResolvers<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Ticks every second and calls `onEnd` at the cap. Aims at the start time, so late timers do not add up. */
function startClock({ maxSeconds, onTick }: RecordOptions, onEnd: () => void): () => void {
  const began = performance.now();
  const end = maxSeconds === null ? Infinity : maxSeconds * 1000;
  let timer = 0;
  const schedule = (second: number) => {
    const due = Math.min(second * 1000, end);
    timer = window.setTimeout(() => {
      const elapsed = Math.max(due, performance.now() - began);
      if (elapsed >= end) onEnd();
      else schedule(Math.floor(elapsed / 1000) + 1);
      onTick(maxSeconds === null ? null : Math.max(0, Math.round((end - elapsed) / 1000)));
    }, began + due - performance.now());
  };
  schedule(1);
  return () => clearTimeout(timer);
}
