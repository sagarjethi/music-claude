import { expect, test } from "vitest";
import { AudioEngine, type AudioEngineDeps } from "../../src/engine/audioEngine";
import { JamMode } from "../../src/modes/jam";
import { BAITHAK } from "../../src/templates/baithak";
import { peak } from "./audioHelpers";

const RATE = 44100;
const TICK = 0.025;
const SECONDS = 7;
// 240 bpm teentaal: a 4 s cycle, so a nod at 0 starts the theka on Sam at 4 s.
const TEMPLATE = { ...BAITHAK, bpm: 240 };

/** Renders a dense theka (level 3) started by a nod at 0 s, through the real mixer and voices. */
async function renderTheka(deps: AudioEngineDeps = {}): Promise<Float32Array[]> {
  const ctx = new OfflineAudioContext(2, RATE * SECONDS, RATE);
  const engine = new AudioEngine(ctx, TEMPLATE, deps);
  // Offline rendering outruns timers: stop the engine's own timer and drive the scheduler from render suspends.
  engine.scheduler.stop();
  const jam = new JamMode(engine, TEMPLATE, () => ({}));
  jam.handle({ type: "intensity", level: 3, t: 0 }, 0);
  jam.handle({ type: "nod", t: 0 }, 0);
  for (let t = TICK; t < SECONDS; t += TICK) {
    void ctx.suspend(t).then(() => {
      engine.scheduler.tick();
      void ctx.resume();
    });
  }
  const buf = await ctx.startRendering();
  engine.dispose();
  return [buf.getChannelData(0), buf.getChannelData(1)];
}

test("the scheduled theka sounds from Sam on, and not before", async () => {
  const silentDrone = { start() {}, stop() {} };
  for (const d of await renderTheka({ drone: silentDrone })) {
    expect(peak(d, 0, 3.99, RATE)).toBeLessThan(0.001);
    // The first beats of the first three vibhags.
    for (const beat of [4, 5, 6]) expect(peak(d, beat, beat + 0.05, RATE)).toBeGreaterThan(0.1);
  }
});

test("theka and drone together never clip above 0.98", async () => {
  for (const d of await renderTheka()) {
    expect(peak(d, 4, SECONDS, RATE)).toBeGreaterThan(0.1);
    expect(peak(d, 0, SECONDS, RATE)).toBeLessThanOrEqual(0.98);
  }
});
