import { expect, test } from "vitest";
import { sixteenthDur } from "../../src/engine/tala";
import { snapHit } from "../../src/demo/snap";

const BPM = 90, D = sixteenthDur(BPM), START = 10;

test("an early hit waits for its beat", () => {
  expect(snapHit(START + D - 0.04, START + D - 0.02, START, BPM)).toBeCloseTo(START + D);
});
test("a late hit sounds at once, never a grid slot later", () => {
  const now = START + D + 0.08;
  expect(snapHit(START + D + 0.05, now, START, BPM)).toBe(now);
});
test("no hit ever waits more than half a sixteenth", () => {
  for (let i = 0; i < 400; i++) {
    const g = START + i * 0.0137;
    for (const lag of [0, 0.03, 0.06, 0.1]) {
      const now = g + lag, at = snapHit(g, now, START, BPM);
      expect(at).toBeGreaterThanOrEqual(now);
      expect(at - now).toBeLessThanOrEqual(D / 2 + 1e-9);
    }
  }
});
