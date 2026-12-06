import type { BodyFrame } from "./bodyFrame";
import { FpsGovernor, type Tracker } from "./tracker";

const nextTick = (cb: () => void): (() => void) => {
  if (typeof requestAnimationFrame === "function") {
    const id = requestAnimationFrame(cb);
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(cb, 16);
  return () => clearTimeout(id);
};

/**
 * Plays recorded BodyFrames back at their recorded pace, with timestamps rebased to the replay start.
 * Plays once; the video argument is ignored. Used for `?replay=<fixture>` and deterministic e2e.
 */
export function createReplayTracker(frames: BodyFrame[]): Tracker {
  const governor = new FpsGovernor();
  let cancel: (() => void) | undefined;

  const tracker: Tracker = {
    get fps() {
      return governor.fps;
    },
    setMode() {
      // Recorded frames are fixed; there is nothing to degrade.
    },
    async start(_video, onFrame) {
      tracker.stop();
      governor.reset();
      const first = frames[0];
      if (!first) return;
      const t0 = performance.now();
      let i = 0;
      const step = () => {
        const elapsed = performance.now() - t0;
        for (let f = frames[i]; f && f.t - first.t <= elapsed; f = frames[++i]) {
          const t = t0 + (f.t - first.t);
          governor.tick(t);
          onFrame({ ...f, t });
        }
        cancel = i < frames.length ? nextTick(step) : undefined;
      };
      cancel = nextTick(step);
    },
    stop() {
      cancel?.();
      cancel = undefined;
    },
  };
  return tracker;
}
