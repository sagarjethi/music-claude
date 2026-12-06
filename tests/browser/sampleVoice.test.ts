import { afterEach, expect, test, vi } from "vitest";
import { createSampleVoice } from "../../src/instruments/sampleVoice";
import { peak } from "./audioHelpers";

/** A 16-bit mono WAV of a 440 Hz tone at amplitude 0.5. */
function toneWavUrl(seconds: number, sampleRate = 44100): string {
  const n = Math.floor(seconds * sampleRate);
  const view = new DataView(new ArrayBuffer(44 + n * 2));
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + n * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, Math.round(0.5 * 32767 * Math.sin((2 * Math.PI * 440 * i) / sampleRate)), true);
  return URL.createObjectURL(new Blob([view.buffer], { type: "audio/wav" }));
}

afterEach(() => vi.restoreAllMocks());

test("plays a loaded sample scaled by the shared velocity curve", async () => {
  const ctx = new OfflineAudioContext(1, 44100, 44100);
  const voice = createSampleVoice("tabla-samples", { na: toneWavUrl(0.2) });
  await voice.load?.(ctx);
  voice.play(ctx, ctx.destination, 0.1, "na", 0.5);
  const d = (await ctx.startRendering()).getChannelData(0);
  expect(peak(d, 0, 0.09)).toBe(0);
  expect(peak(d, 0.1, 0.3)).toBeGreaterThan(0.18);
  expect(peak(d, 0.1, 0.3)).toBeLessThan(0.23);
  expect(peak(d, 0.35, 1)).toBe(0);
});

test("a missing stroke is silent and logged once", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const ctx = new OfflineAudioContext(1, 44100, 44100);
  const voice = createSampleVoice("tabla-samples", { na: toneWavUrl(0.1) });
  await voice.load?.(ctx);
  voice.play(ctx, ctx.destination, 0, "tin", 1);
  voice.play(ctx, ctx.destination, 0.2, "tin", 1);
  const d = (await ctx.startRendering()).getChannelData(0);
  expect(peak(d, 0, 1)).toBe(0);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0]?.[0])).toContain("tin");
});

test("a file that fails to load leaves its stroke silent instead of throwing", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const ctx = new OfflineAudioContext(1, 44100, 44100);
  const voice = createSampleVoice("tabla-samples", { na: "/samples/does-not-exist.wav" });
  await expect(voice.load?.(ctx)).resolves.toBeUndefined();
  voice.play(ctx, ctx.destination, 0, "na", 1);
  const d = (await ctx.startRendering()).getChannelData(0);
  expect(peak(d, 0, 1)).toBe(0);
  expect(warn).toHaveBeenCalled();
});
