import { expect, test } from "vitest";
import { Mixer } from "../../src/engine/mixer";
import { bolToStrokes } from "../../src/instruments/bols";
import { createTablaVoice } from "../../src/instruments/synth/tabla";
import { peak } from "./audioHelpers";

test("mixer limiter keeps 8 simultaneous strokes below 1.0", async () => {
  const ctx = new OfflineAudioContext(1, 44100 * 2, 44100);
  const mixer = new Mixer(ctx);
  const tabla = createTablaVoice(277.18);
  for (let i = 0; i < 8; i++) {
    for (const s of bolToStrokes("Dha")) tabla.play(ctx, mixer.bus("rhythm"), 0, s, 1);
  }
  const d = (await ctx.startRendering()).getChannelData(0);
  expect(peak(d, 0, 0.1)).toBeGreaterThan(0.3);
  expect(peak(d, 0, 2)).toBeLessThan(1);
});

test("each layer has its own bus and all reach the output", async () => {
  const ctx = new OfflineAudioContext(1, 44100 / 2, 44100);
  const mixer = new Mixer(ctx);
  const layers = ["rhythm", "drone", "melody", "player"] as const;
  expect(new Set(layers.map((l) => mixer.bus(l))).size).toBe(4);
  expect(mixer.bus("drone")).toBe(mixer.bus("drone"));
  layers.forEach((l, i) => {
    const src = new ConstantSourceNode(ctx, { offset: 0.05 });
    src.connect(mixer.bus(l));
    src.start(0.1 + i * 0.05);
    src.stop(0.1 + i * 0.05 + 0.03);
  });
  const d = (await ctx.startRendering()).getChannelData(0);
  layers.forEach((_, i) => expect(peak(d, 0.1 + i * 0.05 + 0.01, 0.1 + i * 0.05 + 0.03)).toBeGreaterThan(0.04));
});

test("reverb adds a tail only when an impulse response is set", async () => {
  async function render(withIr: boolean): Promise<Float32Array> {
    const ctx = new OfflineAudioContext(1, 44100, 44100);
    const mixer = new Mixer(ctx);
    if (withIr) {
      const ir = ctx.createBuffer(1, 44100, 44100);
      const ch = ir.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / 13000);
      mixer.setReverb(ir);
    }
    createTablaVoice(277.18).play(ctx, mixer.bus("rhythm"), 0, "te", 1);
    return (await ctx.startRendering()).getChannelData(0);
  }
  expect(peak(await render(false), 0.25, 0.5)).toBeLessThan(0.001);
  expect(peak(await render(true), 0.25, 0.5)).toBeGreaterThan(0.001);
});

test("recordTap exists only on a real AudioContext", async () => {
  expect(new Mixer(new OfflineAudioContext(1, 128, 44100)).recordTap).toBeNull();
  const live = new AudioContext();
  try {
    expect(new Mixer(live).recordTap).toBeInstanceOf(MediaStreamAudioDestinationNode);
  } finally {
    await live.close();
  }
});
