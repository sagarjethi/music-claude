import { describe, expect, it } from "vitest";
import { StandingGuide, type Advice } from "../../src/layout/standing";
import type { BodyFrame } from "../../src/tracking/bodyFrame";
import { LAPTOP, PHONE, WIDE_LAPTOP, type Camera } from "../fixtures/person";
import { DRUM_IDS, look, measure, shaker, shareThatSounds, type Scene } from "../fixtures/scene";

const FRAME_MS = 1000 / 30;

/**
 * Feeds the guide with noisy tracking at 30 fps, 0.2 percent of the picture's height on every point, for `seconds`.
 * Returns everything it says, a new entry whenever it changes.
 */
function listen(at: (t: number) => Scene, seconds: number, edit: (f: BodyFrame) => void = () => {}): (Advice | null)[] {
  const guide = new StandingGuide();
  const { shake, shakePair } = shaker(at(0).camera);
  const said: (Advice | null)[] = [];
  for (let t = 0; t < seconds * 1000; t += FRAME_MS) {
    const scene = at(t / 1000);
    const f = look(scene);
    if (f.head) f.head = { nose: shake(f.head.nose), leftEar: shake(f.head.leftEar), rightEar: shake(f.head.rightEar) };
    if (f.shoulders) f.shoulders = shakePair(f.shoulders);
    if (f.hips) f.hips = shakePair(f.hips);
    edit(f);
    guide.update(t, measure(scene, f).standing);
    if (said.length === 0 || said.at(-1) !== guide.advice) said.push(guide.advice);
  }
  return said;
}
/** What it has settled on after five seconds. */
const advice = (scene: Scene, edit?: (f: BodyFrame) => void) => listen(() => scene, 5, edit).at(-1);
const on = (camera: Camera, distance: number, rest: Partial<Scene> = {}): Scene => ({ camera, distance, ...rest });
const cases = (camera: Camera, distances: number[], rest: Partial<Scene> = {}) =>
  distances.map((d): [string, Scene] => [`${camera === PHONE ? "phone" : camera === LAPTOP ? "laptop" : "wide laptop"} ${d} m ${JSON.stringify(rest)}`, on(camera, d, rest)]);

describe("StandingGuide", () => {
  it.each([
    ...cases(LAPTOP, [1.0, 1.3, 1.5, 1.8, 1.9]),
    ...cases(LAPTOP, [1.0, 1.5, 1.9], { cameraHeight: 0.95 }),
    ...cases(LAPTOP, [1.0, 1.5], { cameraHeight: 0.75 }),
    ...cases(WIDE_LAPTOP, [1.0, 1.5]),
    ...cases(PHONE, [0.7, 1.0, 1.15]),
    ...cases(PHONE, [0.7, 0.9, 1.1], { cameraHeight: 0.8 }),
  ])("has nothing to say to a player in a good place: %s", (_name, scene) => expect(advice(scene)).toBeNull());

  // A high camera and a lean forward shorten the trunk, a turn narrows the shoulders. None of them is in the way.
  it.each([
    ...cases(PHONE, [0.9, 1.0], { cameraHeight: 1.4, tall: 1.5 }),
    ...cases(PHONE, [1.0, 1.1], { cameraHeight: 1.6 }),
    ...cases(PHONE, [1.1, 1.2], { lean: 20 }),
    ...cases(LAPTOP, [1.8, 1.95], { lean: 30 }),
    ...cases(PHONE, [1.0, 1.15], { turn: 30 }),
    ...cases(PHONE, [1.0, 1.15], { turn: 45 }),
    ...cases(LAPTOP, [1.5, 1.8], { turn: 30 }),
    ...cases(LAPTOP, [1.5, 1.8], { turn: -45 }),
  ])("leaves alone who can play all the same: %s", (_name, scene) => {
    expect(advice(scene)).toBeNull();
    // With the hand at least at one natural depth.
    for (const drum of DRUM_IDS) expect(Math.max(...[0.05, 0.2, 0.3].map((z) => shareThatSounds(scene, drum, z) ?? 0))).toBeGreaterThanOrEqual(0.9);
  });

  it.each([
    ...cases(LAPTOP, [2.3, 2.5, 3.0, 4.0, 4.5]),
    ...cases(WIDE_LAPTOP, [2.5, 4.0]),
    ...cases(PHONE, [1.5, 1.9, 2.5, 2.8, 3.5]),
    ...cases(LAPTOP, [2.6, 4.5], { x: 0.3 }),
    ...cases(PHONE, [1.9], { turn: 45 }),
    ...cases(PHONE, [2.5], { cameraHeight: 0.3 }),
  ])("calls who is too far closer, however far: %s", (_name, scene) => expect(advice(scene)).toBe("closer"));

  it.each([...cases(LAPTOP, [0.5, 0.7]), ...cases(LAPTOP, [0.7], { x: 0.15 }), ...cases(PHONE, [0.4])])("sends who is too close back: %s", (_name, scene) =>
    expect(advice(scene)).toBe("back"),
  );

  it.each([
    ...cases(LAPTOP, [1.3, 1.5], { x: 0.25 }),
    ...cases(LAPTOP, [1.5], { x: -0.25 }),
    // One shoulder out of the picture: the tracker drops both, and only the head is left to judge by.
    ...cases(PHONE, [1.0], { x: 0.2 }),
  ])("asks who stands beside the middle to move there: %s", (_name, scene) => expect(advice(scene)).toBe("middle"));

  it.each([...cases(PHONE, [0.5, 0.6, 0.7, 0.8], { cameraHeight: 0.3 }), ...cases(PHONE, [0.5, 0.6], { cameraHeight: 0.45 })])(
    "asks for a higher camera where no hand can get to the drums: %s",
    (_name, scene) => {
      expect(advice(scene)).toBe("raise");
      for (const drum of DRUM_IDS) expect(shareThatSounds(scene, drum, 0.2)).toBeNull();
    },
  );

  it("does not call shoulders the tracker lost off-centre", () => {
    expect(advice(on(PHONE, 1.0), (f) => delete f.shoulders)).toBe("back");
  });

  it("falls back to its first line when nobody is there", () => {
    const guide = new StandingGuide();
    for (let t = 0; t < 2000; t += FRAME_MS) guide.update(t, null);
    expect(guide.advice).toBe("back");
  });

  it("stays calm for a minute at every edge, with noise and 2 cm of sway", () => {
    /** Most changes over a minute at any place from `from` to `to`, a centimetre apart. The first words do not count. */
    const worst = (place: (v: number, sway: number) => Scene, from: number, to: number) => {
      let most = 0;
      for (let v = from; v <= to; v += 0.01) most = Math.max(most, listen((t) => place(v, 0.02 * Math.sin(t / 0.9)), 60).length - 1);
      return most;
    };
    const changes = {
      laptopFar: worst((d, sway) => on(LAPTOP, d + sway), 1.86, 2.08),
      phoneFar: worst((d, sway) => on(PHONE, d + sway), 1.14, 1.32),
      laptopNear: worst((d, sway) => on(LAPTOP, d + sway), 0.74, 0.86),
      phoneNear: worst((d, sway) => on(PHONE, d + sway), 0.42, 0.54),
      laptopNearAside: worst((d, sway) => on(LAPTOP, d + sway, { x: 0.07 }), 0.76, 0.96),
      laptopSide: worst((x, sway) => on(LAPTOP, 1.3, { x: x + sway }), 0.06, 0.18),
      lowPhone: worst((d, sway) => on(PHONE, d + sway, { cameraHeight: 0.45 }), 0.64, 0.84),
    };
    for (const n of Object.values(changes)) expect(n, JSON.stringify(changes)).toBeLessThanOrEqual(2);
  }, 60_000);

  it.each([
    [LAPTOP, 4.5, 1.3],
    [PHONE, 3.5, 1.0],
  ] as const)("says one thing to someone who walks in, then nothing (%#)", (camera, from, to) => {
    expect(listen((t) => on(camera, Math.max(to, from - 0.5 * t)), 12)).toEqual(["back", "closer", null]);
  });
});
