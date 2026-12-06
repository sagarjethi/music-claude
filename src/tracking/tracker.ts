import type { HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import { toBodyFrame, type BodyFrame } from "./bodyFrame";

export type TrackerMode = "full" | "poseOnly";

export interface Tracker {
  start(video: HTMLVideoElement, onFrame: (f: BodyFrame) => void): Promise<void>;
  stop(): void;
  readonly fps: number;
  setMode(m: TrackerMode): void;
}

const WINDOW_MS = 1000;
const MIN_FPS = 20;
const LOW_FPS_HOLD_MS = 2000;

/** Rolling fps over the last second, plus the "below 20 fps for 2 s" degrade rule. */
export class FpsGovernor {
  private stamps: number[] = [];
  private firstAt: number | undefined;
  private lowSince: number | undefined;

  get fps(): number {
    return this.stamps.length;
  }

  /** Records a processed frame at `now` (ms). Returns true when tracking should degrade. */
  tick(now: number): boolean {
    this.firstAt ??= now;
    this.stamps.push(now);
    while (this.stamps.length && this.stamps[0]! <= now - WINDOW_MS) this.stamps.shift();
    if (now - this.firstAt < WINDOW_MS) return false; // not a full window yet
    if (this.fps >= MIN_FPS) {
      this.lowSince = undefined;
      return false;
    }
    this.lowSince ??= now;
    return now - this.lowSince >= LOW_FPS_HOLD_MS;
  }

  reset(): void {
    this.stamps = [];
    this.firstAt = undefined;
    this.lowSince = undefined;
  }
}

type Landmarkers = { pose: PoseLandmarker; hands: HandLandmarker };
let landmarkers: Promise<Landmarkers> | undefined;

async function createLandmarkers(delegate: "GPU" | "CPU"): Promise<Landmarkers> {
  const { FilesetResolver, HandLandmarker, PoseLandmarker } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
  const [pose, hands] = await Promise.all([
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: "/mediapipe/pose_landmarker_lite.task", delegate },
      runningMode: "VIDEO",
      numPoses: 1,
    }),
    HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: "/mediapipe/hand_landmarker.task", delegate },
      runningMode: "VIDEO",
      numHands: 2,
    }),
  ]);
  return { pose, hands };
}

/** Loads the self-hosted models once per page; falls back to CPU when the GPU delegate is unavailable. */
function loadLandmarkers(): Promise<Landmarkers> {
  if (!landmarkers) {
    const loading = createLandmarkers("GPU").catch((err: unknown) => {
      console.warn("GPU delegate unavailable, using CPU", err);
      return createLandmarkers("CPU");
    });
    landmarkers = loading;
    loading.catch(() => {
      if (landmarkers === loading) landmarkers = undefined; // allow a retry after a failed load
    });
  }
  return landmarkers;
}

export function createMediaPipeTracker(): Tracker {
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

  const tracker: Tracker = {
    get fps() {
      return governor.fps;
    },
    setMode(m) {
      mode = m;
    },
    async start(video, onFrame) {
      tracker.stop();
      const gen = generation;
      const { pose, hands } = await loadLandmarkers();
      if (gen !== generation) return; // stopped while the models were loading
      governor.reset();
      let running = true;
      let handle = 0;
      let lastTs = -1;
      let reported = false;
      const useVfc = typeof video.requestVideoFrameCallback === "function";
      const schedule = () => {
        handle = useVfc ? video.requestVideoFrameCallback(step) : requestAnimationFrame(step);
      };
      const step = () => {
        if (!running) return;
        if (video.readyState >= 2 && video.videoWidth > 0) {
          // detectForVideo needs strictly increasing timestamps.
          const now = Math.max(performance.now(), lastTs + 0.001);
          lastTs = now;
          try {
            const img = source(video);
            const poseResult = pose.detectForVideo(img, now);
            const handResult = mode === "full" ? hands.detectForVideo(img, now) : null;
            onFrame(toBodyFrame(now, poseResult, handResult));
          } catch (err) {
            if (!reported) console.error("tracking frame failed", err);
            reported = true;
          }
          if (governor.tick(now) && mode === "full") tracker.setMode("poseOnly");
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
