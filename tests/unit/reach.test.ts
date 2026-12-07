import { describe, expect, it } from "vitest";
import { computeLayout, fitOf, hitTest, toStage, type Layout } from "../../src/layout/stageLayout";
import { BAITHAK } from "../../src/templates/baithak";
import { LAPTOP, PHONE, stand, viewOf, wristPlaces, type Camera } from "../fixtures/person";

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

describe("fitOf", () => {
  const fit = (camera: Camera, distance: number, x = 0) => {
    const f = stand(camera, distance, x);
    const view = viewOf(camera);
    return fitOf(f, computeLayout(f, BAITHAK, null, view), BAITHAK, view);
  };
  const FITS = { head: true, shoulders: true, instruments: true };

  it.each([1.0, 1.3, 1.5, 2.0, 3.0, 4.5])("a player %s m from a laptop fits", (d) => expect(fit(LAPTOP, d)).toEqual(FITS));
  it.each([1.0, 1.3, 1.9, 2.8])("a player %s m from a phone fits", (d) => expect(fit(PHONE, d)).toEqual(FITS));

  it("0.8 m from a laptop is too close: shoulders 1097 px apart do not fit a stage 1080 px wide", () => {
    expect(fit(LAPTOP, 0.8).shoulders).toBe(false);
  });

  it("a player at the side of the picture does not fit, though the camera sees all of them", () => {
    expect(fit(LAPTOP, 1.5, 0.3)).not.toEqual(FITS);
  });

  it("nobody fits without a body or instruments", () => {
    expect(fitOf({ t: 0, present: false, wrists: {}, hands: {} }, {}, BAITHAK, viewOf(LAPTOP))).toEqual({ head: false, shoulders: false, instruments: false });
  });
});
