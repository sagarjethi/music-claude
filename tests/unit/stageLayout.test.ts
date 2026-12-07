import { expect, test } from "vitest";
import type { BodyFrame, Vec2 } from "../../src/tracking/bodyFrame";
import { DEFAULT_STAGE, HipLine, computeLayout, hitTest, toStage, type Layout } from "../../src/layout/stageLayout";
import { TEMPLATES } from "../../src/templates";
import type { Template } from "../../src/templates";

const baithak = TEMPLATES.find((t) => t.id === "baithak")!;

/**
 * A person centred at x 0.5 with the given shoulder width (normalized video x); hips are 0.6 of that, 0.15 lower.
 * On the default 16:9 camera cropped to 9:16, x 0.33 to 0.67 is on stage.
 */
function body(shoulderWidth: number, opts: { hips?: boolean; shoulders?: boolean } = {}): BodyFrame {
  const half = shoulderWidth / 2;
  const f: BodyFrame = { t: 0, present: true, wrists: {}, hands: {} };
  if (opts.shoulders !== false) f.shoulders = { l: { x: 0.5 - half, y: 0.4 }, r: { x: 0.5 + half, y: 0.4 } };
  if (opts.hips !== false) f.hips = { l: { x: 0.5 - half * 0.6, y: 0.55 }, r: { x: 0.5 + half * 0.6, y: 0.55 } };
  return f;
}

/** A stage point at instrument-local (lx, ly), where the head is 1.0 wide, mapped through the layout. */
function at(layout: Layout, id: string, lx: number, ly: number): Vec2 {
  const e = layout[id]!;
  return { x: e.center.x + lx * e.scale, y: e.center.y + ly * e.scale };
}

/** Runs `n` frames with the shoulders lost, starting from a fully tracked layout. */
function lose(n: number): Layout {
  let layout = computeLayout(body(0.06), baithak, null);
  for (let i = 0; i < n; i++) layout = computeLayout(body(0.06, { shoulders: false }), baithak, layout);
  return layout;
}

test("toStage maps the video centre to the stage centre and keeps square pixels", () => {
  expect(toStage({ x: 0.5, y: 0.5 }, DEFAULT_STAGE)).toEqual({ x: 540, y: 960 });
  // Cover fit: a 16:9 video 1920 high is 3413.33 wide, so 0.1 of video width is 16/9 times 0.1 of its height.
  const c = toStage({ x: 0.5, y: 0.5 }, DEFAULT_STAGE);
  const right = toStage({ x: 0.6, y: 0.5 }, DEFAULT_STAGE);
  const down = toStage({ x: 0.5, y: 0.5 + 0.1 * (16 / 9) }, DEFAULT_STAGE);
  expect(right.x - c.x).toBeCloseTo(341.333, 2);
  expect(down.y - c.y).toBeCloseTo(right.x - c.x, 6);
  // A video narrower than the stage covers by width instead.
  expect(toStage({ x: 0, y: 0.5 }, { width: 1080, height: 1920, videoAspect: 0.5 })).toEqual({ x: 0, y: 960 });
});

test("dayan sits right of baya", () => {
  const layout = computeLayout(body(0.06), baithak, null);
  expect(layout.dayan!.center.x).toBeGreaterThan(layout.baya!.center.x);
});

test("the reference player puts the tabla heads where the visual spec places them", () => {
  // Reference player from the spec's mockup: shoulders (446, 800)-(634, 800), hips (482, 1090)-(598, 1090).
  const view = { width: 1080, height: 1920, videoAspect: 1080 / 1920 };
  const norm = (x: number, y: number): Vec2 => ({ x: x / 1080, y: y / 1920 });
  const f: BodyFrame = {
    t: 0,
    present: true,
    shoulders: { l: norm(446, 800), r: norm(634, 800) },
    hips: { l: norm(482, 1090), r: norm(598, 1090) },
    wrists: {},
    hands: {},
  };
  const layout = computeLayout(f, baithak, null, view);
  expect(layout.baya!.center.x).toBeCloseTo(341, -0.5);
  expect(layout.baya!.center.y).toBeCloseTo(1151, -0.5);
  expect(layout.dayan!.center.x).toBeCloseTo(767, -0.5);
  expect(layout.dayan!.center.y).toBeCloseTo(1153, -0.5);
});

test("scale tracks shoulder width: stepping back makes the drums smaller", () => {
  const near = computeLayout(body(0.066), baithak, null);
  const far = computeLayout(body(0.033), baithak, null);
  expect(far.dayan!.scale).toBeCloseTo(near.dayan!.scale / 2);
  expect(far.baya!.scale).toBeLessThan(near.baya!.scale);
});

test("a tilted shoulder line gives the same shoulder width as a level one", () => {
  const level = computeLayout(body(0.06), baithak, null);
  const tilted = body(0.06);
  // Same pixel length 0.06 * 3413.33 = 204.8, rotated 30 degrees about the shoulder midpoint.
  const half = 204.8 / 2;
  const k = 1920; // stage pixels per normalized video y, and per normalized video x / (16 / 9)
  const dx = (half * Math.cos(Math.PI / 6)) / (k * (16 / 9));
  const dy = (half * Math.sin(Math.PI / 6)) / k;
  tilted.shoulders = { l: { x: 0.5 - dx, y: 0.4 + dy }, r: { x: 0.5 + dx, y: 0.4 - dy } };
  expect(computeLayout(tilted, baithak, null).dayan!.scale).toBeCloseTo(level.dayan!.scale, 6);
});

test("close to the camera the drums stop growing", () => {
  expect(computeLayout(body(0.2), baithak, null).dayan!.scale).toBe(computeLayout(body(0.1), baithak, null).dayan!.scale);
});

test("without hips the drums hang below the shoulders, where an adult's hips would put them", () => {
  // Hips as far down and as wide as the estimate takes them to be, for a shoulder width of 0.06 * 3413.33 = 204.8.
  const seen = body(0.06);
  const y = 0.4 + (204.8 * (0.49 / 0.36)) / 1920;
  const half = 0.03 * (0.22 / 0.36);
  seen.hips = { l: { x: 0.5 - half, y }, r: { x: 0.5 + half, y } };
  const guessed = computeLayout(body(0.06, { hips: false }), baithak, null);
  const tracked = computeLayout(seen, baithak, null);
  for (const id of ["baya", "dayan"]) {
    expect(guessed[id]!.alpha).toBe(1);
    expect(guessed[id]!.center.x).toBeCloseTo(tracked[id]!.center.x, 6);
    expect(guessed[id]!.center.y).toBeCloseTo(tracked[id]!.center.y, 6);
  }
});

test("a player at either edge still has both drums apart and in order", () => {
  for (const x of [0.2, 0.35, 0.65, 0.8]) {
    const f = body(0.12);
    for (const pair of [f.shoulders!, f.hips!]) for (const p of [pair.l, pair.r]) p.x += x - 0.5;
    const { baya, dayan } = computeLayout(f, baithak, null);
    // Half the drawn heads, from tabla-pair.svg.
    const [b, d] = [(186 / 280) * baya!.scale, (154 / 266) * dayan!.scale];
    expect(baya!.center.x - b).toBeGreaterThanOrEqual(60 - 1e-6);
    expect(dayan!.center.x - d).toBeGreaterThan(baya!.center.x + b);
    expect(dayan!.center.x + d).toBeLessThanOrEqual(930 + 1e-6);
  }
});

test("hips that come and go move the drums over 300 ms, never in one jump", () => {
  const line = new HipLine();
  const at = (t: number, hips: boolean) => computeLayout(line.update({ ...body(0.06, { hips }), t }, DEFAULT_STAGE), baithak, null).dayan!.center;
  const ends = { seen: computeLayout(body(0.06), baithak, null).dayan!.center, guessed: computeLayout(body(0.06, { hips: false }), baithak, null).dayan!.center };
  const travel = Math.hypot(ends.seen.x - ends.guessed.x, ends.seen.y - ends.guessed.y);
  expect(travel).toBeGreaterThan(5);
  let t = 0;
  let last = at(t, true);
  expect(last.y).toBeCloseTo(ends.seen.y, 6);
  // Lost for half a second, back for a tenth, lost again, back for good.
  for (const [until, hips] of [[500, false], [600, true], [700, false], [1200, true]] as const) {
    while (t < until) {
      t += 20;
      const now = at(t, hips);
      // 20 ms of a 300 ms blend is a fifteenth of the way.
      expect(Math.hypot(now.x - last.x, now.y - last.y)).toBeLessThanOrEqual(travel / 15 + 0.01);
      last = now;
      if (t === 340 || t === 1020) expect(now.y).toBeCloseTo(hips ? ends.seen.y : ends.guessed.y, 6);
    }
  }
  expect(last.y).toBeCloseTo(ends.seen.y, 6);
});

test("missing shoulders with hips present also keeps the previous place and fades", () => {
  const seen = computeLayout(body(0.06), baithak, null);
  const lost = computeLayout(body(0.06, { shoulders: false }), baithak, seen);
  expect(lost.baya!.center).toEqual(seen.baya!.center);
  expect(lost.baya!.scale).toBe(seen.baya!.scale);
  expect(lost.baya!.alpha).toBe(0.9);
});

test("missing shoulders with no previous layout places nothing (no NaN)", () => {
  expect(computeLayout(body(0.06, { shoulders: false }), baithak, null)).toEqual({});
});

test("after 10 lost frames alpha is exactly 0 and the drum cannot be hit", () => {
  const layout = lose(10);
  expect(layout.dayan!.alpha).toBe(0);
  expect(hitTest(at(layout, "dayan", 0, 0), layout, baithak)).toBeNull();
});

test("a drum faded to alpha 0.4 is not hittable; at 0.5 it still is", () => {
  const faded = lose(6);
  expect(faded.dayan!.alpha).toBe(0.4);
  expect(hitTest(at(faded, "dayan", 0, 0), faded, baithak)).toBeNull();
  const half = lose(5);
  expect(hitTest(at(half, "dayan", 0, 0), half, baithak)?.zone.stroke).toBe("te");
});

test("hitting the dayan centre plays tin, the rim plays na, the syahi te", () => {
  const layout = computeLayout(body(0.06), baithak, null);
  const centre = hitTest(at(layout, "dayan", 0.3, 0), layout, baithak);
  expect(centre?.instrument).toBe("dayan");
  expect(centre?.zone.id).toBe("zone-dayan-center");
  expect(centre?.zone.stroke).toBe("tin");
  expect(hitTest(at(layout, "dayan", 0.45, 0), layout, baithak)?.zone.stroke).toBe("na");
  expect(hitTest(at(layout, "dayan", 0, 0.05), layout, baithak)?.zone.stroke).toBe("te");
});

test("a wrist mapped from 16:9 video hits the dayan centre zone just inside its top edge", () => {
  const layout = computeLayout(body(0.06), baithak, null);
  const centreZone = baithak.instruments.find((i) => i.id === "dayan")!.zones.find((z) => z.id === "zone-dayan-center")!;
  const target = at(layout, "dayan", 0, -(centreZone.shape.ry - 0.001));
  // Invert the cover fit to get the wrist in normalized video space, then map it back as a caller would.
  const k = 1920;
  const wrist = { x: 0.5 + (target.x - 540) / (k * (16 / 9)), y: 0.5 + (target.y - 960) / k };
  expect(hitTest(toStage(wrist, DEFAULT_STAGE), layout, baithak)?.zone.id).toBe("zone-dayan-center");
});

test("the baya's off-centre syahi plays ke, the open head around it ge", () => {
  const layout = computeLayout(body(0.06), baithak, null);
  expect(hitTest(at(layout, "baya", 0.1, -0.04), layout, baithak)?.zone.stroke).toBe("ke");
  expect(hitTest(at(layout, "baya", -0.4, 0), layout, baithak)?.zone.stroke).toBe("ge");
});

test("a point exactly on a shared border goes to the inner zone, on the outer edge to the rim", () => {
  // Hand-built layout with 266 px per local unit, so local coordinates equal the SVG's px / 266 exactly.
  const layout: Layout = { dayan: { center: { x: 500, y: 1000 }, scale: 266, alpha: 1 } };
  expect(hitTest({ x: 500 + 98, y: 1000 }, layout, baithak)?.zone.id).toBe("zone-dayan-center");
  expect(hitTest({ x: 500 + 54, y: 1000 }, layout, baithak)?.zone.id).toBe("zone-dayan-syahi");
  expect(hitTest({ x: 500 + 133, y: 1000 }, layout, baithak)?.zone.id).toBe("zone-dayan-rim");
});

test("a near miss just past the rim still counts (12 percent padding)", () => {
  const layout = computeLayout(body(0.06), baithak, null);
  expect(hitTest(at(layout, "dayan", 0.53, 0), layout, baithak)?.zone.stroke).toBe("na");
});

test("a non-playable instrument is never hit", () => {
  const silent: Template = {
    ...baithak,
    instruments: baithak.instruments.map((i) => (i.id === "dayan" ? { ...i, playable: false } : i)),
  };
  const layout = computeLayout(body(0.06), silent, null);
  expect(hitTest(at(layout, "dayan", 0, 0), layout, silent)).toBeNull();
  expect(hitTest(at(layout, "baya", 0, 0), layout, silent)?.instrument).toBe("baya");
});

test("a point outside every zone returns null", () => {
  const layout = computeLayout(body(0.06), baithak, null);
  expect(hitTest(toStage({ x: 0.5, y: 0.1 }, DEFAULT_STAGE), layout, baithak)).toBeNull();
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

test("each tabla placement exposes its art pixels per local unit", () => {
  const unit = Object.fromEntries(baithak.instruments.map((i) => [i.id, i.artUnit]));
  expect(unit).toEqual({ baya: 280, dayan: 266 });
});
