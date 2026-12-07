/**
 * The person of person.ts in a room, in three dimensions: a camera at any height, tilted the way one is to show the
 * head, and arms that reach forward. For tests that need strikes, or a camera that does not look straight ahead.
 * Metres; x to the right of the screen, y up from the floor, z from the body towards the camera.
 */
import { GestureEngine } from "../../src/gestures/detectors.ts";
import { HipLine, computeLayout, fitOf, hitTest, toStage, type Fit, type Layout } from "../../src/layout/stageLayout.ts";
import { BAITHAK } from "../../src/templates/baithak.ts";
import type { BodyFrame, Vec2 } from "../../src/tracking/bodyFrame.ts";
import { PERSON, viewOf, type Camera } from "./person.ts";

type Vec3 = readonly [x: number, y: number, z: number];

export interface Scene {
  camera: Camera;
  distance: number;
  /** How high the camera stands. Default: chest height. */
  cameraHeight?: number;
  /** How far right of the middle the person stands. */
  x?: number;
}

export const DRUMS = { baya: "l", dayan: "r" } as const;
type Drum = keyof typeof DRUMS;

const RAD = Math.PI / 180;
const inPicture = (p: Vec2): boolean => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

/** Room to normalized mirrored camera coordinates, with the camera tilted to leave 8 percent of air over the head. */
function projector({ camera, distance, cameraHeight = 1.2 }: Scene): (p: Vec3) => Vec2 {
  const halfHeight = camera.height(1) / 2;
  const tilt = Math.atan2(1.75 - cameraHeight, distance) - Math.atan(halfHeight * 0.84);
  return ([x, y, z]) => {
    const up = y - cameraHeight;
    const ahead = distance - z;
    const depth = ahead * Math.cos(tilt) + up * Math.sin(tilt);
    const rise = up * Math.cos(tilt) - ahead * Math.sin(tilt);
    return { x: 0.5 + x / depth / (2 * halfHeight * camera.aspect), y: 0.5 - rise / depth / (2 * halfHeight) };
  };
}

/** What the tracker sees of the person. Points outside the picture are missing. */
export function look(scene: Scene): BodyFrame {
  const at = projector(scene);
  const x = scene.x ?? 0;
  const pair = (half: number, y: number) => {
    const p = { l: at([x - half, y, 0]), r: at([x + half, y, 0]) };
    return inPicture(p.l) && inPicture(p.r) ? p : undefined;
  };
  const nose = at([x, PERSON.nose, 0.1]);
  const ears = pair(PERSON.ears, PERSON.nose + 0.01);
  const shoulders = pair(PERSON.shoulderX, PERSON.shoulderY);
  const hips = pair(PERSON.hipX, PERSON.hipY);
  return {
    t: 0,
    present: true,
    ...(inPicture(nose) && ears ? { head: { nose, leftEar: ears.l, rightEar: ears.r } } : {}),
    ...(shoulders ? { shoulders } : {}),
    ...(hips ? { hips } : {}),
    wrists: {},
    hands: {},
  };
}

export function lookAndFit(scene: Scene): { frame: BodyFrame; layout: Layout; fit: Fit } {
  const frame = look(scene);
  const view = viewOf(scene.camera);
  const layout = computeLayout(frame, BAITHAK, null, view);
  return { frame, layout, fit: fitOf(frame, layout, BAITHAK, view) };
}

/** Every place the wrist of `drum`'s own arm can be where the camera and a viewer see it. */
export function* wrists(scene: Scene, drum: Drum): Generator<{ room: Vec3; stage: Vec2 }> {
  const at = projector(scene);
  const side = DRUMS[drum] === "l" ? -1 : 1;
  const x = (scene.x ?? 0) + side * PERSON.shoulderX;
  for (let r = 0.25; r <= 0.97; r += 0.06) {
    for (let forward = 5; forward <= 75; forward += 7) {
      for (let out = -60; out <= 80; out += 5) {
        const flat = r * PERSON.arm * Math.cos(forward * RAD);
        const room: Vec3 = [
          x + side * flat * Math.sin(out * RAD),
          PERSON.shoulderY - flat * Math.cos(out * RAD),
          r * PERSON.arm * Math.sin(forward * RAD),
        ];
        const p = at(room);
        const stage = toStage(p, viewOf(scene.camera));
        if (inPicture(p) && stage.x >= 0 && stage.x <= 1080) yield { room, stage };
      }
    }
  }
}

/** Smallest-jerk motion from 0 to 1, how a hand moves from rest to rest. */
const glide = (u: number): number => {
  const k = Math.min(1, Math.max(0, u));
  return k ** 3 * (10 - 15 * k + 6 * k ** 2);
};
/** An ordinary strike: 20 cm down in 150 ms, 2.5 m/s at its fastest. */
const LIFT = 0.2;
const DOWN_MS = 150;
const HOLD_MS = 100;
const UP_MS = 200;
const PERIOD_MS = 570;
const STRIKES = 120;
/** Tracking noise on every point, in picture heights. */
const NOISE = 0.002;

/**
 * The share of ordinary strikes at 30 fps that sound on `drum`, through the real gesture detector, layout and hit
 * test. The hand aims for the open skin of the baya and the middle ring of the dayan. Same result every time.
 */
export function shareThatSounds(scene: Scene, drum: Drum): number {
  const view = viewOf(scene.camera);
  const at = projector(scene);
  const still = look(scene);
  const target = computeLayout(still, BAITHAK, null, view)[drum];
  if (!target) return 0;
  const aim = { x: target.center.x + (drum === "baya" ? -0.2 : 0.28) * target.scale, y: target.center.y };
  const far = (p: Vec2) => Math.hypot(p.x - aim.x, p.y - aim.y);
  let spot: { room: Vec3; stage: Vec2 } | undefined;
  for (const w of wrists(scene, drum)) if (!spot || far(w.stage) < far(spot.stage)) spot = w;
  if (!spot) return 0;

  let seed = 1;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const noise = () => NOISE * Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
  const shake = (p: Vec2): Vec2 => ({ x: p.x + noise() / scene.camera.aspect, y: p.y + noise() });
  const shakePair = (p: { l: Vec2; r: Vec2 }) => ({ l: shake(p.l), r: shake(p.r) });

  const gestures = new GestureEngine();
  const hips = new HipLine();
  const sounded = new Set<number>();
  const start = 600;
  let layout: Layout | null = null;
  for (let t = 0; t < start + STRIKES * PERIOD_MS + 400; t += (1000 / 30) * (0.95 + 0.1 * random())) {
    const n = Math.floor((t - start) / PERIOD_MS);
    const into = t - start - n * PERIOD_MS;
    const lift = n < 0 || n >= STRIKES ? 1 : into < DOWN_MS ? 1 - glide(into / DOWN_MS) : glide((into - DOWN_MS - HOLD_MS) / UP_MS);
    const wrist = at([spot.room[0], spot.room[1] + LIFT * lift, spot.room[2]]);
    const frame: BodyFrame = {
      ...still,
      t,
      ...(still.shoulders ? { shoulders: shakePair(still.shoulders) } : {}),
      ...(still.hips ? { hips: shakePair(still.hips) } : {}),
      wrists: inPicture(wrist) ? { [DRUMS[drum]]: shake(wrist) } : {},
    };
    layout = computeLayout(hips.update(frame, view), BAITHAK, layout, view);
    for (const i of gestures.update(frame)) {
      if (i.type !== "strike") continue;
      const strike = Math.round((i.t - start - DOWN_MS) / PERIOD_MS);
      const late = Math.abs(i.t - start - DOWN_MS - strike * PERIOD_MS);
      if (strike < 0 || strike >= STRIKES || late >= 140) continue;
      if (hitTest(toStage(i.at, view), layout, BAITHAK)?.instrument === drum) sounded.add(strike);
    }
  }
  return sounded.size / STRIKES;
}
