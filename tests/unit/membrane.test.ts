import { describe, expect, test } from "vitest";
import { Membrane, PLAIN_MODES, TABLA_MODES, besselJ, headPoint, strikeTone } from "../../src/demo/membrane";

test("besselJ matches known values", () => {
  expect(besselJ(0, 0)).toBeCloseTo(1, 6);
  expect(besselJ(0, 1)).toBeCloseTo(0.765198, 5);
  expect(besselJ(1, 1)).toBeCloseTo(0.440051, 5);
  expect(besselJ(2, 5)).toBeCloseTo(0.046565, 5);
});

test("every mode is still at the rim, where the skin is tied down", () => {
  for (const m of TABLA_MODES) expect(Math.abs(besselJ(m.m, m.k))).toBeLessThan(1e-3);
});

test("the loaded tabla skin rings in whole-number overtones, a plain skin does not (Raman)", () => {
  for (const m of TABLA_MODES) expect(m.ratio).toBe(Math.round(m.ratio));
  expect(PLAIN_MODES.find((m) => m.m === 1 && m.n === 1)!.ratio).toBeCloseTo(1.594, 2);
});

describe("a struck skin", () => {
  const peakAt = (s: Membrane, t: number) => {
    let p = 0;
    for (let r = 0; r < 1; r += 0.1) for (let a = 0; a < 6.28; a += 0.3) p = Math.max(p, Math.abs(s.height(r, a, t)));
    return p;
  };
  test("starts pushed down at rest shape, moves, and dies away", () => {
    const s = new Membrane(TABLA_MODES);
    expect(s.active(0)).toBe(false);
    s.strike(1, 0.3, 0, 1);
    expect(peakAt(s, 1.02)).toBeGreaterThan(0.1);
    expect(peakAt(s, 2.6)).toBeLessThan(0.05);
    expect(s.active(5)).toBe(false);
  });
  test("a centre hit moves the skin the same all the way round; an off-centre hit does not", () => {
    const c = new Membrane(PLAIN_MODES), o = new Membrane(PLAIN_MODES);
    c.strike(0, 0, 0, 1); o.strike(0, 0.6, 0, 1);
    expect(c.height(0.5, 0, 0.03)).toBeCloseTo(c.height(0.5, Math.PI, 0.03), 6);
    expect(Math.abs(o.height(0.5, 0, 0.03) - o.height(0.5, Math.PI, 0.03))).toBeGreaterThan(0.02);
  });
  test("a damped stroke dies sooner than an open one", () => {
    const open = new Membrane(TABLA_MODES), damped = new Membrane(TABLA_MODES);
    open.strike(0, 0.3, 0, 1); damped.strike(0, 0.3, 0, 1, true);
    expect(peakAt(damped, 0.4)).toBeLessThan(peakAt(open, 0.4) * 0.5);
  });
  test("a rush of strikes stays bounded", () => {
    const s = new Membrane(TABLA_MODES);
    for (let i = 0; i < 200; i++) s.strike(i * 0.02, 0.4, i, 1);
    expect(peakAt(s, 4)).toBeLessThan(4);
  });
});

test("strikeTone: harder and nearer the rim is brighter", () => {
  expect(strikeTone(1, 0.5)).toBeGreaterThan(strikeTone(0.4, 0.5));
  expect(strikeTone(0.6, 0.9)).toBeGreaterThan(strikeTone(0.6, 0.1));
});

test("headPoint gives radius and angle on a tilted head", () => {
  const p = headPoint({ x: 100, y: 50, rx: 40, ry: 20 }, 100, 60);
  expect(p.r).toBeCloseTo(0.5); expect(p.a).toBeCloseTo(Math.PI / 2);
});
