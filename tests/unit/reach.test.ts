import { describe, expect, it } from "vitest";
import { MIN_SIZE } from "../../src/layout/standing";
import { computeLayout, hitTest, toStage, type Layout } from "../../src/layout/stageLayout";
import { BAITHAK } from "../../src/templates/baithak";
import { LAPTOP, PHONE, WIDE_LAPTOP, stand, viewOf, wristPlaces, type Camera } from "../fixtures/person";
import { DRUM_IDS, measure, shareThatSounds, type Scene } from "../fixtures/scene";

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

/** The hand this far in front of the body: hanging beside it, a little forward, and with the elbow well bent. */
const DEPTHS = [0.05, 0.2, 0.3];
/** The worst share of ordinary strikes over both drums and every depth the arm gets to. */
function worstShare(scene: Scene): number {
  const shares = DRUM_IDS.flatMap((drum) => DEPTHS.map((z) => shareThatSounds(scene, drum, z))).filter((s) => s !== null);
  return shares.length ? Math.min(...shares) : 0;
}

describe("ordinary strikes, 20 cm and 2.5 m/s at 30 fps", () => {
  it.each([
    ["laptop", LAPTOP, [1.0, 1.3, 1.5, 2.0]],
    ["wide laptop", WIDE_LAPTOP, [1.0, 1.5, 1.75]],
    ["phone", PHONE, [0.7, 1.0, 1.2]],
  ] as [string, Camera, number[]][])("sound on the right drum inside the range of a %s", (_name, camera, distances) => {
    for (const distance of distances) {
      expect(measure({ camera, distance }).standing!.size).toBeGreaterThanOrEqual(MIN_SIZE);
      expect(worstShare({ camera, distance })).toBeGreaterThanOrEqual(0.9);
    }
  });

  it("get lost soon below MIN_SIZE, and not above it, on every camera", () => {
    for (const camera of [LAPTOP, WIDE_LAPTOP, PHONE]) {
      let distance = 1;
      while (measure({ camera, distance: distance + 0.01 }).standing!.size >= MIN_SIZE) distance += 0.01;
      expect(worstShare({ camera, distance })).toBeGreaterThanOrEqual(0.9);
      expect(worstShare({ camera, distance: distance * 1.1 })).toBeLessThan(0.9);
    }
  });
});
