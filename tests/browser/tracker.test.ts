import { describe, expect, it } from "vitest";
import type { HandLandmarkerResult, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
import { createMediaPipeTracker, type Detectors } from "../../src/tracking/tracker";

const POSE = { landmarks: [], worldLandmarks: [] } as unknown as PoseLandmarkerResult;
const NO_HANDS: HandLandmarkerResult = { landmarks: [], worldLandmarks: [], handedness: [], handednesses: [] };

/** A canvas posing as a 640x480 video, with test-pumped frame callbacks. */
function fakeVideo() {
  const el = Object.assign(document.createElement("canvas"), { width: 640, height: 480 });
  let pending: VideoFrameRequestCallback | undefined;
  const video = Object.assign(el, {
    readyState: 4,
    videoWidth: 640,
    videoHeight: 480,
    requestVideoFrameCallback: (cb: VideoFrameRequestCallback) => ((pending = cb), 1),
    cancelVideoFrameCallback: () => (pending = undefined),
  });
  const pump = () => {
    const cb = pending;
    pending = undefined;
    cb?.(0, {} as VideoFrameCallbackMetadata);
  };
  return { video: video as unknown as HTMLVideoElement, pump };
}

describe("MediaPipe tracker modes", () => {
  it("in poseOnly mode skips hand detection and feeds a half-size frame", async () => {
    const sources: TexImageSource[] = [];
    let handCalls = 0;
    const detectors: Detectors = {
      pose: { detectForVideo: (src) => (sources.push(src), POSE), close: () => {} },
      hands: { detectForVideo: () => (handCalls++, NO_HANDS), close: () => {} },
    };
    const tracker = createMediaPipeTracker({ loadLandmarkers: async () => detectors });
    const { video, pump } = fakeVideo();
    await tracker.start(video, () => {});
    pump();
    expect(sources[0]).toBe(video);
    expect(handCalls).toBe(1);

    tracker.setMode("poseOnly");
    pump();
    const half = sources[1] as HTMLCanvasElement;
    expect(half).not.toBe(video);
    expect([half.width, half.height]).toEqual([320, 240]);
    expect(handCalls).toBe(1);

    tracker.setMode("full");
    pump();
    expect(sources[2]).toBe(video);
    expect(handCalls).toBe(2);
    tracker.stop();
  });
});
