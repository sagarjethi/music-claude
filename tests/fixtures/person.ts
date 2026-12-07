/**
 * A person of 1.70 m seen by a real camera, for tests of what can be played from where. Measures are in metres, in
 * the plane of the body, with x 0 in the middle of the picture and y up from the floor.
 */
import type { StageView } from "../../src/layout/stageLayout.ts";
import type { BodyFrame, Vec2 } from "../../src/tracking/bodyFrame.ts";

export const PERSON = { nose: 1.56, ears: 0.075, shoulderY: 1.39, shoulderX: 0.18, hipY: 0.9, hipX: 0.11, arm: 0.56 };

export interface Camera {
  aspect: number;
  /** How many metres the picture is high at `distance` metres. */
  height(distance: number): number;
}
const RAD = Math.PI / 180;
/** A laptop's 16:9 webcam, 70 degrees wide. */
export const LAPTOP: Camera = { aspect: 16 / 9, height: (d) => (2 * d * Math.tan(35 * RAD) * 9) / 16 };
/** A wider webcam, 78 degrees. */
export const WIDE_LAPTOP: Camera = { aspect: 16 / 9, height: (d) => (2 * d * Math.tan(39 * RAD) * 9) / 16 };
/** A phone's front camera held upright, 65 degrees along its long side. */
export const PHONE: Camera = { aspect: 9 / 16, height: (d) => 2 * d * Math.tan(32.5 * RAD) };

export const viewOf = (c: Camera): StageView => ({ width: 1080, height: 1920, videoAspect: c.aspect });

/** Metres to normalized mirrored camera coordinates. The camera is aimed so there is a little air over the head. */
export function project(c: Camera, distance: number): (x: number, y: number) => Vec2 {
  const h = c.height(distance);
  const top = 1.75 + 0.08 * h;
  return (x, y) => ({ x: 0.5 + x / (h * c.aspect), y: (top - y) / h });
}

/** What the tracker sees of them, `x` metres right of the middle. Hips below the picture are missing. */
export function stand(c: Camera, distance: number, x = 0): BodyFrame {
  const at = project(c, distance);
  const p = PERSON;
  const pair = (half: number, y: number) => ({ l: at(x - half, y), r: at(x + half, y) });
  const ears = pair(p.ears, p.nose + 0.01);
  const hips = pair(p.hipX, p.hipY);
  return {
    t: 0,
    present: true,
    head: { nose: at(x, p.nose), leftEar: ears.l, rightEar: ears.r },
    shoulders: pair(p.shoulderX, p.shoulderY),
    ...(hips.l.y <= 1 ? { hips } : {}),
    wrists: {},
    hands: {},
  };
}

/** Wrist positions an arm can take that the camera sees, across the chest with the elbow bent, and beside the body. */
export function* wristPlaces(c: Camera, distance: number, side: "l" | "r", x = 0): Generator<Vec2> {
  const at = project(c, distance);
  const out = side === "l" ? -1 : 1;
  for (let r = 0.1; r <= PERSON.arm + 1e-9; r += 0.01) {
    for (let a = -80; a <= 90; a += 2) {
      const p = at(x + out * (PERSON.shoulderX + r * Math.sin(a * RAD)), PERSON.shoulderY - r * Math.cos(a * RAD));
      if (p.x >= 0 && p.x <= 1 && p.y <= 1) yield p;
    }
  }
}
