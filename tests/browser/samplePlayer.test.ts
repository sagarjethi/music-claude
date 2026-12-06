import { expect, test } from "vitest";
import { SamplePlayer, type SampleBank } from "../../src/demo/samples";

const SR = 44100;

/** A 1 s constant tone buffer, so any sound in a window shows up as a clear peak. */
function toneBank(ctx: BaseAudioContext): SampleBank {
  const b = ctx.createBuffer(1, SR, SR);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = 0.5 * Math.sin((2 * Math.PI * 220 * i) / SR);
  return new Map([["tone", b]]);
}

function peak(data: Float32Array, from: number, to: number): number {
  let p = 0;
  for (let i = Math.floor(from * SR); i < Math.min(data.length, Math.floor(to * SR)); i++) p = Math.max(p, Math.abs(data[i] ?? 0));
  return p;
}

test("a new note in the same group chokes the ringing one", async () => {
  const ctx = new OfflineAudioContext(1, SR * 2, SR);
  const p = new SamplePlayer(ctx, toneBank(ctx));
  p.play(ctx.destination, "tone", 0, 1, { group: "dayan" });
  p.play(ctx.destination, "tone", 0.3, 0, { group: "dayan" }); // silent second note: only the choke is audible
  const d = (await ctx.startRendering()).getChannelData(0);
  expect(peak(d, 0.1, 0.25)).toBeGreaterThan(0.4);
  expect(peak(d, 0.45, 0.9)).toBeLessThan(0.01);
});

test("notes in different groups ring together (Dha = dayan + baya)", async () => {
  const ctx = new OfflineAudioContext(1, SR * 2, SR);
  const p = new SamplePlayer(ctx, toneBank(ctx));
  p.play(ctx.destination, "tone", 0, 1, { group: "dayan" });
  p.play(ctx.destination, "tone", 0.3, 0, { group: "baya" });
  const d = (await ctx.startRendering()).getChannelData(0);
  expect(peak(d, 0.45, 0.9)).toBeGreaterThan(0.4);
});

test("a player stroke cancels backing already scheduled on that drum", async () => {
  const ctx = new OfflineAudioContext(1, SR * 2, SR);
  const p = new SamplePlayer(ctx, toneBank(ctx));
  p.play(ctx.destination, "tone", 0.5, 1, { group: "dayan", source: "backing", maxDur: 0.3 });
  p.play(ctx.destination, "tone", 0.45, 0, { group: "dayan", source: "player" });
  const d = (await ctx.startRendering()).getChannelData(0);
  expect(peak(d, 0.5, 0.8)).toBeLessThan(0.01);
});

test("backing right after a player stroke on the same drum is dropped", async () => {
  const ctx = new OfflineAudioContext(1, SR * 2, SR);
  const p = new SamplePlayer(ctx, toneBank(ctx));
  p.play(ctx.destination, "tone", 0.4, 0, { group: "dayan", source: "player" });
  p.play(ctx.destination, "tone", 0.45, 1, { group: "dayan", source: "backing" });
  const d = (await ctx.startRendering()).getChannelData(0);
  expect(peak(d, 0.45, 1.2)).toBeLessThan(0.01);
});

test("cancelFrom silences the rest of a replaced phrase", async () => {
  const ctx = new OfflineAudioContext(1, SR * 2, SR);
  const p = new SamplePlayer(ctx, toneBank(ctx));
  p.play(ctx.destination, "tone", 1.0, 1, { group: "melody", maxDur: 0.3 });
  p.cancelFrom("melody", 0.5);
  const d = (await ctx.startRendering()).getChannelData(0);
  expect(peak(d, 0.95, 1.4)).toBeLessThan(0.01);
});
