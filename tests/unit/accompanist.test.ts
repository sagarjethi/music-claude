import { describe, expect, it } from "vitest";
import { Accompanist, type Reaction } from "../../src/demo/accompanist";

/** 100 BPM: one sixteenth is 0.15 s, one beat 0.6 s, one cycle 9.6 s. */
const S = 0.15;
const make = () => new Accompanist(() => S);
const hit = (t: number, pos: number, strokes: string[] = ["Na"], vel = 0.8) => ({ t, pos, strokes, vel });
const kinds = (rs: Reaction[]) => rs.map((r) => r.kind);

describe("Accompanist manjira", () => {
  it("answers a strong Dha on Sam with one manjira on the next beat", () => {
    const a = make();
    expect(a.onPlayerHit(hit(10, 0, ["Dha"], 0.7))).toEqual([{ kind: "manjira", at: 10 + 4 * S }]);
  });

  it("accepts Dha as na + ge together and a slightly early Sam", () => {
    const a = make();
    // pos 63.6 is Sam played early: the next beat is beat 2 of the new cycle.
    expect(a.onPlayerHit(hit(10, 63.6, ["na", "ge"], 0.9))).toEqual([{ kind: "manjira", at: 10 + 4.4 * S }]);
  });

  it("ignores a soft Dha, a Dha off Sam, and other strokes on Sam", () => {
    const a = make();
    expect(a.onPlayerHit(hit(10, 0, ["Dha"], 0.59))).toEqual([]);
    expect(a.onPlayerHit(hit(11, 4, ["Dha"], 0.9))).toEqual([]);
    expect(a.onPlayerHit(hit(12, 0, ["Na"], 0.9))).toEqual([]);
  });

  it("fires at most once per cycle, again on the next Sam", () => {
    const a = make();
    expect(kinds(a.onPlayerHit(hit(10, 0, ["Dha"])))).toEqual(["manjira"]);
    expect(a.onPlayerHit(hit(10.2, 0.4, ["Dha"]))).toEqual([]);
    // Next Sam, 0.1 s early.
    expect(kinds(a.onPlayerHit(hit(10 + 64 * S - 0.1, 63.4, ["Dha"])))).toEqual(["manjira"]);
  });
});

describe("Accompanist melodyAnswer", () => {
  /** Plays n eighth notes (2 sixteenths apart) from t0, returns the time of the last one. */
  function burst(a: Accompanist, n: number, t0 = 10): number {
    let t = t0;
    for (let i = 0; i < n; i++) {
      a.onPlayerHit(hit(t, (i * 2) % 64));
      if (i < n - 1) t += 2 * S;
    }
    return t;
  }
  /** Ticks every 50 ms over [from, to], collecting melodyAnswers. */
  function answers(a: Accompanist, from: number, to: number): Reaction[] {
    const out: Reaction[] = [];
    for (let t = from; t <= to + 1e-9; t += 0.05) {
      out.push(...a.tick(t, t + 0.3, t + 5).filter((r) => r.kind === "melodyAnswer"));
    }
    return out;
  }

  it("answers exactly once after a burst of 6 strokes and a 1-beat silence", () => {
    const a = make();
    const last = burst(a, 6);
    expect(answers(a, last, last + 4 * S - 0.01)).toEqual([]);
    const got = answers(a, last + 4 * S, last + 3);
    expect(got).toHaveLength(1);
    // Scheduled on the next beat the clock reported at that tick.
    expect(got[0]).toEqual({ kind: "melodyAnswer", at: expect.closeTo(last + 4 * S + 0.3, 6) as number });
  });

  it("does not answer 5 strokes, or steady quarter notes", () => {
    const a = make();
    const last = burst(a, 5);
    expect(answers(a, last, last + 2)).toEqual([]);
    const b = make();
    let t = 10;
    for (let i = 0; i < 12; i++, t += 4 * S) b.onPlayerHit(hit(t, (i * 4) % 64));
    expect(answers(b, t - 4 * S, t + 2)).toEqual([]);
  });

  it("answers at most once per cycle", () => {
    const a = make();
    let last = burst(a, 6);
    expect(answers(a, last, last + 1)).toHaveLength(1);
    last = burst(a, 6, last + 1.5);
    expect(answers(a, last, last + 1)).toHaveLength(0);
    // A burst after a full cycle is answered, and the skipped one never arrives late.
    last = burst(a, 6, 10 + 64 * S + 1);
    expect(answers(a, last, last + 1)).toHaveLength(1);
  });
});

describe("Accompanist tihaiResponse", () => {
  it("answers a fast run of 8 strokes within 1.5 beats with one tihai to the next Sam", () => {
    const a = make();
    const out: Reaction[] = [];
    // 12 strokes, 0.75 sixteenth apart, starting at pos 20.
    for (let i = 0; i < 12; i++) out.push(...a.onPlayerHit(hit(10 + i * 0.75 * S, 20 + i * 0.75)));
    expect(out).toHaveLength(1);
    // Fired on the 8th stroke (pos 25.25): the next Sam is 38.75 sixteenths later.
    expect(out[0]).toEqual({ kind: "tihaiResponse", at: expect.closeTo(10 + 7 * 0.75 * S + 38.75 * S, 6) as number });
  });

  it("fires exactly once for a run of straight sixteenths", () => {
    const a = make();
    const out: Reaction[] = [];
    for (let i = 0; i < 16; i++) out.push(...a.onPlayerHit(hit(10 + i * S, i)));
    // Fired on the 8th sixteenth (pos 7): the next Sam is 57 sixteenths later.
    expect(out).toEqual([{ kind: "tihaiResponse", at: expect.closeTo(10 + 7 * S + 57 * S, 6) as number }]);
  });

  it("does not fire for 8 strokes spread over 2.5 beats", () => {
    const a = make();
    const out: Reaction[] = [];
    for (let i = 0; i < 8; i++) out.push(...a.onPlayerHit(hit(10 + (i * 10 * S) / 7, (i * 10) / 7)));
    expect(kinds(out)).not.toContain("tihaiResponse");
  });

  it("lands on the Sam after next when the run ends too close to Sam", () => {
    const a = make();
    const out: Reaction[] = [];
    for (let i = 0; i < 8; i++) out.push(...a.onPlayerHit(hit(10 + i * 0.5 * S, 58 + i * 0.5)));
    // Last stroke at pos 61.5: 2.5 sixteenths is too short, so 66.5 sixteenths ahead.
    expect(out).toEqual([{ kind: "tihaiResponse", at: expect.closeTo(10 + 3.5 * S + 66.5 * S, 6) as number }]);
  });
});

describe("Accompanist droneSwell", () => {
  function levels(a: Accompanist, from: number, to: number): number[] {
    const out: number[] = [];
    for (let t = from; t <= to + 1e-9; t += 0.05) {
      for (const r of a.tick(t, t + 0.3, t + 5)) if (r.kind === "droneSwell") out.push(r.level);
    }
    return out;
  }

  it("rises with playing density, then decays to 0 when idle, at most every 0.5 s", () => {
    const a = make();
    let t = 10;
    const ticks: number[] = [];
    const lv: number[] = [];
    // Eighth notes for one cycle, ticking every 50 ms.
    for (let i = 0; i < 32; i++) {
      a.onPlayerHit(hit(t, (i * 2) % 64));
      for (let k = 0; k < 6; k++) {
        const tt = t + k * 0.05;
        for (const r of a.tick(tt, tt + 0.1, tt + 5)) {
          if (r.kind === "droneSwell") {
            ticks.push(tt);
            lv.push(r.level);
          }
        }
      }
      t += 2 * S;
    }
    expect(lv.length).toBeGreaterThan(5);
    for (let i = 1; i < lv.length; i++) expect(lv[i]!).toBeGreaterThan(lv[i - 1]!);
    for (let i = 1; i < ticks.length; i++) expect(ticks[i]! - ticks[i - 1]!).toBeGreaterThanOrEqual(0.5 - 1e-9);
    const peak = lv[lv.length - 1]!;
    expect(peak).toBeGreaterThan(0.5);
    expect(peak).toBeLessThanOrEqual(1);
    // Idle for two cycles: the level only falls, and reaches 0.
    const decay = levels(a, t, t + 2 * 64 * S + 1);
    for (let i = 1; i < decay.length; i++) expect(decay[i]!).toBeLessThan(decay[i - 1]!);
    expect(decay[decay.length - 1]).toBe(0);
  });

  it("denser playing gives a higher level, capped at 1", () => {
    const run = (gap: number) => {
      const a = make();
      let t = 10;
      for (; t < 10 + 2 * 64 * S; t += gap * S) a.onPlayerHit(hit(t, 0));
      return levels(a, t, t).at(-1);
    };
    expect(run(4)).toBeLessThan(run(2)!);
    expect(run(1)).toBe(1);
  });

  it("reports nothing while idle from the start", () => {
    expect(levels(make(), 0, 5)).toEqual([]);
  });
});
