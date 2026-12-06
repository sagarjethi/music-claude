import { describe, expect, it } from "vitest";
import { StrikeDetector, type HandSample, type HitTest } from "../../src/demo/strikeDetector";

/**
 * Stage geometry like the app: a drum skin is an ellipse around (706, 1266) (the dayan), rim and centre
 * rings share the "tabla:" prefix. A typical laptop player's hand measures about 166 stage px wrist to
 * knuckle (a hand about 12% of a 640x480 frame, drawn at 2.16x).
 */
const DRUM = { cx: 706, cy: 1266, rx: 150, ry: 85 };
const hitTest: HitTest = (x, y) => {
  const d = ((x - DRUM.cx) / DRUM.rx) ** 2 + ((y - DRUM.cy) / DRUM.ry) ** 2;
  if (d > 1) return null;
  return d < 0.4 ? "tabla:zone-dayan-center" : "tabla:zone-dayan-rim";
};
const HAND = 166;
const FPS = 30;

/** A fingertip path sampled at 30 fps from (x, y0) to (x, y1) over `seconds`, then held still for `holdS`. */
function path(key: string, x: number, y0: number, y1: number, seconds: number, t0 = 0, holdS = 0.5): HandSample[] {
  const n = Math.round(seconds * FPS), hold = Math.round(holdS * FPS);
  const out: HandSample[] = [];
  for (let i = 0; i <= n + hold; i++) {
    const f = Math.min(1, i / n);
    const y = y0 + (y1 - y0) * f;
    out.push({ key, x, y, my: y, handPx: HAND, capMs: t0 + (i * 1000) / FPS });
  }
  return out;
}

function run(samples: HandSample[]) {
  const det = new StrikeDetector(hitTest);
  return samples.flatMap((s) => det.update([s]));
}

describe("StrikeDetector: playing like a person, not a robot", () => {
  it("strikes when the hand moves down onto the drum at a natural speed", () => {
    // From the chest (y 1000) down onto the skin (y 1266) in 0.35 s: about 760 px/s, a normal reach.
    const strikes = run(path("Right", 706, 1000, 1266, 0.35));
    expect(strikes).toHaveLength(1);
    expect(strikes[0]!.zone.startsWith("tabla:")).toBe(true);
  });

  it("strikes when the hand slides onto the drum from the side", () => {
    const det = new StrikeDetector(hitTest);
    const strikes: ReturnType<typeof det.update> = [];
    for (let i = 0; i <= 12; i++) {
      const x = 400 + (306 * i) / 12;
      strikes.push(...det.update([{ key: "Right", x, y: 1266, my: 1266, handPx: HAND, capMs: (i * 1000) / FPS }]));
    }
    expect(strikes).toHaveLength(1);
  });

  it("does not re-trigger while the hand rests on the drum", () => {
    const strikes = run(path("Right", 706, 1000, 1266, 0.35, 0, 2));
    expect(strikes).toHaveLength(1);
  });

  it("strikes again after lifting off and coming back down", () => {
    const down1 = path("Right", 706, 1000, 1266, 0.3, 0, 0.1);
    const t1 = down1[down1.length - 1]!.capMs;
    const up = path("Right", 706, 1266, 1050, 0.25, t1 + 33, 0.05);
    const t2 = up[up.length - 1]!.capMs;
    const down2 = path("Right", 706, 1050, 1266, 0.3, t2 + 33, 0.2);
    expect(run([...down1, ...up, ...down2])).toHaveLength(2);
  });

  it("does not strike when the hand moves around above the drum", () => {
    expect(run(path("Right", 706, 900, 1100, 0.4))).toHaveLength(0);
  });

  it("does not double-trigger crossing from rim to centre on the same drum", () => {
    // Enters at the rim, keeps sliding inward to the centre.
    expect(run(path("Right", 706, 1100, 1266, 0.5))).toHaveLength(1);
  });

  it("ignores tracking jitter while resting on the skin", () => {
    const det = new StrikeDetector(hitTest);
    const strikes = [] as ReturnType<typeof det.update>;
    strikes.push(...path("Right", 706, 1000, 1266, 0.3, 0, 0).flatMap((s) => det.update([s])));
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    for (let i = 0; i < 90; i++) {
      const y = 1266 + rnd() * 10, x = 706 + rnd() * 10;
      strikes.push(...det.update([{ key: "Right", x, y, my: y, handPx: HAND, capMs: 400 + (i * 1000) / FPS }]));
    }
    expect(strikes).toHaveLength(1);
  });

  it("lifting a little and flicking down while staying on the skin strikes again", () => {
    const land = path("Right", 706, 1000, 1266, 0.3, 0, 0.2);
    const t1 = land[land.length - 1]!.capMs;
    const lift = path("Right", 706, 1266, 1200, 0.2, t1 + 33, 0.05); // stays inside the skin (top edge at 1181)
    const t2 = lift[lift.length - 1]!.capMs;
    const flick = path("Right", 706, 1200, 1266, 0.08, t2 + 33, 0.2);
    expect(run([...land, ...lift, ...flick])).toHaveLength(2);
  });

  it("a fast flick still strikes once", () => {
    expect(run(path("Right", 706, 1150, 1266, 0.07))).toHaveLength(1);
  });

  it("both hands strike two drums at once", () => {
    const det = new StrikeDetector((x, y) => (x < 500 ? (Math.hypot(x - 300, y - 1266) < 120 ? "tabla:zone-baya-open" : null) : hitTest(x, y)));
    const left = path("Left", 300, 1000, 1266, 0.3);
    const right = path("Right", 706, 1000, 1266, 0.3);
    const strikes = left.flatMap((l, i) => det.update([l, right[i]!]));
    expect(strikes.map((s) => s.key).sort()).toEqual(["Left", "Right"]);
  });
});
