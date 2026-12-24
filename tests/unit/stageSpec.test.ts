import { describe, expect, test } from "vitest";
import { MAX_PIXELS, placeCamera, stageSpec, type Rect, type StageSpec } from "../../src/demo/stageSpec";

/** Viewport areas left for the stage: phones, tablets, laptops, desktop, ultrawide, and landscape phones. */
const AREAS: [string, number, number][] = [
  ["phone", 390, 700], ["small phone", 320, 480], ["tablet portrait", 768, 890], ["near square", 900, 900],
  ["tablet landscape", 1024, 676], ["laptop", 1440, 806], ["desktop", 1920, 986], ["ultrawide", 3440, 1346], ["phone landscape", 844, 340],
];
const inside = (s: StageSpec, r: Rect) => r.x >= 0 && r.y >= 0 && r.x + r.w <= s.w && r.y + r.h <= s.h;
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const ringBox = (s: StageSpec): Rect => ({ x: s.ring.x - s.ring.r - 46, y: s.ring.y - s.ring.r - 46, w: 2 * (s.ring.r + 46), h: 2 * (s.ring.r + 46) });
const manjiraBox = (s: StageSpec): Rect => ({ x: s.manjira.x - s.manjira.r, y: s.manjira.y - s.manjira.r, w: 2 * s.manjira.r, h: 2 * s.manjira.r });

describe("stageSpec", () => {
  test("the reel stage stays 1080x1920 with the layout reels were designed on", () => {
    const s = stageSpec(9, 16);
    expect([s.w, s.h, s.wide]).toEqual([1080, 1920, false]);
    expect(s.niche).toEqual({ x: 220, y: 470, w: 640, h: 760 });
    expect(s.tabla).toEqual({ x: 36, y: 1080, s: 1.12 });
  });

  test("a laptop gets a landscape stage that fills it", () => {
    const s = stageSpec(1440, 806);
    expect(s.wide).toBe(true);
    expect(s.w / s.h).toBeCloseTo(1440 / 806, 2);
  });

  test.each(AREAS)("%s: fills the area and keeps everything on stage and apart", (_n, w, h) => {
    const s = stageSpec(w, h);
    const aspect = Math.min(2.7, Math.max(9 / 16, w / h));
    expect(s.w / s.h).toBeCloseTo(aspect, 2);
    for (const r of [s.niche, s.shehnai, manjiraBox(s), ringBox(s)]) expect(inside(s, r)).toBe(true);
    expect(s.tabla.x).toBeGreaterThanOrEqual(0);
    expect(s.tabla.x + 900 * s.tabla.s).toBeLessThanOrEqual(s.w + 9);
    expect(s.dhol.x + 820 * s.dhol.s).toBeLessThanOrEqual(s.w);
    expect(overlap(ringBox(s), manjiraBox(s))).toBe(false);
    expect(overlap(ringBox(s), s.shehnai)).toBe(false);
    expect(overlap(manjiraBox(s), s.shehnai)).toBe(false);
  });

  test.each(AREAS)("%s: the canvas has even pixels within the budget", (_n, w, h) => {
    const s = stageSpec(w, h);
    expect(s.pxW % 2).toBe(0);
    expect(s.pxH % 2).toBe(0);
    expect(s.pxW * s.pxH).toBeLessThanOrEqual(MAX_PIXELS * 1.01);
  });

  test("a zero-size area (hidden tab) still gives a usable stage", () => {
    expect(stageSpec(0, 0).w).toBe(1080);
  });
});

describe("placeCamera", () => {
  test.each([[1280, 720], [640, 480], [480, 640]])("wide stage, %sx%s camera: both hands can reach the manjira and the shehnai", (vw, vh) => {
    const s = stageSpec(1440, 806);
    const c = placeCamera(s, vw, vh);
    expect(c.w / c.h).toBeCloseTo(vw / vh, 5);
    if (vw > vh) {
      expect(c.x).toBeLessThan(s.shehnai.x + s.shehnai.w / 2);
      expect(c.x + c.w).toBeGreaterThan(s.manjira.x);
    }
    expect(c.x + c.w / 2).toBeCloseTo(s.w / 2, 5);
  });
  test("the reel stage places a 4:3 camera as before", () => {
    const c = placeCamera(stageSpec(9, 16), 640, 480);
    expect(c.w).toBeCloseTo(1350);
    expect(c.y + c.h).toBeCloseTo(1660);
  });
});
