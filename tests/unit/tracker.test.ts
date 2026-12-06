import { afterEach, describe, expect, it, vi } from "vitest";
import type { HandLandmarkerResult, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
import { createMediaPipeTracker, createPair, FpsGovernor, type Delegate, type Detectors, type GovernorVerdict } from "../../src/tracking/tracker";
import { createReplayTracker } from "../../src/tracking/replayTracker";
import type { BodyFrame } from "../../src/tracking/bodyFrame";

/** Feeds frames at `fps` callback rate, each taking `inferMs` of detection. Returns every non-null verdict. */
function feed(g: FpsGovernor, fromMs: number, toMs: number, fps: number, inferMs: number): GovernorVerdict[] {
  const out: GovernorVerdict[] = [];
  for (let t = fromMs; t < toMs; t += 1000 / fps) {
    const v = g.tick(t, inferMs);
    if (v) out.push(v);
  }
  return out;
}

describe("FpsGovernor", () => {
  it("reports rolling fps over the last second", () => {
    const g = new FpsGovernor();
    feed(g, 0, 2000, 30, 10);
    expect(g.fps).toBeGreaterThanOrEqual(29);
    expect(g.fps).toBeLessThanOrEqual(31);
  });

  it("does not degrade a 15 fps camera whose inference is fast", () => {
    const g = new FpsGovernor();
    expect(feed(g, 0, 6000, 15, 12)).not.toContain("slow");
  });

  it("reports slow only after inference stays slower than 20 fps (50 ms) for 2 s", () => {
    const g = new FpsGovernor();
    expect(feed(g, 0, 1000, 30, 10)).toEqual([]);
    expect(feed(g, 1000, 2900, 30, 70)).not.toContain("slow");
    expect(feed(g, 2900, 3800, 30, 70)).toContain("slow");
  });

  it("resets the slow timer when inference speeds up", () => {
    const g = new FpsGovernor();
    feed(g, 0, 1000, 30, 10);
    feed(g, 1000, 2500, 30, 70);
    feed(g, 2500, 4000, 30, 40);
    expect(feed(g, 4000, 5500, 30, 70)).not.toContain("slow");
  });

  it("does not judge during the first second of samples", () => {
    const g = new FpsGovernor();
    expect(feed(g, 0, 2900, 30, 70)).not.toContain("slow");
    expect(feed(g, 2900, 3200, 30, 70)).toContain("slow");
  });

  it("reports fast only after inference stays under 30 ms for 5 s", () => {
    const g = new FpsGovernor();
    expect(feed(g, 0, 5900, 30, 20)).not.toContain("fast");
    expect(feed(g, 5900, 6200, 30, 20)).toContain("fast");
  });

  it("backs off recovery after each flap: 5 s, then 10 s, doubling up to a 60 s cap", () => {
    const g = new FpsGovernor();
    let t = 0;
    /** Feeds 30 fps at `inferMs` until `want` is reported; returns how long it took. Resets judgement like the tracker. */
    const until = (want: GovernorVerdict, inferMs: number) => {
      const from = t;
      while (g.tick(t, inferMs) !== want) {
        t += 1000 / 30;
        if (t - from > 120_000) throw new Error(`no ${want}`);
      }
      g.resetJudgement();
      t += 1000 / 30;
      return t - from;
    };
    const holds: number[] = [];
    for (let i = 0; i < 7; i++) {
      holds.push(until("fast", 20) - 1000); // minus the 1 s warm-up window
      until("slow", 70);
    }
    const expected = [5000, 10000, 20000, 40000, 60000, 60000, 60000];
    holds.forEach((h, i) => expect(Math.abs(h - expected[i]!)).toBeLessThan(70));
  });

  it("does not back off again for repeated slow verdicts, and reset() clears the backoff", () => {
    const g = new FpsGovernor();
    feed(g, 0, 6100, 30, 20); // fast
    feed(g, 6100, 12000, 30, 70); // slow, reported repeatedly
    g.resetJudgement();
    expect(feed(g, 12000, 22900, 30, 20)).not.toContain("fast");
    expect(feed(g, 22900, 23200, 30, 20)).toContain("fast"); // 10 s hold, not 20 s or more
    g.reset();
    expect(feed(g, 30000, 36100, 30, 20)).toContain("fast"); // back to 5 s
  });

  it("judges afresh after resetJudgement, keeping the fps reading", () => {
    const g = new FpsGovernor();
    feed(g, 0, 3500, 30, 70);
    g.resetJudgement();
    expect(g.fps).toBeGreaterThanOrEqual(29);
    expect(feed(g, 3500, 4400, 30, 70)).toEqual([]);
  });
});

// ---- MediaPipe tracker through the injectable loader seam (no MediaPipe in node) ----

const POSE: PoseLandmarkerResult = {
  landmarks: [Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }))],
  worldLandmarks: [],
} as unknown as PoseLandmarkerResult;
const NO_HANDS: HandLandmarkerResult = { landmarks: [], worldLandmarks: [], handedness: [], handednesses: [] };

function fakeDetectors(opts: { fail?: boolean } = {}) {
  const calls = { pose: 0, hands: 0, closed: 0 };
  const detectors: Detectors = {
    pose: {
      detectForVideo: () => {
        calls.pose++;
        if (opts.fail) throw new Error("pose detect failed");
        return POSE;
      },
      close: () => void calls.closed++,
    },
    hands: {
      detectForVideo: () => {
        calls.hands++;
        return NO_HANDS;
      },
      close: () => void calls.closed++,
    },
  };
  return { detectors, calls };
}

/** A video whose frame callbacks are pumped by the test. */
function fakeVideo() {
  let pending: VideoFrameRequestCallback | undefined;
  const video = {
    readyState: 4,
    videoWidth: 640,
    videoHeight: 480,
    requestVideoFrameCallback(cb: VideoFrameRequestCallback) {
      pending = cb;
      return 1;
    },
    cancelVideoFrameCallback() {
      pending = undefined;
    },
  };
  const pump = (n: number) => {
    for (let i = 0; i < n && pending; i++) {
      const cb = pending;
      pending = undefined;
      cb(0, {} as VideoFrameCallbackMetadata);
    }
  };
  return { video: video as unknown as HTMLVideoElement, pump, hasPending: () => pending !== undefined };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("createMediaPipeTracker", () => {
  it("emits frames from the pose then hand detectors and counts only successful frames", async () => {
    const gpu = fakeDetectors();
    const tracker = createMediaPipeTracker({ loadLandmarkers: async () => gpu.detectors });
    const { video, pump } = fakeVideo();
    const got: BodyFrame[] = [];
    await tracker.start(video, (f) => got.push(f));
    pump(5);
    expect(got).toHaveLength(5);
    expect(got.every((f) => f.present)).toBe(true);
    expect(gpu.calls).toMatchObject({ pose: 5, hands: 5 });
    expect(tracker.fps).toBe(5);
    tracker.stop();
  });

  it("falls back to CPU when the GPU detectors cannot be created", async () => {
    const cpu = fakeDetectors();
    const load = vi.fn(async (d: Delegate) => {
      if (d === "GPU") throw new Error("no webgl");
      return cpu.detectors;
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const tracker = createMediaPipeTracker({ loadLandmarkers: load });
    const { video, pump } = fakeVideo();
    await tracker.start(video, () => {});
    pump(2);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    expect(load.mock.calls.map((c) => c[0])).toEqual(["GPU", "CPU"]);
    expect(cpu.calls.pose).toBe(2);
    tracker.stop();
  });

  it("does not count failing frames, and switches to CPU after 30 consecutive failures", async () => {
    const gpu = fakeDetectors({ fail: true });
    const cpu = fakeDetectors();
    const load = vi.fn(async (d: Delegate) => (d === "GPU" ? gpu.detectors : cpu.detectors));
    const tracker = createMediaPipeTracker({ loadLandmarkers: load });
    const { video, pump } = fakeVideo();
    const got: BodyFrame[] = [];
    await tracker.start(video, (f) => got.push(f));
    pump(29);
    expect(tracker.fps).toBe(0);
    expect(got).toHaveLength(0);
    expect(load).toHaveBeenCalledTimes(1);
    pump(1);
    await flush();
    expect(load.mock.calls.map((c) => c[0])).toEqual(["GPU", "CPU"]);
    expect(gpu.calls.closed).toBe(2);
    pump(3);
    expect(got).toHaveLength(3);
    expect(tracker.fps).toBe(3);
    tracker.stop();
  });

  it("stops and surfaces an error when CPU detection also fails 30 times", async () => {
    const gpu = fakeDetectors({ fail: true });
    const cpu = fakeDetectors({ fail: true });
    const tracker = createMediaPipeTracker({ loadLandmarkers: async (d) => (d === "GPU" ? gpu.detectors : cpu.detectors) });
    const { video, pump, hasPending } = fakeVideo();
    const got: BodyFrame[] = [];
    const errors: Error[] = [];
    await tracker.start(video, (f) => got.push(f), (e) => errors.push(e));
    pump(30);
    await flush();
    pump(30);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toMatch(/pose detect failed/);
    expect(got).toEqual([expect.objectContaining({ present: false, wrists: {}, hands: {} })]);
    expect(hasPending()).toBe(false);
    pump(10);
    expect(cpu.calls.pose).toBe(30);
  });
});

describe("createPair", () => {
  it("closes the first landmarker when the second fails to create", async () => {
    const first = { close: vi.fn() };
    await expect(createPair(async () => first, async () => Promise.reject(new Error("hands failed")))).rejects.toThrow("hands failed");
    expect(first.close).toHaveBeenCalledOnce();
  });
});

describe("createReplayTracker", () => {
  afterEach(() => vi.useRealTimers());

  const frames: BodyFrame[] = [0, 33, 66, 100].map((t) => ({ t: 1000 + t, present: true, wrists: { r: { x: 0.5, y: t / 200 } }, hands: {} }));

  it("emits recorded frames in order at their recorded pace, rebased to now", async () => {
    vi.useFakeTimers({ now: 0 });
    const got: BodyFrame[] = [];
    const tracker = createReplayTracker(frames);
    await tracker.start({} as HTMLVideoElement, (f) => got.push(f));
    vi.advanceTimersByTime(50);
    expect(got.map((f) => f.wrists.r?.y)).toEqual([0, 33 / 200]);
    vi.advanceTimersByTime(200);
    expect(got).toHaveLength(4);
    expect(got.map((f) => f.t)).toEqual([0, 33, 66, 100].map((d) => got[0]!.t + d));
    tracker.stop();
  });

  it("stops emitting after stop()", async () => {
    vi.useFakeTimers({ now: 0 });
    const got: BodyFrame[] = [];
    const tracker = createReplayTracker(frames);
    await tracker.start({} as HTMLVideoElement, (f) => got.push(f));
    vi.advanceTimersByTime(20);
    tracker.stop();
    vi.advanceTimersByTime(500);
    expect(got).toHaveLength(1);
  });

  it("stops immediately when stop() is called from inside onFrame", async () => {
    vi.useFakeTimers({ now: 0 });
    const burst: BodyFrame[] = [0, 2, 4, 40].map((t) => ({ t, present: true, wrists: {}, hands: {} }));
    const got: BodyFrame[] = [];
    const tracker = createReplayTracker(burst);
    await tracker.start({} as HTMLVideoElement, (f) => {
      got.push(f);
      tracker.stop();
    });
    vi.advanceTimersByTime(500);
    expect(got).toHaveLength(1);
  });
});
