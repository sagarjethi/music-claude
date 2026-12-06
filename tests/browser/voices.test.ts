import { expect, test } from "vitest";
import { createTablaVoice } from "../../src/instruments/synth/tabla";
import { peak, zeroCrossingHz } from "./audioHelpers";

const KEY = 277.18;

async function renderStroke(stroke: string, seconds = 2): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, 44100 * seconds, 44100);
  createTablaVoice(KEY).play(ctx, ctx.destination, 0, stroke, 1);
  const buf = await ctx.startRendering();
  return buf.getChannelData(0);
}

test("tabla na renders non-silent audio that decays within 1.5 s", async () => {
  const ctx = new OfflineAudioContext(1, 44100 * 2, 44100);
  createTablaVoice(277.18).play(ctx, ctx.destination, 0, "na", 1);
  const buf = await ctx.startRendering();
  const d = buf.getChannelData(0);
  expect(peak(d, 0, 0.1)).toBeGreaterThan(0.1);
  expect(peak(d, 1.5, 2)).toBeLessThan(0.01);
});

test("tin rings longer than na", async () => {
  const na = await renderStroke("na");
  const tin = await renderStroke("tin");
  expect(peak(tin, 0.4, 0.6)).toBeGreaterThan(peak(na, 0.4, 0.6) * 2);
});

test("te is a dry slap: loud attack, silent by 0.2 s", async () => {
  const te = await renderStroke("te");
  expect(peak(te, 0, 0.05)).toBeGreaterThan(0.05);
  expect(peak(te, 0.2, 2)).toBeLessThan(0.001);
});

test("tun sounds at the tuned key", async () => {
  const tun = await renderStroke("tun");
  expect(zeroCrossingHz(tun, 0.1, 0.4)).toBeCloseTo(KEY, -1);
});

test("ge glides upward about 15% over 300 ms and decays within 1 s", async () => {
  const ge = await renderStroke("ge");
  const early = zeroCrossingHz(ge, 0.04, 0.1);
  const late = zeroCrossingHz(ge, 0.32, 0.45);
  expect(early).toBeGreaterThan(85);
  expect(early).toBeLessThan(100);
  expect(late / early).toBeGreaterThan(1.08);
  expect(late).toBeCloseTo(90 * 1.15, -1);
  expect(peak(ge, 0, 0.1)).toBeGreaterThan(0.1);
  expect(peak(ge, 1, 2)).toBeLessThan(0.001);
});

test("ke is a short thump", async () => {
  const ke = await renderStroke("ke");
  expect(peak(ke, 0, 0.05)).toBeGreaterThan(0.05);
  expect(peak(ke, 0.15, 2)).toBeLessThan(0.001);
});

test("unknown strokes and zero velocity are silent", async () => {
  const ctx = new OfflineAudioContext(1, 44100, 44100);
  const tabla = createTablaVoice(KEY);
  tabla.play(ctx, ctx.destination, 0, "dhol_dagga", 1);
  tabla.play(ctx, ctx.destination, 0, "na", 0);
  const d = (await ctx.startRendering()).getChannelData(0);
  expect(peak(d, 0, 1)).toBe(0);
});
