/**
 * The person of person.ts in a room, in three dimensions: a camera at any height, tilted the way one is to show the
 * head, and arms that reach forward. For tests that need strikes, or a camera that does not look straight ahead.
 * Metres; x to the right of the screen, y up from the floor, z from the body towards the camera.
 */
import { GestureEngine } from "../../src/gestures/detectors.ts";
import { HipLine, computeLayout, fromStage, hitTest, toStage, type Layout } from "../../src/layout/stageLayout.ts";
import { standingOf, type Standing } from "../../src/layout/standing.ts";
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
  /** Their height. Default 1.70 m; everything scales with it. */
  tall?: number;
  /** Degrees the trunk leans forward from the hips. */
  lean?: number;
  /** Degrees the body is turned away from the camera. */
  turn?: number;
}

export const DRUMS = { baya: "l", dayan: "r" } as const;
type Drum = keyof typeof DRUMS;
export const DRUM_IDS: Drum[] = ["baya", "dayan"];

const RAD = Math.PI / 180;
const inPicture = (p: Vec2): boolean => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

/** Half the picture's height and the camera's tilt, which leaves 8 percent of air over the head of someone upright. */
function aimed({ camera, distance, cameraHeight = 1.2, tall = 1.7 }: Scene): { half: number; tilt: number } {
  const half = camera.height(1) / 2;
  return { half, tilt: Math.atan2(1.03 * tall - cameraHeight, distance) - Math.atan(half * 0.84) };
}

/** Room to normalized mirrored camera coordinates. */
function projector(scene: Scene): (p: Vec3) => Vec2 {
  const { half, tilt } = aimed(scene);
  const { camera, distance, cameraHeight = 1.2 } = scene;
  return ([x, y, z]) => {
    const up = y - cameraHeight;
    const ahead = distance - z;
    const depth = ahead * Math.cos(tilt) + up * Math.sin(tilt);
    const rise = up * Math.cos(tilt) - ahead * Math.sin(tilt);
    return { x: 0.5 + x / depth / (2 * half * camera.aspect), y: 0.5 - rise / depth / (2 * half) };
  };
}

/** The point `z` metres in front of the body that the camera sees at `p`: projector turned round. */
function pointAt(scene: Scene, p: Vec2, z: number): Vec3 {
  const { half, tilt } = aimed(scene);
  const { camera, distance, cameraHeight = 1.2 } = scene;
  const ahead = distance - z;
  const slope = (0.5 - p.y) * 2 * half;
  const up = (ahead * (slope * Math.cos(tilt) + Math.sin(tilt))) / (Math.cos(tilt) - slope * Math.sin(tilt));
  const depth = ahead * Math.cos(tilt) + up * Math.sin(tilt);
  return [(p.x - 0.5) * 2 * half * camera.aspect * depth, up + cameraHeight, z];
}

/** Places a joint of the upright body in the room: scaled, leaned forward about the hips, turned about its own axis. */
function poser({ x = 0, tall = 1.7, lean = 0, turn = 0 }: Scene): (p: Vec3) => Vec3 {
  const scale = tall / 1.7;
  const hip = PERSON.hipY * scale;
  return (p) => {
    const [px, py, pz] = [p[0] * scale, p[1] * scale, p[2] * scale];
    const over = Math.max(0, py - hip);
    const y = over > 0 ? hip + over * Math.cos(lean * RAD) - pz * Math.sin(lean * RAD) : py;
    const z = over > 0 ? pz * Math.cos(lean * RAD) + over * Math.sin(lean * RAD) : pz;
    return [x + px * Math.cos(turn * RAD) + z * Math.sin(turn * RAD), y, z * Math.cos(turn * RAD) - px * Math.sin(turn * RAD)];
  };
}

/** What the tracker sees of the person. Points outside the picture are missing. */
export function look(scene: Scene): BodyFrame {
  const project = projector(scene);
  const pose = poser(scene);
  const at = (p: Vec3) => project(pose(p));
  const pair = (half: number, y: number) => {
    const p = { l: at([-half, y, 0]), r: at([half, y, 0]) };
    return inPicture(p.l) && inPicture(p.r) ? p : undefined;
  };
  const nose = at([0, PERSON.nose, 0.1]);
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

/** What the app makes of a frame: where the drums are and where the player stands. */
export function measure(scene: Scene, frame: BodyFrame = look(scene)): { layout: Layout; standing: Standing | null } {
  const view = viewOf(scene.camera);
  const layout = computeLayout(frame, BAITHAK, null, view);
  return { layout, standing: standingOf(frame, layout, BAITHAK, view) };
}

/**
 * Where the hand is in the room when it strikes `drum`, `z` metres in front of the hips: on the open skin of the baya or
 * the middle ring of the dayan. Null when the arm is too short for that or the camera does not see the hand there.
 */
export function handOn(scene: Scene, drum: Drum, z: number): Vec3 | null {
  const view = viewOf(scene.camera);
  const head = computeLayout(look(scene), BAITHAK, null, view)[drum];
  if (!head) return null;
  const aim = fromStage({ x: head.center.x + (drum === "baya" ? -0.2 : 0.28) * head.scale, y: head.center.y }, view);
  if (!inPicture(aim)) return null;
  const hand = pointAt(scene, aim, z);
  const side = DRUMS[drum] === "l" ? -1 : 1;
  const shoulder = poser(scene)([side * PERSON.shoulderX, PERSON.shoulderY, 0]);
  const reach = Math.hypot(hand[0] - shoulder[0], hand[1] - shoulder[1], hand[2] - shoulder[2]);
  return reach <= (0.97 * PERSON.arm * (scene.tall ?? 1.7)) / 1.7 ? hand : null;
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

/** Deterministic noise of `size` picture heights on a point. */
export function shaker(camera: Camera, size = NOISE): { random: () => number; shake: (p: Vec2) => Vec2; shakePair: (p: { l: Vec2; r: Vec2 }) => { l: Vec2; r: Vec2 } } {
  let seed = 1;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const noise = () => size * Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
  const shake = (p: Vec2): Vec2 => ({ x: p.x + noise() / camera.aspect, y: p.y + noise() });
  return { random, shake, shakePair: (p) => ({ l: shake(p.l), r: shake(p.r) }) };
}

/**
 * The share of ordinary strikes at 30 fps that sound on `drum` with the hand `z` metres in front of the hips, through
 * the real gesture detector, layout and hit test; null when the hand cannot get there. Same result every time.
 */
export function shareThatSounds(scene: Scene, drum: Drum, z: number): number | null {
  const view = viewOf(scene.camera);
  const at = projector(scene);
  const still = look(scene);
  const hand = handOn(scene, drum, z);
  if (!hand) return null;
  const { random, shake, shakePair } = shaker(scene.camera);

  const gestures = new GestureEngine();
  const hips = new HipLine();
  const sounded = new Set<number>();
  const start = 600;
  let layout: Layout | null = null;
  for (let t = 0; t < start + STRIKES * PERIOD_MS + 400; t += (1000 / 30) * (0.95 + 0.1 * random())) {
    const n = Math.floor((t - start) / PERIOD_MS);
    const into = t - start - n * PERIOD_MS;
    const lift = n < 0 || n >= STRIKES ? 1 : into < DOWN_MS ? 1 - glide(into / DOWN_MS) : glide((into - DOWN_MS - HOLD_MS) / UP_MS);
    const wrist = at([hand[0], hand[1] + LIFT * lift, hand[2]]);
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
