import { describe, expect, it } from "vitest";
import { TempoFollower } from "../../src/demo/tempo";

/** Feed onsets spaced `beatsApart` beats at `bpm`, starting at t0. Returns the next onset time. */
function play(f: TempoFollower, bpm: number, n: number, beatsApart = 1, t0 = 10): number {
  let t = t0;
  for (let i = 0; i < n; i++) {
    f.onHit(t);
    t += (60 / bpm) * beatsApart;
  }
  return t;
}

describe("TempoFollower", () => {
  it("converges on steady 100 BPM quarter notes within 1 bpm in 8 hits", () => {
    const f = new TempoFollower(90);
    play(f, 100, 8);
    expect(Math.abs(f.bpm - 100)).toBeLessThanOrEqual(1);
    expect(f.locked).toBe(true);
  });

  it("is not locked before 4 consistent intervals", () => {
    const f = new TempoFollower(100);
    play(f, 100, 4);
    expect(f.locked).toBe(false);
    f.onHit(10 + 4 * 0.6);
    expect(f.locked).toBe(true);
  });

  it("reads eighth notes at 100 BPM as 100, not 200", () => {
    const f = new TempoFollower(96);
    play(f, 100, 16, 0.5);
    expect(Math.abs(f.bpm - 100)).toBeLessThanOrEqual(1);
  });

  it("reads mixed quarters, eighths and sixteenths at one tempo", () => {
    const f = new TempoFollower(100);
    const beat = 0.6;
    let t = 10;
    for (const beats of [1, 0.5, 0.5, 0.25, 0.25, 0.5, 1, 0.5, 0.5, 2, 1, 0.25, 0.75]) {
      f.onHit(t);
      t += beat * beats;
    }
    expect(Math.abs(f.bpm - 100)).toBeLessThanOrEqual(0.5);
    expect(f.locked).toBe(true);
  });

  it("tracks a gradual accelerando from 90 to 110", () => {
    const f = new TempoFollower(90);
    let t = 10;
    const n = 48;
    for (let i = 0; i < n; i++) {
      f.onHit(t);
      t += 60 / (90 + (20 * i) / (n - 1));
      if (i > 8) expect(Math.abs(f.bpm - (90 + (20 * i) / (n - 1)))).toBeLessThan(5);
    }
    play(f, 110, 8, 1, t);
    expect(Math.abs(f.bpm - 110)).toBeLessThanOrEqual(1);
  });

  it("a single wild outlier moves it no more than 2 bpm", () => {
    const f = new TempoFollower(100);
    let t = play(f, 100, 12);
    // One stroke 0.22 s late, then back on the grid.
    f.onHit(t + 0.22);
    expect(Math.abs(f.bpm - 100)).toBeLessThanOrEqual(2);
    t += 0.6;
    for (let i = 0; i < 6; i++, t += 0.6) {
      f.onHit(t);
      expect(Math.abs(f.bpm - 100)).toBeLessThanOrEqual(2);
    }
  });

  it("moves at most 8 bpm per hit", () => {
    const f = new TempoFollower(80);
    // Sixteenths at 108 BPM: alpha 0.3 of the 28 bpm gap would be 8.4.
    f.onHit(10);
    f.onHit(10 + 60 / 108 / 4);
    expect(f.bpm).toBeCloseTo(88, 6);
  });

  it("ignores double triggers closer than 0.12 s", () => {
    const f = new TempoFollower(100);
    let t = 10;
    for (let i = 0; i < 12; i++, t += 0.6) {
      f.onHit(t);
      f.onHit(t + 0.03);
    }
    expect(Math.abs(f.bpm - 100)).toBeLessThanOrEqual(0.5);
  });

  it("clamps to the max and min tempo", () => {
    const fast = new TempoFollower(150);
    play(fast, 170, 30);
    expect(fast.bpm).toBe(160);
    const slow = new TempoFollower(82, { min: 80, max: 120 });
    play(slow, 75, 30);
    expect(slow.bpm).toBe(80);
    expect(new TempoFollower(300).bpm).toBe(160);
  });

  it("a pause longer than 2 s clears history but keeps the tempo", () => {
    const f = new TempoFollower(100);
    const t = play(f, 100, 10);
    expect(f.locked).toBe(true);
    f.onHit(t + 3);
    expect(f.locked).toBe(false);
    expect(Math.abs(f.bpm - 100)).toBeLessThanOrEqual(1);
    // Fresh history: one interval at a new tempo does not lock.
    f.onHit(t + 3 + 60 / 108);
    expect(f.locked).toBe(false);
  });

  it("reset sets the tempo and forgets history", () => {
    const f = new TempoFollower(100);
    play(f, 100, 10);
    f.reset(120);
    expect(f.bpm).toBe(120);
    expect(f.locked).toBe(false);
    play(f, 120, 3, 1, 100);
    expect(f.bpm).toBeCloseTo(120, 6);
  });
});
