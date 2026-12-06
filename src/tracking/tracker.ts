import type { HandLandmarkerResult, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
import { toBodyFrame, type BodyFrame } from "./bodyFrame";

export type TrackerMode = "full" | "poseOnly";

export interface Tracker {
  /** `onError` fires once if tracking gives up; a final `present: false` frame is emitted first. */
  start(video: HTMLVideoElement, onFrame: (f: BodyFrame) => void, onError?: (e: Error) => void): Promise<void>;
  stop(): void;
  readonly fps: number;
  setMode(m: TrackerMode): void;
}

export type Delegate = "GPU" | "CPU";

/** The slice of PoseLandmarker / HandLandmarker the tracker uses. */
export interface Detectors {
  pose: { detectForVideo(src: TexImageSource, timestamp: number): PoseLandmarkerResult; close(): void };
  hands: { detectForVideo(src: TexImageSource, timestamp: number): HandLandmarkerResult; close(): void };
}

export interface TrackerDeps {
  loadLandmarkers?: (delegate: Delegate) => Promise<Detectors>;
}

export type GovernorVerdict = "slow" | "fast";

const WINDOW_MS = 1000;
/** Inference slower than 20 fps worth of budget. */
const SLOW_INFER_MS = 1000 / 20;
const SLOW_HOLD_MS = 2000;
const FAST_INFER_MS = 30;
const FAST_HOLD_MS = 5000;
const MAX_FAST_HOLD_MS = 60_000;
const MAX_CONSECUTIVE_FAILURES = 30;

/**
 * Rolling fps (successful frames in the last second) plus the degrade and recover rules, judged on
 * inference time rather than callback rate so a slow camera with fast inference is not degraded.
 * Verdicts: "slow" when mean inference stays above 50 ms for 2 s, "fast" when it stays under 30 ms for 5 s.
 * Anti-flap backoff: each "slow" that follows a "fast" doubles the fast hold (5, 10, 20, 40, 60 s cap).
 */
export class FpsGovernor {
  private stamps: number[] = [];
  private samples: Array<{ t: number; ms: number }> = [];
  private judgeFrom: number | undefined;
  private slowSince: number | undefined;
  private fastSince: number | undefined;
  private fastHoldMs = FAST_HOLD_MS;
  private lastVerdict: GovernorVerdict | undefined;

  get fps(): number {
    return this.stamps.length;
  }

  /** Records a successful frame at `now` whose detection took `inferMs`. */
  tick(now: number, inferMs: number): GovernorVerdict | null {
    this.stamps.push(now);
    this.samples.push({ t: now, ms: inferMs });
    while (this.stamps.length && this.stamps[0]! <= now - WINDOW_MS) this.stamps.shift();
    while (this.samples.length && this.samples[0]!.t <= now - WINDOW_MS) this.samples.shift();
    this.judgeFrom ??= now;
    if (now - this.judgeFrom < WINDOW_MS) return null; // not a full window yet
    const mean = this.samples.reduce((s, x) => s + x.ms, 0) / this.samples.length;
    if (mean > SLOW_INFER_MS) {
      this.fastSince = undefined;
      this.slowSince ??= now;
      if (now - this.slowSince < SLOW_HOLD_MS) return null;
      if (this.lastVerdict === "fast") this.fastHoldMs = Math.min(this.fastHoldMs * 2, MAX_FAST_HOLD_MS);
      this.lastVerdict = "slow";
      return "slow";
    }
    this.slowSince = undefined;
    if (mean < FAST_INFER_MS) {
      this.fastSince ??= now;
      if (now - this.fastSince < this.fastHoldMs) return null;
      this.lastVerdict = "fast";
      return "fast";
    }
    this.fastSince = undefined;
    return null;
  }

  /** Starts judging afresh (after a mode change) while keeping the fps reading. */
  resetJudgement(): void {
    this.samples = [];
    this.judgeFrom = undefined;
    this.slowSince = undefined;
    this.fastSince = undefined;
  }

  reset(): void {
    this.stamps = [];
    this.fastHoldMs = FAST_HOLD_MS;
    this.lastVerdict = undefined;
    this.resetJudgement();
  }
}

/** Creates two closable resources together; if either fails, closes the one that succeeded. */
export async function createPair<A extends { close(): void }, B extends { close(): void }>(
  makeA: () => Promise<A>,
  makeB: () => Promise<B>,
): Promise<[A, B]> {
  const [a, b] = await Promise.allSettled([makeA(), makeB()]);
  if (a.status === "fulfilled" && b.status === "fulfilled") return [a.value, b.value];
  if (a.status === "fulfilled") a.value.close();
  if (b.status === "fulfilled") b.value.close();
  throw a.status === "rejected" ? a.reason : (b as PromiseRejectedResult).reason;
}

async function createLandmarkers(delegate: Delegate): Promise<Detectors> {
  const { FilesetResolver, HandLandmarker, PoseLandmarker } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
  const [pose, hands] = await createPair(
    () =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: "/mediapipe/pose_landmarker_lite.task", delegate },
        runningMode: "VIDEO",
        numPoses: 1,
      }),
    () =>
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: "/mediapipe/hand_landmarker.task", delegate },
        runningMode: "VIDEO",
        numHands: 2,
      }),
  );
  return { pose, hands };
}

/**
 * Landmarkers are loaded once per page and delegate and shared, so only one tracker may run at a time
 * (VIDEO-mode landmarkers need strictly increasing timestamps from a single stream).
 * Closing either detector evicts the cache entry so a later load creates fresh ones.
 */
const shared = new Map<Delegate, Promise<Detectors>>();
function loadShared(delegate: Delegate): Promise<Detectors> {
  const cached = shared.get(delegate);
  if (cached) return cached;
  const evict = () => {
    if (shared.get(delegate) === loading) shared.delete(delegate);
  };
  const loading: Promise<Detectors> = createLandmarkers(delegate).then((d) => ({
    pose: { detectForVideo: (s, t) => d.pose.detectForVideo(s, t), close: () => (evict(), d.pose.close()) },
    hands: { detectForVideo: (s, t) => d.hands.detectForVideo(s, t), close: () => (evict(), d.hands.close()) },
  }));
  shared.set(delegate, loading);
  loading.catch(evict); // allow a retry after a failed load
  return loading;
}

const toError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

export function createMediaPipeTracker(deps: TrackerDeps = {}): Tracker {
  const load = deps.loadLandmarkers ?? loadShared;
  const governor = new FpsGovernor();
  let mode: TrackerMode = "full";
  let stopLoop: (() => void) | undefined;
  let half: HTMLCanvasElement | undefined;
  let generation = 0;

  /** In poseOnly mode the frame is downscaled to half resolution before detection. */
  function source(video: HTMLVideoElement): TexImageSource {
    if (mode === "full") return video;
    half ??= document.createElement("canvas");
    const w = Math.max(1, Math.round(video.videoWidth / 2));
    const h = Math.max(1, Math.round(video.videoHeight / 2));
    if (half.width !== w || half.height !== h) Object.assign(half, { width: w, height: h });
    half.getContext("2d")?.drawImage(video, 0, 0, w, h);
    return half;
  }

  async function loadWithFallback(): Promise<{ detectors: Detectors; delegate: Delegate }> {
    try {
      return { detectors: await load("GPU"), delegate: "GPU" };
    } catch (err) {
      console.warn("GPU delegate unavailable, using CPU", err);
      return { detectors: await load("CPU"), delegate: "CPU" };
    }
  }

  const tracker: Tracker = {
    get fps() {
      return governor.fps;
    },
    setMode(m) {
      if (m !== mode) governor.resetJudgement();
      mode = m;
    },
    async start(video, onFrame, onError) {
      tracker.stop();
      const gen = generation;
      let { detectors, delegate } = await loadWithFallback();
      if (gen !== generation) return; // stopped while the models were loading
      governor.reset();
      let running = true;
      let switching = false;
      let failures = 0;
      let handle = 0;
      let lastTs = -1;
      const useVfc = typeof video.requestVideoFrameCallback === "function";
      const schedule = () => {
        handle = useVfc ? video.requestVideoFrameCallback(step) : requestAnimationFrame(step);
      };

      const giveUp = (err: Error, t: number) => {
        tracker.stop();
        onFrame({ t, present: false, wrists: {}, hands: {} });
        onError?.(err);
      };

      /** After repeated GPU failures, re-create the detectors once on CPU. */
      const switchToCpu = (t: number) => {
        switching = true;
        detectors.pose.close();
        detectors.hands.close();
        load("CPU").then(
          (d) => {
            if (!running) return;
            detectors = d;
            delegate = "CPU";
            failures = 0;
            switching = false;
            governor.resetJudgement();
          },
          (err: unknown) => running && giveUp(toError(err), t),
        );
      };

      const step = () => {
        if (!running) return;
        if (!switching && video.readyState >= 2 && video.videoWidth > 0) {
          // detectForVideo needs strictly increasing timestamps.
          const now = Math.max(performance.now(), lastTs + 0.001);
          lastTs = now;
          let frame: BodyFrame;
          let inferMs: number;
          try {
            const img = source(video);
            const started = performance.now();
            const poseResult = detectors.pose.detectForVideo(img, now);
            const handResult = mode === "full" ? detectors.hands.detectForVideo(img, now) : null;
            inferMs = performance.now() - started;
            frame = toBodyFrame(now, poseResult, handResult);
          } catch (err) {
            if (++failures >= MAX_CONSECUTIVE_FAILURES) {
              if (delegate === "GPU") switchToCpu(now);
              else return giveUp(toError(err), now);
            }
            schedule();
            return;
          }
          failures = 0;
          onFrame(frame);
          if (!running) return; // onFrame may stop the tracker
          const verdict = governor.tick(now, inferMs);
          if (verdict === "slow" && mode === "full") tracker.setMode("poseOnly");
          if (verdict === "fast" && mode === "poseOnly") tracker.setMode("full");
        }
        schedule();
      };

      stopLoop = () => {
        running = false;
        if (useVfc) video.cancelVideoFrameCallback(handle);
        else cancelAnimationFrame(handle);
      };
      schedule();
    },
    stop() {
      generation++;
      stopLoop?.();
      stopLoop = undefined;
    },
  };
  return tracker;
}
