import { describe, expect, it } from "vitest";
import { QualityLadder } from "../../src/render/quality";

const feed = (q: QualityLadder, frameMs: number, totalMs: number) => {
  let changed = 0;
  for (let t = 0; t < totalMs; t += frameMs) if (q.tick(frameMs)) changed++;
  return changed;
};

describe("QualityLadder", () => {
  it("stays at full quality while frames average 30 ms or less", () => {
    const q = new QualityLadder();
    expect(feed(q, 16.7, 10_000)).toBe(0);
    expect(feed(q, 30, 10_000)).toBe(0);
    expect(q.step).toBe(0);
  });

  it("steps down one rung for every two seconds of slow frames and stops at the last rung", () => {
    const q = new QualityLadder();
    expect(feed(q, 40, 2000)).toBe(1);
    expect(q.step).toBe(1);
    expect(feed(q, 40, 2000)).toBe(1);
    expect(q.step).toBe(2);
    feed(q, 40, 20_000);
    expect(q.step).toBe(4);
  });

  it("never steps back up, so a recording keeps its look", () => {
    const q = new QualityLadder();
    feed(q, 40, 2000);
    feed(q, 10, 20_000);
    expect(q.step).toBe(1);
  });

  it("ignores stalls such as a hidden tab", () => {
    const q = new QualityLadder();
    for (let i = 0; i < 50; i++) q.tick(1000);
    expect(q.step).toBe(0);
  });
});
