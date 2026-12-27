import { describe, expect, it } from "vitest";
import { Judge, judge } from "../../src/modes/judge";

describe("judge", () => {
  it.each([
    [1.06, 0, "perfect"],
    [1.13, 0, "good"],
    [1.2, 0, "miss"],
    [0.94, 0, "perfect"],
    [0.87, 0, "good"],
    [0.8, 0, "miss"],
    // Hits of this player register 80 ms late.
    [1.14, 80, "perfect"],
    [1.0, 80, "good"],
    [0.9, 80, "miss"],
  ])("a hit at %f s on a note at 1 s with offset %i ms is %s", (hit, offset, result) => {
    expect(judge(hit, 1, offset)).toBe(result);
  });

  it.each([0, 1, 7.3, 1234.567, 36000.1])("counts exactly 70 ms as perfect and exactly 140 ms as good, at %f s", (note) => {
    for (const side of [-1, 1]) {
      expect(judge(note + side * 0.07, note, 0)).toBe("perfect");
      expect(judge(note + side * 0.0701, note, 0)).toBe("good");
      expect(judge(note + side * 0.14, note, 0)).toBe("good");
      expect(judge(note + side * 0.1401, note, 0)).toBe("miss");
    }
  });
});

const rim = (time: number) => ({ time, zoneId: "rim" });

describe("Judge", () => {
  it("judges a hit by its note and reports how late it was after the offset", () => {
    const j = new Judge([rim(1), rim(2)], 50);
    const hit = j.hit(2.06, "rim");
    expect(hit).toMatchObject({ note: 1, result: "perfect" });
    expect(hit?.deltaMs).toBeCloseTo(10);
  });

  it("misses a note that is never hit once 140 ms have passed, and only once", () => {
    const j = new Judge([rim(1)], 0);
    expect(j.expire(1.14)).toEqual([]);
    expect(j.expire(1.141)).toMatchObject([{ note: 0, result: "miss" }]);
    expect(j.expire(2)).toEqual([]);
    expect(j.hit(1.1, "rim")).toBeNull();
  });

  it("keeps a late player's note open for as long as their hits count", () => {
    const j = new Judge([rim(1)], 100);
    expect(j.expire(1.23)).toEqual([]);
    expect(j.hit(1.23, "rim")).toMatchObject({ result: "good" });
  });

  it("does not use up a note on a wrong zone", () => {
    const j = new Judge([rim(1)], 0);
    expect(j.hit(1, "centre")).toBeNull();
    expect(j.hit(1.02, "rim")).toMatchObject({ note: 0, result: "perfect" });
  });

  it("takes any of the zones a note accepts", () => {
    const j = new Judge([{ ...rim(1), accepts: ["rim", "centre"] }], 0);
    expect(j.hit(1, "other")).toBeNull();
    expect(j.hit(1, "centre")).toMatchObject({ note: 0, result: "perfect" });
  });

  it("gives a hit the nearest open note, and the next hit the one left over", () => {
    const j = new Judge([rim(1), rim(1.2)], 0);
    expect(j.hit(1.09, "rim")).toMatchObject({ note: 0 });
    expect(j.hit(1.1, "rim")).toMatchObject({ note: 1 });
    expect(j.hit(1.11, "rim")).toBeNull();
    const k = new Judge([rim(1), rim(1.2)], 0);
    expect(k.hit(1.11, "rim")).toMatchObject({ note: 1 });
    expect(k.hit(1.12, "rim")).toMatchObject({ note: 0 });
  });

  it("judges two notes at one time on two drums separately", () => {
    const j = new Judge([rim(1), { time: 1, zoneId: "bass" }], 0);
    expect(j.hit(1.1, "bass")).toMatchObject({ note: 1, result: "good" });
    expect(j.hit(1.12, "bass")).toBeNull();
    expect(j.hit(1.01, "rim")).toMatchObject({ note: 0, result: "perfect" });
    expect(j.done).toBe(true);
  });

  /** One note a second; "p", "g" and "m" say how each is played. */
  const played = (how: string) => {
    const j = new Judge([...how].map((_, i) => rim(i)), 0);
    [...how].forEach((c, i) => {
      if (c !== "m") j.hit(i + (c === "p" ? 0 : 0.1), "rim");
      j.expire(i + 0.5);
    });
    return j;
  };

  it("scores a perfect hit 1 and a good hit a half, over all notes", () => {
    expect(played("ppgm").summary()).toEqual({ accuracy: 0.625, bestStreak: 3, grade: "C", total: 4, perfect: 2, good: 1, miss: 1, strays: 0 });
  });

  it.each([
    ["p".repeat(18) + "gg", "S"], // 0.95
    ["p".repeat(17) + "ggg", "A"], // 0.925
    ["p".repeat(17) + "mmm", "A"], // 0.85
    ["p".repeat(16) + "gmmm", "B"], // 0.825
    ["p".repeat(14) + "m".repeat(6), "B"], // 0.7
    ["p".repeat(13) + "g" + "m".repeat(6), "C"], // 0.675
  ])("grades %s as %s", (how, grade) => {
    expect(played(how).summary().grade).toBe(grade);
  });

  it("counts extra hits as strays without lowering the accuracy", () => {
    const j = new Judge([rim(1)], 0);
    j.hit(0.5, "rim");
    j.hit(1, "rim");
    j.hit(1.01, "rim");
    expect(j.summary()).toMatchObject({ accuracy: 1, strays: 2 });
  });

  it("knows the accuracy so far and the running streak", () => {
    expect(played("").accuracySoFar).toBeNull();
    const j = new Judge([rim(1), rim(2), rim(3), rim(4)], 0);
    expect([j.accuracySoFar, j.streak]).toEqual([null, 0]);
    j.hit(1, "rim");
    j.hit(2.1, "rim");
    expect([j.accuracySoFar, j.streak]).toEqual([0.75, 2]);
    j.expire(3.5);
    expect([j.accuracySoFar, j.streak]).toEqual([0.5, 0]);
    expect(j.summary().bestStreak).toBe(2);
  });

  it("counts streaks in the order of the notes when a miss comes to light after the next hit", () => {
    const j = new Judge([rim(1), rim(1.2), rim(2)], 0);
    j.hit(1.2, "rim");
    j.expire(1.15);
    j.hit(2, "rim");
    expect(j.summary()).toMatchObject({ miss: 1, bestStreak: 2 });
    expect(j.streak).toBe(2);
  });

  it("has nothing to score in an empty chart", () => {
    expect(new Judge([], 0).summary()).toMatchObject({ accuracy: 0, bestStreak: 0, grade: "C", total: 0 });
  });
});
