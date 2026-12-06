import { afterEach, describe, expect, it, vi } from "vitest";
import { FpsGovernor } from "../../src/tracking/tracker";
import { createReplayTracker } from "../../src/tracking/replayTracker";
import type { BodyFrame } from "../../src/tracking/bodyFrame";

function feed(g: FpsGovernor, fromMs: number, toMs: number, fps: number): boolean {
  let degrade = false;
  for (let t = fromMs; t < toMs; t += 1000 / fps) degrade = g.tick(t) || degrade;
  return degrade;
}

describe("FpsGovernor", () => {
  it("reports rolling fps over the last second", () => {
    const g = new FpsGovernor();
    feed(g, 0, 2000, 30);
    expect(g.fps).toBeGreaterThanOrEqual(29);
    expect(g.fps).toBeLessThanOrEqual(31);
  });

  it("asks to degrade only after fps stays below 20 for 2 s", () => {
    const g = new FpsGovernor();
    expect(feed(g, 0, 1000, 30)).toBe(false);
    expect(feed(g, 1000, 2900, 12)).toBe(false);
    expect(feed(g, 2900, 3800, 12)).toBe(true);
  });

  it("resets the low-fps timer when fps recovers", () => {
    const g = new FpsGovernor();
    feed(g, 0, 1000, 30);
    feed(g, 1000, 2500, 12);
    feed(g, 2500, 4000, 30);
    expect(feed(g, 4000, 5500, 12)).toBe(false);
  });

  it("does not judge fps during the first second of samples", () => {
    const g = new FpsGovernor();
    expect(feed(g, 0, 2100, 15)).toBe(false);
    expect(feed(g, 2100, 3200, 15)).toBe(true);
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
});
