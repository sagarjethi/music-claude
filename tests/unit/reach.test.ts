import { describe, expect, it } from "vitest";
import { MIN_SHOULDERS, computeLayout, fitOf, hitTest, toStage, type Fit, type Layout } from "../../src/layout/stageLayout";
import { BAITHAK } from "../../src/templates/baithak";
import { LAPTOP, PHONE, WIDE_LAPTOP, stand, viewOf, wristPlaces, type Camera } from "../fixtures/person";
import { look, lookAndFit, shareThatSounds, type Scene } from "../fixtures/scene";

const DRUMS = [
  ["baya", "l"],
  ["dayan", "r"],
] as const;

/** The drawn head with its gold edge, in stage pixels. Half sizes are from tabla-pair.svg, per the 280 and 266 px a unit is. */
function head(layout: Layout, id: "baya" | "dayan") {
  const { center, scale } = layout[id]!;
  const rx = (id === "baya" ? 186 / 280 : 154 / 266) * scale;
  const ry = (id === "baya" ? 110 / 280 : 94 / 266) * scale;
  return { left: center.x - rx, right: center.x + rx, top: center.y - ry, bottom: center.y + ry };
}

/** The strokes the arm on the drum's own side can play, with the wrist where a viewer sees it. */
function strokes(camera: Camera, distance: number, layout: Layout, id: string, side: "l" | "r", x = 0): string[] {
  const view = viewOf(camera);
  const found = new Set<string>();
  for (const wrist of wristPlaces(camera, distance, side, x)) {
    const p = toStage(wrist, view);
    if (p.x < 0 || p.x > 1080) continue;
    const hit = hitTest(p, layout, BAITHAK);
    if (hit?.instrument === id) found.add(hit.zone.stroke);
  }
  return [...found].sort();
}

describe("a 1.70 m person can play both drums", () => {
  const places: [string, Camera, number][] = [
    ...[0.8, 1.0, 1.3, 1.5, 2.0, 3.0, 4.5].map((d): [string, Camera, number] => [`laptop at ${d} m`, LAPTOP, d]),
    ...[1.0, 1.3, 1.9, 2.8].map((d): [string, Camera, number] => [`phone at ${d} m`, PHONE, d]),
  ];
  it.each(places)("%s", (_name, camera, distance) => {
    const layout = computeLayout(stand(camera, distance), BAITHAK, null, viewOf(camera));
    expect(Object.keys(layout).sort()).toEqual(["baya", "dayan"]);
    const baya = head(layout, "baya");
    const dayan = head(layout, "dayan");
    // The part of the frame no platform covers (visual spec, section 5).
    for (const h of [baya, dayan]) {
      expect(h.left).toBeGreaterThanOrEqual(60 - 1e-6);
      expect(h.right).toBeLessThanOrEqual(930 + 1e-6);
      expect(h.top).toBeGreaterThanOrEqual(250 - 1e-6);
      expect(h.bottom).toBeLessThanOrEqual(1500 + 1e-6);
    }
    expect(dayan.left).toBeGreaterThan(baya.right);
    for (const [id, side] of DRUMS) {
      expect(strokes(camera, distance, layout, id, side)).toEqual(expect.arrayContaining(id === "baya" ? ["ge", "ke"] : ["na", "tin"]));
    }
  });
});

/** Laptop and phone distances a player is likely to try. */
const LAPTOP_AT = [1.0, 1.3, 1.5, 2.0, 2.5, 3.0];
const PHONE_AT = [1.0, 1.2, 1.3, 1.9, 2.5];
const PLACES: [string, Scene][] = [
  ...LAPTOP_AT.map((distance): [string, Scene] => [`laptop at ${distance} m`, { camera: LAPTOP, distance }]),
  ...PHONE_AT.map((distance): [string, Scene] => [`phone at ${distance} m`, { camera: PHONE, distance }]),
];
const allRight = (f: Fit) => f.head && f.shoulders && f.instruments;
const sounding = (scene: Scene) => Math.min(shareThatSounds(scene, "baya"), shareThatSounds(scene, "dayan"));

describe("ordinary strikes, 20 cm and 2.5 m/s at 30 fps", () => {
  it.each(PLACES)("%s: they sound on the right drum, or the player counts as too far", (_name, scene) => {
    const { fit } = lookAndFit(scene);
    expect(allRight(fit)).toBe(true);
    const inRange = scene.distance <= (scene.camera === LAPTOP ? 2.0 : 1.2);
    expect(fit.shoulderWidth >= MIN_SHOULDERS).toBe(inRange);
    if (inRange) expect(sounding(scene)).toBeGreaterThanOrEqual(0.9);
    else expect(sounding(scene)).toBeLessThan(0.9);
  });

  it("MIN_SHOULDERS is where they start to get lost, on every camera", () => {
    for (const camera of [LAPTOP, WIDE_LAPTOP, PHONE]) {
      const width = (distance: number) => lookAndFit({ camera, distance }).fit.shoulderWidth;
      // The furthest place that still counts as near enough.
      let distance = 1;
      while (width(distance + 0.01) >= MIN_SHOULDERS) distance += 0.01;
      expect(sounding({ camera, distance })).toBeGreaterThanOrEqual(0.9);
      expect(sounding({ camera, distance: distance * 1.1 })).toBeLessThan(0.9);
    }
  });
});

describe("fitOf", () => {
  const fitted = { head: true, shoulders: true, instruments: true, offCentre: false };

  it.each(PLACES)("a player in the middle fits, %s", (_name, scene) => expect(lookAndFit(scene).fit).toMatchObject(fitted));

  it("0.7 m from a laptop is too close, and moving to the middle would not help", () => {
    for (const x of [0, 0.1]) expect(lookAndFit({ camera: LAPTOP, distance: 0.7, x }).fit).toMatchObject({ shoulders: false, offCentre: false });
  });

  it.each([
    ["laptop, one shoulder off the stage", { camera: LAPTOP, distance: 1.3, x: 0.2 }],
    ["laptop, to the left", { camera: LAPTOP, distance: 1.5, x: -0.25 }],
    // The tracker drops both shoulders when one is out of the picture, so only the head is left to judge by.
    ["phone, one shoulder out of the picture", { camera: PHONE, distance: 1.0, x: 0.2 }],
  ] as [string, Scene][])("a player beside the middle is off-centre: %s", (_name, scene) => {
    const { fit } = lookAndFit(scene);
    expect(allRight(fit)).toBe(false);
    expect(fit.offCentre).toBe(true);
  });

  it("shoulders the tracker loses for a player in the middle are not called off-centre", () => {
    const frame = look({ camera: PHONE, distance: 1.0 });
    delete frame.shoulders;
    expect(fitOf(frame, {}, BAITHAK, viewOf(PHONE))).toMatchObject({ shoulders: false, offCentre: false });
  });

  it("a phone on the floor does not fit when the hands get to almost nothing of the drums", () => {
    for (const [cameraHeight, distance] of [[0.3, 0.5], [0.3, 0.6], [0.3, 0.7], [0.45, 0.5], [0.45, 0.6]] as const) {
      const scene = { camera: PHONE, distance, cameraHeight };
      const { fit } = lookAndFit(scene);
      // Near enough by size, so only the reach can tell.
      expect(fit.shoulderWidth).toBeGreaterThanOrEqual(MIN_SHOULDERS);
      expect(sounding(scene)).toBeLessThan(0.9);
      expect(fit.instruments).toBe(false);
    }
  });

  it.each([
    ["phone 0.6 m high", PHONE, 0.6, [0.8, 0.9, 1.0]],
    ["phone on a table", PHONE, 0.8, [0.7, 0.9, 1.1]],
    ["laptop on a low table", LAPTOP, 0.75, [1.0, 1.5]],
    ["laptop on a desk", LAPTOP, 0.95, [1.0, 1.5, 2.0]],
  ] as [string, Camera, number, number[]][])("%s fits, and the strikes sound", (_name, camera, cameraHeight, distances) => {
    for (const distance of distances) {
      const scene = { camera, distance, cameraHeight };
      expect(lookAndFit(scene).fit).toMatchObject(fitted);
      expect(sounding(scene)).toBeGreaterThanOrEqual(0.9);
    }
  });

  it("nobody fits without a body or instruments", () => {
    expect(fitOf({ t: 0, present: false, wrists: {}, hands: {} }, {}, BAITHAK, viewOf(LAPTOP))).toEqual({
      head: false,
      shoulders: false,
      instruments: false,
      offCentre: false,
      shoulderWidth: 0,
    });
  });
});
