import type { HandLandmarkerResult, NormalizedLandmark, PoseLandmarkerResult } from "@mediapipe/tasks-vision";

/** Normalized mirrored video space (0-1); x is already mirrored so the user's right hand is on screen right. */
export type Vec2 = { x: number; y: number };

export interface HandFrame {
  landmarks: Vec2[];
  /** 0 fist .. 1 open */
  open: number;
  /** thumb-index distance / palm size */
  pinch: number;
}

export interface BodyFrame {
  /** Timestamp in milliseconds. */
  t: number;
  present: boolean;
  head?: { nose: Vec2; leftEar: Vec2; rightEar: Vec2 };
  shoulders?: { l: Vec2; r: Vec2 };
  hips?: { l: Vec2; r: Vec2 };
  wrists: { l?: Vec2; r?: Vec2 };
  hands: { l?: HandFrame; r?: HandFrame };
}

// BlazePose landmark indices (subject-anatomical: "left" is the user's left).
const POSE = { nose: 0, leftEar: 7, rightEar: 8, lShoulder: 11, rShoulder: 12, lWrist: 15, rWrist: 16, lHip: 23, rHip: 24 } as const;
// Hand landmark indices.
const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_TIP = 8;
const MIDDLE_MCP = 9;
const FINGERS: Array<[mcp: number, tip: number]> = [[5, 8], [9, 12], [13, 16], [17, 20]];

/** Pose landmarks below this visibility are treated as missing. */
const MIN_VISIBILITY = 0.5;
/** wrist-to-tip / wrist-to-MCP: ~1.0 or less for a curled finger, ~1.8+ for a straight one. */
const CURLED_RATIO = 1.0;
const STRAIGHT_RATIO = 1.8;

const mirror = (p: NormalizedLandmark): Vec2 => ({ x: 1 - p.x, y: p.y });
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function visible(lms: NormalizedLandmark[], i: number): Vec2 | undefined {
  const p = lms[i];
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.visibility < MIN_VISIBILITY) return undefined;
  return mirror(p);
}

function pair(lms: NormalizedLandmark[], l: number, r: number): { l: Vec2; r: Vec2 } | undefined {
  const a = visible(lms, l);
  const b = visible(lms, r);
  return a && b ? { l: a, r: b } : undefined;
}

function openness(lm: Vec2[]): number {
  const wrist = lm[WRIST];
  if (!wrist) return 0;
  const scores: number[] = [];
  for (const [mcpI, tipI] of FINGERS) {
    const mcp = lm[mcpI];
    const tip = lm[tipI];
    if (!mcp || !tip) continue;
    const base = dist(wrist, mcp);
    if (base <= 0) continue;
    scores.push(clamp01((dist(wrist, tip) / base - CURLED_RATIO) / (STRAIGHT_RATIO - CURLED_RATIO)));
  }
  return scores.length ? scores.reduce((s, v) => s + v, 0) / scores.length : 0;
}

function toHandFrame(raw: NormalizedLandmark[]): HandFrame | undefined {
  if (raw.length < 21 || raw.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return undefined;
  // Hand landmarks can be extrapolated past the frame edge; keep them on screen.
  const landmarks = raw.map((p) => ({ x: clamp01(1 - p.x), y: clamp01(p.y) }));
  const [wrist, thumb, index, middle] = [landmarks[WRIST], landmarks[THUMB_TIP], landmarks[INDEX_TIP], landmarks[MIDDLE_MCP]];
  const palm = wrist && middle ? dist(wrist, middle) : 0;
  const pinch = palm > 0 && thumb && index ? dist(thumb, index) / palm : 0;
  return { landmarks, open: openness(landmarks), pinch };
}

/**
 * Converts raw MediaPipe results (unmirrored camera frame) into a BodyFrame in mirrored space.
 * Hand handedness: MediaPipe labels hands as if the input were a selfie (mirrored) image, so on the raw
 * webcam frame its "Left" is the user's right hand.
 */
export function toBodyFrame(t: number, pose: PoseLandmarkerResult | null, hands: HandLandmarkerResult | null): BodyFrame {
  const frame: BodyFrame = { t, present: false, wrists: {}, hands: {} };

  const lms = pose?.landmarks[0];
  if (lms && lms.length > 0) {
    frame.present = true;
    const nose = visible(lms, POSE.nose);
    const leftEar = visible(lms, POSE.leftEar);
    const rightEar = visible(lms, POSE.rightEar);
    if (nose && leftEar && rightEar) frame.head = { nose, leftEar, rightEar };
    const shoulders = pair(lms, POSE.lShoulder, POSE.rShoulder);
    if (shoulders) frame.shoulders = shoulders;
    const hips = pair(lms, POSE.lHip, POSE.rHip);
    if (hips) frame.hips = hips;
    const lw = visible(lms, POSE.lWrist);
    const rw = visible(lms, POSE.rWrist);
    if (lw) frame.wrists.l = lw;
    if (rw) frame.wrists.r = rw;
  }

  if (hands) {
    const best: { l?: number; r?: number } = {};
    hands.landmarks.forEach((raw, i) => {
      const cat = hands.handedness[i]?.[0];
      if (!cat) return;
      const side = cat.categoryName === "Left" ? "r" : cat.categoryName === "Right" ? "l" : undefined;
      if (!side || (best[side] ?? -Infinity) >= cat.score) return;
      const hand = toHandFrame(raw);
      if (!hand) return;
      best[side] = cat.score;
      frame.hands[side] = hand;
    });
    for (const side of ["l", "r"] as const) {
      const hand = frame.hands[side];
      if (!hand) continue;
      frame.present = true;
      if (!frame.wrists[side]) frame.wrists[side] = hand.landmarks[WRIST];
    }
  }

  return frame;
}
