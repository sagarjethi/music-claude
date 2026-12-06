import { describe, expect, it } from "vitest";
import type { HandLandmarkerResult, NormalizedLandmark, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
import { toBodyFrame } from "../../src/tracking/bodyFrame";

// Minimal fakes in MediaPipe's raw (unmirrored) image space.
type P = { x: number; y: number; visibility?: number };
const lm = ({ x, y, visibility = 0.95 }: P): NormalizedLandmark => ({ x, y, z: 0, visibility });

// Raw camera image: the user's right side appears on image LEFT (small x).
const STANDING: Record<number, P> = {
  0: { x: 0.5, y: 0.2 }, // nose
  7: { x: 0.56, y: 0.2 }, // left ear
  8: { x: 0.44, y: 0.2 }, // right ear
  11: { x: 0.62, y: 0.35 }, // left shoulder
  12: { x: 0.38, y: 0.35 }, // right shoulder
  15: { x: 0.66, y: 0.6 }, // left wrist
  16: { x: 0.3, y: 0.6 }, // right wrist
  23: { x: 0.58, y: 0.7 }, // left hip
  24: { x: 0.42, y: 0.7 }, // right hip
};

function pose(points: Record<number, P> = STANDING): PoseLandmarkerResult {
  const landmarks = Array.from({ length: 33 }, (_, i) => lm(points[i] ?? { x: 0.5, y: 0.5, visibility: 0.1 }));
  return { landmarks: [landmarks], worldLandmarks: [] } as unknown as PoseLandmarkerResult;
}

const NO_POSE = { landmarks: [], worldLandmarks: [] } as unknown as PoseLandmarkerResult;
const NO_HANDS: HandLandmarkerResult = { landmarks: [], worldLandmarks: [], handedness: [], handednesses: [] };

// Hand pointing up, wrist at (wx, wy). MCPs 0.15 above the wrist.
const MCP: Array<[number, number]> = [
  [-0.03, -0.15], // index 5
  [0, -0.16], // middle 9
  [0.03, -0.15], // ring 13
  [0.06, -0.13], // pinky 17
];
const THUMB: Array<[number, number]> = [[-0.04, -0.04], [-0.07, -0.08], [-0.09, -0.11], [-0.11, -0.14]];

function handPoints(shape: "flat" | "fist", wx = 0.3, wy = 0.6): NormalizedLandmark[] {
  const pts: NormalizedLandmark[] = [lm({ x: wx, y: wy })];
  for (const [dx, dy] of THUMB) pts.push(lm({ x: wx + dx, y: wy + dy }));
  for (const [dx, dy] of MCP) {
    // flat: pip, dip, tip continue straight up. fist: they curl back down into the palm.
    const step = shape === "flat" ? [-0.05, -0.09, -0.12] : [-0.03, 0, 0.04];
    pts.push(lm({ x: wx + dx, y: wy + dy }));
    for (const s of step) pts.push(lm({ x: wx + dx, y: wy + dy + s }));
  }
  return pts;
}

function hands(...entries: Array<{ label: "Left" | "Right"; points: NormalizedLandmark[]; score?: number }>): HandLandmarkerResult {
  const handedness = entries.map((e, index) => [{ categoryName: e.label, displayName: e.label, score: e.score ?? 0.9, index }]);
  return { landmarks: entries.map((e) => e.points), worldLandmarks: [], handedness, handednesses: handedness };
}

describe("toBodyFrame", () => {
  it("gives present: false for empty or null results", () => {
    expect(toBodyFrame(5, NO_POSE, NO_HANDS)).toEqual({ t: 5, present: false, wrists: {}, hands: {} });
    expect(toBodyFrame(6, null, null)).toEqual({ t: 6, present: false, wrists: {}, hands: {} });
  });

  it("mirrors x so the user's right side lands on screen right", () => {
    const f = toBodyFrame(0, pose(), null);
    expect(f.present).toBe(true);
    expect(f.shoulders?.r.x).toBeCloseTo(0.62);
    expect(f.shoulders?.l.x).toBeCloseTo(0.38);
    expect(f.shoulders?.r.y).toBeCloseTo(0.35);
    expect(f.wrists.r?.x).toBeCloseTo(0.7);
    expect(f.hips?.r.x).toBeCloseTo(0.58);
    expect(f.head?.nose.x).toBeCloseTo(0.5);
    expect(f.head?.rightEar.x).toBeCloseTo(0.56);
  });

  it("leaves hips undefined when the hips are not visible", () => {
    const f = toBodyFrame(0, pose({ ...STANDING, 23: { x: 0.58, y: 0.98, visibility: 0.2 }, 24: { x: 0.42, y: 0.98, visibility: 0.1 } }), null);
    expect(f.hips).toBeUndefined();
    expect(f.shoulders).toBeDefined();
  });

  it("maps MediaPipe's 'Left' hand to the user's right hand, mirrored", () => {
    const f = toBodyFrame(0, null, hands({ label: "Left", points: handPoints("flat", 0.3, 0.6) }));
    expect(f.present).toBe(true);
    expect(f.hands.l).toBeUndefined();
    expect(f.hands.r?.landmarks).toHaveLength(21);
    expect(f.hands.r?.landmarks[0]?.x).toBeCloseTo(0.7);
    expect(f.hands.r?.landmarks[0]?.y).toBeCloseTo(0.6);
  });

  it("maps MediaPipe's 'Right' hand to the user's left hand", () => {
    const f = toBodyFrame(0, null, hands({ label: "Right", points: handPoints("flat", 0.7, 0.6) }));
    expect(f.hands.r).toBeUndefined();
    expect(f.hands.l?.landmarks[0]?.x).toBeCloseTo(0.3);
  });

  it("keeps the higher-scoring hand when two share a label", () => {
    const f = toBodyFrame(0, null, hands(
      { label: "Left", points: handPoints("flat", 0.3, 0.6), score: 0.6 },
      { label: "Left", points: handPoints("flat", 0.2, 0.5), score: 0.95 },
    ));
    expect(f.hands.r?.landmarks[0]?.x).toBeCloseTo(0.8);
  });

  it("scores a flat hand as open ~1 and a fist as ~0", () => {
    const flat = toBodyFrame(0, null, hands({ label: "Left", points: handPoints("flat") }));
    const fist = toBodyFrame(0, null, hands({ label: "Left", points: handPoints("fist") }));
    expect(flat.hands.r?.open).toBeGreaterThan(0.9);
    expect(fist.hands.r?.open).toBeLessThan(0.1);
  });

  it("measures pinch as thumb-index tip distance over palm size", () => {
    const f = toBodyFrame(0, null, hands({ label: "Left", points: handPoints("flat") }));
    // thumb tip (-0.11, -0.14), index tip (-0.03, -0.27): dist 0.1526; palm (wrist to middle MCP) 0.16
    expect(f.hands.r?.pinch).toBeCloseTo(0.1526 / 0.16, 2);
  });

  it("falls back to the hand's wrist landmark when the pose wrist is missing", () => {
    const f = toBodyFrame(0, pose({ ...STANDING, 16: { x: 0.3, y: 0.6, visibility: 0.1 } }), hands({ label: "Left", points: handPoints("flat", 0.31, 0.61) }));
    expect(f.wrists.r?.x).toBeCloseTo(0.69);
    expect(f.wrists.l?.x).toBeCloseTo(0.34);
  });

  it("clamps hand landmarks that fall outside the frame to 0..1", () => {
    const points = handPoints("flat", 0.3, 0.6);
    points[8] = { ...points[8]!, x: -0.2, y: 1.3 };
    points[20] = { ...points[20]!, x: 1.4, y: -0.1 };
    const f = toBodyFrame(0, null, hands({ label: "Left", points }));
    expect(f.hands.r?.landmarks[8]).toEqual({ x: 1, y: 1 });
    expect(f.hands.r?.landmarks[20]).toEqual({ x: 0, y: 0 });
    for (const p of f.hands.r?.landmarks ?? []) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(1);
    }
  });
});
