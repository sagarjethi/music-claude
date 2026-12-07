/**
 * Generates synthetic BodyFrame fixtures at 30 fps (no camera needed).
 * Builds fake raw MediaPipe results (unmirrored image space, selfie-style handedness labels) and runs them
 * through the real toBodyFrame, so the fixtures exercise the production conversion.
 * Run: npm run fixtures (writes tests/fixtures/bodyframes/*.json). Real captures: dev server with ?recordFrames.
 */
import { pathToFileURL } from "node:url";
import type { HandLandmarkerResult, NormalizedLandmark, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
import { toBodyFrame, type BodyFrame, type Vec2 } from "../../src/tracking/bodyFrame.ts";

const FPS = 30;
const DT = 1000 / FPS;

/** Mirrored-space positions of a standing person (user's right on screen right). */
const BODY = {
  nose: { x: 0.5, y: 0.22 },
  leftEar: { x: 0.45, y: 0.21 },
  rightEar: { x: 0.55, y: 0.21 },
  lShoulder: { x: 0.39, y: 0.36 },
  rShoulder: { x: 0.61, y: 0.36 },
  lHip: { x: 0.43, y: 0.7 },
  rHip: { x: 0.57, y: 0.7 },
};
const L_WRIST_REST: Vec2 = { x: 0.34, y: 0.62 };
export const R_WRIST_CHEST: Vec2 = { x: 0.6, y: 0.46 };
export const R_WRIST_HIP: Vec2 = { x: 0.6, y: 0.72 };
export const STRIKE_START_MS = 500;
export const STRIKE_MS = 150;

/** Open hand, fingers pointing down, offsets from the wrist in mirrored space (user's right hand). */
const HAND_OFFSETS: Vec2[] = [
  { x: 0, y: 0 },
  { x: -0.035, y: 0.02 }, { x: -0.06, y: 0.045 }, { x: -0.075, y: 0.07 }, { x: -0.085, y: 0.095 },
  { x: -0.025, y: 0.09 }, { x: -0.03, y: 0.135 }, { x: -0.032, y: 0.165 }, { x: -0.034, y: 0.19 },
  { x: -0.005, y: 0.095 }, { x: -0.006, y: 0.145 }, { x: -0.007, y: 0.178 }, { x: -0.008, y: 0.205 },
  { x: 0.015, y: 0.09 }, { x: 0.018, y: 0.137 }, { x: 0.02, y: 0.168 }, { x: 0.022, y: 0.192 },
  { x: 0.033, y: 0.08 }, { x: 0.04, y: 0.115 }, { x: 0.044, y: 0.138 }, { x: 0.047, y: 0.158 },
];

type Rng = () => number;
function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Pose = typeof BODY & { lWrist: Vec2; rWrist: Vec2 };

/** Mirrored-space point to a raw MediaPipe landmark. */
const raw = (p: Vec2, jitter: () => number): NormalizedLandmark => ({ x: 1 - (p.x + jitter()), y: p.y + jitter(), z: 0, visibility: 0.98 });

function poseResult(p: Pose, jitter: () => number): PoseLandmarkerResult {
  const lms: NormalizedLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.05 }));
  const set: Array<[number, Vec2]> = [
    [0, p.nose], [7, p.leftEar], [8, p.rightEar], [11, p.lShoulder], [12, p.rShoulder],
    [15, p.lWrist], [16, p.rWrist], [23, p.lHip], [24, p.rHip],
  ];
  for (const [i, v] of set) lms[i] = raw(v, jitter);
  return { landmarks: [lms], worldLandmarks: [] } as unknown as PoseLandmarkerResult;
}

function handLandmarks(wrist: Vec2, side: "l" | "r", jitter: () => number, size: number): NormalizedLandmark[] {
  const flip = side === "l" ? -size : size; // the left hand is the right hand's mirror image
  return HAND_OFFSETS.map((o) => raw({ x: wrist.x + flip * o.x, y: wrist.y + size * o.y }, jitter));
}

function handResult(p: Pose, jitter: () => number, size: number): HandLandmarkerResult {
  // MediaPipe labels hands as if the image were a selfie: on the raw frame the user's right hand is "Left".
  const cats = [
    [{ categoryName: "Left", displayName: "Left", score: 0.97, index: 0 }],
    [{ categoryName: "Right", displayName: "Right", score: 0.96, index: 1 }],
  ];
  return {
    landmarks: [handLandmarks(p.rWrist, "r", jitter, size), handLandmarks(p.lWrist, "l", jitter, size)],
    worldLandmarks: [],
    handedness: cats,
    handednesses: cats,
  };
}

function frame(t: number, p: Pose, jitter: () => number, handSize = 1): BodyFrame {
  return toBodyFrame(t, poseResult(p, jitter), handResult(p, jitter, handSize));
}

const ts = (k: number) => Math.round(k * DT * 1000) / 1000;
const lerp = (a: Vec2, b: Vec2, u: number): Vec2 => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });

/** Right wrist and hand sweep from chest to the right hip over 150 ms (accelerating), then rest. */
export function makeStrikeRight(): BodyFrame[] {
  const still = () => 0;
  const out: BodyFrame[] = [];
  for (let k = 0; ts(k) <= 2000; k++) {
    const t = ts(k);
    const u = Math.min(1, Math.max(0, (t - STRIKE_START_MS) / STRIKE_MS));
    out.push(frame(t, { ...BODY, lWrist: L_WRIST_REST, rWrist: lerp(R_WRIST_CHEST, R_WRIST_HIP, u * u) }, still));
  }
  return out;
}

/** 3 s of standing still with +/- 0.005 landmark jitter. */
export function makeIdle(): BodyFrame[] {
  const rng = mulberry32(0x41495254);
  const jitter = () => (rng() * 2 - 1) * 0.005;
  const out: BodyFrame[] = [];
  for (let k = 0; ts(k) < 3000; k++) out.push(frame(ts(k), { ...BODY, lWrist: L_WRIST_REST, rWrist: R_WRIST_CHEST }, jitter));
  return out;
}

/** A 1080 x 1920 stage pixel in the mirrored 16:9 camera picture that covers the stage. */
const fromStage = (x: number, y: number): Vec2 => ({ x: 0.5 + (x - 540) / ((1920 * 16) / 9), y: y / 1920 });

/** The reference player of docs/design/visual-design.md (section 5), far enough back to fit the 9:16 stage. */
const PLAYER: typeof BODY = {
  nose: fromStage(540, 655),
  leftEar: fromStage(504, 648),
  rightEar: fromStage(576, 648),
  lShoulder: fromStage(446, 800),
  rShoulder: fromStage(634, 800),
  lHip: fromStage(482, 1090),
  rHip: fromStage(598, 1090),
};
/** A beat at 90 bpm, in frames. */
const BEAT_FRAMES = 20;
const JAM_BEATS = 4;
/** The loop starts here, with the right hand up, so the first strike has frames before it to fall from. */
const JAM_LEAD_IN = 16;
const DRUM_Y = 1150;
const LIFT = 270;
/** Where the right hand lands on each beat: twice on the dayan's rim (Na), twice on its middle ring (Tin). */
const R_X = [873, 873, 837, 837] as const;

/** How far up a hand is `k` frames into its stroke: down in 4 frames, resting on the drum for 4, up again in 7. */
function liftAt(k: number): number {
  if (k < 4) return LIFT * (1 - (k / 4) ** 2);
  if (k < 8) return 0;
  return LIFT * (1 - Math.cos((Math.PI * Math.min(7, k - 8)) / 7)) * 0.5;
}

/**
 * Four beats of playing at 90 bpm that loop without a seam: the right hand strikes the dayan on every beat and
 * the left hand the baya half a beat after the first and the third.
 */
export function makeJam(): BodyFrame[] {
  const still = () => 0;
  const out: BodyFrame[] = [];
  const total = BEAT_FRAMES * JAM_BEATS;
  for (let n = 0; n < total; n++) {
    const k = (n + JAM_LEAD_IN) % total;
    const beat = Math.floor(k / BEAT_FRAMES);
    const inBeat = k % BEAT_FRAMES;
    // The hand moves sideways while it is up, over the last frames of the beat.
    const across = Math.max(0, (inBeat - 15) / 5);
    const x = R_X[beat]! + (R_X[(beat + 1) % JAM_BEATS]! - R_X[beat]!) * across;
    const left = (k + BEAT_FRAMES * 1.5) % (BEAT_FRAMES * 2);
    const rWrist = fromStage(x, DRUM_Y - liftAt(inBeat));
    const lWrist = fromStage(300, DRUM_Y - liftAt(left));
    out.push(frame(ts(n), { ...PLAYER, lWrist, rWrist }, still, 0.3));
  }
  return out;
}

/** One frame per line, numbers rounded to 4 decimals. */
export function serialize(frames: BodyFrame[]): string {
  const round = (_k: string, v: unknown) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v);
  return `[\n${frames.map((f) => JSON.stringify(f, round)).join(",\n")}\n]\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { writeFileSync } = await import("node:fs");
  const dir = new URL("./bodyframes/", import.meta.url);
  writeFileSync(new URL("strike-right.json", dir), serialize(makeStrikeRight()));
  writeFileSync(new URL("idle.json", dir), serialize(makeIdle()));
  writeFileSync(new URL("jam.json", dir), serialize(makeJam()));
  console.log("wrote", dir.pathname);
}
