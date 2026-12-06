import { expect, test } from "vitest";
import type { BodyFrame } from "../../src/tracking/bodyFrame";
import { computeLayout, hitTest, type Layout } from "../../src/layout/stageLayout";
import { TEMPLATES } from "../../src/templates";

const baithak = TEMPLATES.find((t) => t.id === "baithak")!;

/** A person centred at x 0.5 with the given shoulder width; hips are 0.7 of that, 0.3 lower. */
function body(shoulderWidth: number, opts: { hips?: boolean } = {}): BodyFrame {
  const half = shoulderWidth / 2;
  const f: BodyFrame = {
    t: 0,
    present: true,
    shoulders: { l: { x: 0.5 - half, y: 0.4 }, r: { x: 0.5 + half, y: 0.4 } },
    wrists: {},
    hands: {},
  };
  if (opts.hips !== false) f.hips = { l: { x: 0.5 - half * 0.7, y: 0.7 }, r: { x: 0.5 + half * 0.7, y: 0.7 } };
  return f;
}

test("dayan sits right of baya", () => {
  const layout = computeLayout(body(0.3), baithak, null);
  expect(layout.dayan!.center.x).toBeGreaterThan(layout.baya!.center.x);
});

test("scale tracks shoulder width: stepping back makes the drums smaller", () => {
  const near = computeLayout(body(0.3), baithak, null);
  const far = computeLayout(body(0.15), baithak, null);
  expect(far.dayan!.scale).toBeCloseTo(near.dayan!.scale / 2);
  expect(far.baya!.scale).toBeLessThan(near.baya!.scale);
});

test("missing hips keeps the previous centre at alpha 0.9, then keeps fading", () => {
  const seen = computeLayout(body(0.3), baithak, null);
  const lost = computeLayout(body(0.3, { hips: false }), baithak, seen);
  expect(lost.dayan!.center).toEqual(seen.dayan!.center);
  expect(lost.dayan!.alpha).toBeCloseTo(0.9);
  const lostAgain = computeLayout(body(0.3, { hips: false }), baithak, lost);
  expect(lostAgain.baya!.alpha).toBeCloseTo(0.8);
});

test("missing hips with no previous layout places nothing (no NaN)", () => {
  expect(computeLayout(body(0.3, { hips: false }), baithak, null)).toEqual({});
});

/** A point at instrument-local (lx, ly), where the head is 1.0 wide, mapped through the layout. */
function at(layout: Layout, id: string, lx: number, ly: number) {
  const e = layout[id]!;
  return { x: e.center.x + lx * e.scale, y: e.center.y + ly * e.scale };
}

test("hitting the dayan centre plays tin, the rim plays na, the syahi te", () => {
  const layout = computeLayout(body(0.3), baithak, null);
  const centre = hitTest(at(layout, "dayan", 0.3, 0), layout, baithak);
  expect(centre?.instrument).toBe("dayan");
  expect(centre?.zone.id).toBe("zone-dayan-center");
  expect(centre?.zone.stroke).toBe("tin");
  expect(hitTest(at(layout, "dayan", 0.45, 0), layout, baithak)?.zone.stroke).toBe("na");
  expect(hitTest(at(layout, "dayan", 0, 0.05), layout, baithak)?.zone.stroke).toBe("te");
});

test("the baya's off-centre syahi plays ke, the open head around it ge", () => {
  const layout = computeLayout(body(0.3), baithak, null);
  expect(hitTest(at(layout, "baya", 0.1, -0.04), layout, baithak)?.zone.stroke).toBe("ke");
  expect(hitTest(at(layout, "baya", -0.4, 0), layout, baithak)?.zone.stroke).toBe("ge");
});

test("a near miss just past the rim still counts (12 percent padding)", () => {
  const layout = computeLayout(body(0.3), baithak, null);
  expect(hitTest(at(layout, "dayan", 0.53, 0), layout, baithak)?.zone.stroke).toBe("na");
});

test("a point outside every zone returns null", () => {
  const layout = computeLayout(body(0.3), baithak, null);
  expect(hitTest({ x: 0.5, y: 0.1 }, layout, baithak)).toBeNull();
  expect(hitTest(at(layout, "dayan", 0.6, 0), layout, baithak)).toBeNull();
});

test("baithak patterns: teentaal theka, sparse level 0, Tirakita fills only on the last vibhag", () => {
  const p = baithak.patterns;
  expect(p[1].flat().join(" ")).toBe("Dha Dhin Dhin Dha Dha Dhin Dhin Dha Dha Tin Tin Ta Ta Dhin Dhin Dha");
  expect(p[0].flat().join(" ")).toBe("Dha - - - Dha - - - Dha - - - Ta - - -");
  for (const level of [2, 3] as const) {
    expect(p[level].slice(0, 3)).toEqual(p[1].slice(0, 3));
    expect(p[level][3]).toContain("Tirakita");
    expect(p[level].flat()).toHaveLength(16);
  }
});
