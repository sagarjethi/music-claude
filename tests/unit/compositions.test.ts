import { describe, expect, it } from "vitest";
import {
  BOL_STROKES,
  COMPOSITIONS,
  bols,
  khaliOf,
  thekaFor,
  tihaiToSam,
  type Composition,
  type Form,
  type Stroke,
} from "../../src/demo/compositions";

const STROKES: readonly Stroke[] = ["na", "tin", "tun", "te", "ge", "ke"];
const CYCLE = 64;

function countForm(form: Form): number {
  return COMPOSITIONS.filter((c) => c.form === form).length;
}

/** The hits split into three groups with identical bols and rhythm, evenly spaced. */
function expectThreeEqualRepetitions(c: Composition): void {
  const n = c.hits.length;
  expect(n % 3, `${c.id} hit count divisible by 3`).toBe(0);
  const k = n / 3;
  const groups = [0, 1, 2].map((g) => c.hits.slice(g * k, (g + 1) * k));
  const starts = groups.map((g) => g[0]?.at ?? NaN);
  const shape = (g: typeof c.hits): Array<[string, number]> => g.map((h) => [h.bol, h.at - (g[0]?.at ?? 0)]);
  const [a, b, d] = groups.map(shape);
  expect(b).toEqual(a);
  expect(d).toEqual(a);
  const [s0, s1, s2] = starts as [number, number, number];
  expect(s1 - s0).toBe(s2 - s1);
}

describe("compositions library", () => {
  it("has unique ids and the required forms", () => {
    expect(new Set(COMPOSITIONS.map((c) => c.id)).size).toBe(COMPOSITIONS.length);
    expect(countForm("theka")).toBeGreaterThanOrEqual(4);
    expect(countForm("kaida")).toBeGreaterThanOrEqual(2);
    expect(countForm("rela")).toBeGreaterThanOrEqual(1);
    expect(countForm("tihai")).toBeGreaterThanOrEqual(2);
    expect(countForm("chakradar")).toBeGreaterThanOrEqual(1);
    expect(COMPOSITIONS.some((c) => c.id.includes("bedam"))).toBe(true);
    expect(COMPOSITIONS.some((c) => c.id.includes("damdar"))).toBe(true);
  });

  it("maps every bol to valid strokes", () => {
    for (const [bol, strokes] of Object.entries(BOL_STROKES)) {
      expect(strokes.length, bol).toBeGreaterThan(0);
      for (const s of strokes) expect(STROKES, bol).toContain(s);
    }
  });

  for (const c of COMPOSITIONS) {
    describe(c.id, () => {
      it("has valid strokes, in-bounds times and sorted hits", () => {
        expect(c.hits.length).toBeGreaterThan(0);
        expect(c.source.length).toBeGreaterThan(0);
        let prev = -Infinity;
        for (const h of c.hits) {
          expect(h.strokes.length).toBeGreaterThan(0);
          for (const s of h.strokes) expect(STROKES).toContain(s);
          expect(h.at).toBeGreaterThanOrEqual(0);
          if (c.landsOnSam) expect(h.at).toBeLessThanOrEqual(c.cycles * CYCLE);
          else expect(h.at).toBeLessThan(c.cycles * CYCLE);
          expect(h.at).toBeGreaterThan(prev);
          prev = h.at;
        }
        expect(Number.isInteger(c.cycles)).toBe(true);
      });

      if (c.landsOnSam) {
        it("ends exactly on sam with a bass stroke", () => {
          const last = c.hits[c.hits.length - 1];
          expect(last?.at).toBe(c.cycles * CYCLE);
          const bassy = /^Dh/.test(last?.bol ?? "") || last?.strokes.some((s) => s === "ge" || s === "ke");
          expect(bassy).toBe(true);
          expect(last?.accent).toBe(true);
        });
      }

      if (c.form === "tihai" || c.form === "chakradar") {
        it("is three equal repetitions with equal gaps", () => expectThreeEqualRepetitions(c));
      }
    });
  }
});

describe("thekaFor", () => {
  it("returns one-cycle thekas for every level, getting denser", () => {
    const levels = [0, 1, 2, 3] as const;
    const thekas = levels.map((l) => thekaFor(l));
    for (const t of thekas) {
      expect(t.form).toBe("theka");
      expect(t.cycles).toBe(1);
      expect(t.landsOnSam).toBe(false);
      expect(t.hits[0]?.at).toBe(0);
      expect(t.hits[0]?.accent).toBe(true);
    }
    const sizes = thekas.map((t) => t.hits.length);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
  });

  it("level 1 is the traditional 16-bol teentaal theka with khali on beats 9-12", () => {
    const t = thekaFor(1);
    expect(t.hits.map((h) => h.bol)).toEqual([
      "Dha", "Dhin", "Dhin", "Dha",
      "Dha", "Dhin", "Dhin", "Dha",
      "Dha", "Tin", "Tin", "Ta",
      "Ta", "Dhin", "Dhin", "Dha",
    ]);
    expect(t.hits.map((h) => h.at)).toEqual(Array.from({ length: 16 }, (_, i) => i * 4));
    // Khali: beats 10-13 (Tin Tin Ta / Ta) carry no open bass.
    for (const beat of [10, 11, 12, 13]) {
      expect(t.hits[beat - 1]?.strokes).not.toContain("ge");
    }
    expect(t.hits[0]?.strokes).toEqual(["na", "ge"]);
    expect(t.hits[1]?.strokes).toEqual(["tin", "ge"]);
  });
});

describe("tihaiToSam", () => {
  it("is a one-cycle tihai landing on the next sam", () => {
    const t = tihaiToSam();
    expect(t.form).toBe("tihai");
    expect(t.cycles).toBe(1);
    expect(t.landsOnSam).toBe(true);
    expect(t.hits[t.hits.length - 1]?.at).toBe(CYCLE);
    expect(t.hits[t.hits.length - 1]?.bol).toBe("Dha");
  });
});

describe("bol helpers", () => {
  it("expands a bol string with rests, brackets and units", () => {
    const p = bols("Dha - [Ti Ra] [Ki ta] | Tin Na", 2);
    expect(p.length).toBe(12);
    expect(p.hits.map((h) => [h.at, h.bol, h.strokes])).toEqual([
      [0, "Dha", ["na", "ge"]],
      [4, "Ti", ["te"]],
      [5, "Ra", ["te"]],
      [6, "Ki", ["ke"]],
      [7, "Ta", ["te"]],
      [8, "Tin", ["tin"]],
      [10, "Na", ["na"]],
    ]);
  });

  it("rejects unknown bols", () => {
    expect(() => bols("Dha Xyz", 1)).toThrow(/Unknown bol/);
  });

  it("mirrors a bhari phrase into khali and returns to bhari at the end", () => {
    expect(khaliOf("Dha Dha Ti Te Dha Dha Tin Na Dha Dha Ti Te Dha Dha Tin Na", 8)).toBe(
      "Ta Ta Ti Te Ta Ta Tin Na Dha Dha Ti Te Dha Dha Dhin Na",
    );
    expect(khaliOf("Dha Ge [Ti Ra] [Ki ta] Tin Na Ki Na", 2)).toBe("Ta Ke [Ti Ra] [Ki ta] Tin Na Ge Na");
  });
});
