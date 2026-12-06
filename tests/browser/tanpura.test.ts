import { expect, test } from "vitest";
import { createTanpuraVoice } from "../../src/instruments/synth/tanpura";
import { autocorrelationHz, peak } from "./audioHelpers";

const KEY = 277.18;

async function render(seconds: number, play: (ctx: OfflineAudioContext) => void): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, 44100 * seconds, 44100);
  play(ctx);
  return (await ctx.startRendering()).getChannelData(0);
}

test("tanpura drone starts on time and sustains through repeated cycles", async () => {
  const d = await render(14, (ctx) => createTanpuraVoice(KEY).start(ctx, ctx.destination, 1));
  expect(peak(d, 0, 1)).toBe(0);
  for (let t = 1.5; t < 14; t += 1) expect(peak(d, t, t + 0.5)).toBeGreaterThan(0.05);
  expect(peak(d, 0, 14)).toBeLessThan(1);
});

test("the drone opens on the Pa string", async () => {
  const pa = await render(1, (ctx) => createTanpuraVoice(KEY).start(ctx, ctx.destination, 0));
  // Only the Pa string sounds in the first 1.2 s: Pa below middle Sa is 3/8 of the key.
  expect(autocorrelationHz(pa, 0.3, 0.6, 50, 500)).toBeCloseTo((KEY * 3) / 8, -1);
});

test("stop fades the drone to silence", async () => {
  const d = await render(6, (ctx) => {
    const tanpura = createTanpuraVoice(KEY);
    tanpura.start(ctx, ctx.destination, 0);
    tanpura.stop(3);
  });
  expect(peak(d, 2.5, 3)).toBeGreaterThan(0.05);
  expect(peak(d, 5, 6)).toBeLessThan(0.001);
});
