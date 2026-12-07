import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GestureEngine } from "../../src/gestures/detectors";
import type { Intent } from "../../src/gestures/intents";
import type { BodyFrame, Vec2 } from "../../src/tracking/bodyFrame";
import { glitchyRest, phases, rhythmY, rng, slowLowering, strikeY, strikesIn, wristSignal } from "./strikeSignals";

const FPS = 30;

/** A standing person in mirrored screen space: shoulders y 0.36, hips y 0.7 (mid-torso 0.53). */
const SHOULDERS = { l: { x: 0.39, y: 0.36 }, r: { x: 0.61, y: 0.36 } };
const HIPS = { l: { x: 0.43, y: 0.7 }, r: { x: 0.57, y: 0.7 } };
const HEAD = { nose: { x: 0.5, y: 0.22 }, leftEar: { x: 0.45, y: 0.21 }, rightEar: { x: 0.55, y: 0.21 } };
const L_REST: Vec2 = { x: 0.34, y: 0.62 };
const R_REST: Vec2 = { x: 0.66, y: 0.62 };

type Pose = {
  l?: Vec2;
  r?: Vec2;
  /** Hand openness 0 fist .. 1 open, per hand. */
  open?: { l?: number; r?: number };
  pinch?: { l?: number; r?: number };
  head?: BodyFrame["head"];
  present?: boolean;
};

function frame(t: number, p: Pose = {}): BodyFrame {
  if (p.present === false) return { t, present: false, wrists: {}, hands: {} };
  const l = "l" in p ? p.l : L_REST;
  const r = "r" in p ? p.r : R_REST;
  const hand = (side: "l" | "r") => ({ landmarks: [], open: p.open?.[side] ?? 1, pinch: p.pinch?.[side] ?? 1 });
  const f: BodyFrame = { t, present: true, head: p.head ?? HEAD, shoulders: SHOULDERS, hips: HIPS, wrists: {}, hands: {} };
  if (l) {
    f.wrists.l = l;
    f.hands.l = hand("l");
  }
  if (r) {
    f.wrists.r = r;
    f.hands.r = hand("r");
  }
  return f;
}

/** Frames at `fps` from `t0` (inclusive) for `ms`, with the pose a function of elapsed ms. */
function seq(t0: number, ms: number, pose: (dt: number) => Pose, fps = FPS): BodyFrame[] {
  const out: BodyFrame[] = [];
  const step = 1000 / fps;
  for (let k = 0; k * step < ms; k++) out.push(frame(t0 + k * step, pose(k * step)));
  return out;
}

function run(frames: BodyFrame[], engine = new GestureEngine()): Intent[] {
  return frames.flatMap((f) => engine.update(f));
}

const ofType = <K extends Intent["type"]>(intents: Intent[], type: K) =>
  intents.filter((i): i is Extract<Intent, { type: K }> => i.type === type);

const lerp = (a: Vec2, b: Vec2, u: number): Vec2 => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });

const fixture = (name: string): BodyFrame[] =>
  JSON.parse(readFileSync(new URL(`../fixtures/bodyframes/${name}.json`, import.meta.url), "utf8")) as BodyFrame[];

describe("GestureEngine strikes", () => {
  const CHEST: Vec2 = { x: 0.66, y: 0.46 };
  const HIP: Vec2 = { x: 0.66, y: 0.72 };
  /** Rest at chest, accelerate down to the hip over 150 ms, rest. */
  const sweep = (open = 1) =>
    seq(0, 1500, (ms) => {
      const u = Math.min(1, Math.max(0, (ms - 500) / 150));
      return { r: lerp(CHEST, HIP, u * u), open: { r: open } };
    });

  it("emits exactly one right-hand strike at the end of a downward sweep", () => {
    const strikes = ofType(run(sweep()), "strike");
    expect(strikes).toHaveLength(1);
    const [s] = strikes;
    expect(s?.hand).toBe("r");
    expect(s?.open).toBe(true);
    expect(s?.at.x).toBeCloseTo(0.66, 2);
    expect(s?.at.y).toBeGreaterThan(0.7);
    expect(s?.at.y).toBeLessThanOrEqual(0.72);
    expect(s?.strength).toBeGreaterThan(0.4);
    expect(s?.strength).toBeLessThanOrEqual(1);
    // Emitted after the hand arrives (650 ms), not at the start of the motion.
    expect(s?.t).toBeGreaterThanOrEqual(650);
    expect(s?.t).toBeLessThan(800);
  });

  it("reports a closed-hand strike as not open", () => {
    const [s] = ofType(run(sweep(0.2)), "strike");
    expect(s?.open).toBe(false);
  });

  it("emits nothing for a jittery idle wrist (+/- 0.01)", () => {
    let seed = 7;
    const noise = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647) * 0.02 - 0.01;
    };
    const frames = seq(0, 4000, () => ({
      l: { x: L_REST.x + noise(), y: L_REST.y + noise() },
      r: { x: R_REST.x + noise(), y: R_REST.y + noise() },
    }));
    expect(ofType(run(frames), "strike")).toHaveLength(0);
  });

  it("emits a single strike for two sweeps 80 ms apart (120 ms cooldown)", () => {
    // 120 fps: down 0.2 in 25 ms, back up in 15 ms, down again in 25 ms, rest.
    const TOP: Vec2 = { x: 0.66, y: 0.45 };
    const BOTTOM: Vec2 = { x: 0.66, y: 0.65 };
    const y = (ms: number): Vec2 => {
      const m = ms - 300;
      if (m < 0) return TOP;
      if (m < 25) return lerp(TOP, BOTTOM, m / 25);
      if (m < 55) return BOTTOM;
      if (m < 70) return lerp(BOTTOM, TOP, (m - 55) / 15);
      if (m < 80) return TOP;
      if (m < 105) return lerp(TOP, BOTTOM, (m - 80) / 25);
      return BOTTOM;
    };
    const frames = () => seq(0, 1000, (ms) => ({ r: y(ms) }), 120);
    // Without the cooldown the same motion is two strikes, so the cooldown is what merges them.
    const uncooled = ofType(run(frames(), new GestureEngine({ strikeCooldownMs: 0 })), "strike");
    expect(uncooled).toHaveLength(2);
    expect(uncooled[1]!.t - uncooled[0]!.t).toBeLessThan(120);
    expect(ofType(run(frames()), "strike")).toHaveLength(1);
  });

  it("does not strike when a wrist reappears far away after being lost", () => {
    const frames = [
      ...seq(0, 500, () => ({ r: { x: 0.66, y: 0.3 } })),
      ...seq(500, 200, () => ({ r: undefined })),
      ...seq(700, 800, () => ({ r: { x: 0.66, y: 0.8 } })),
    ];
    expect(ofType(run(frames), "strike")).toHaveLength(0);
  });

  it("finds one right-hand strike in the strike-right fixture and none in idle", () => {
    const strikes = ofType(run(fixture("strike-right")), "strike");
    expect(strikes.map((s) => s.hand)).toEqual(["r"]);
    expect(strikes[0]?.at.y).toBeCloseTo(0.72, 1);
    expect(ofType(run(fixture("idle")), "strike")).toHaveLength(0);
  });
});

describe("GestureEngine intensity", () => {
  const both = (y: number): Pose => ({ l: { x: 0.34, y }, r: { x: 0.66, y } });
  const levels = (intents: Intent[]) => ofType(intents, "intensity").map((i) => i.level);

  it("maps mean wrist height against hips, mid-torso and shoulders to levels 0..3", () => {
    const frames = [
      ...seq(0, 600, () => both(0.8)), // below hips
      ...seq(600, 600, () => both(0.62)), // hips .. mid-torso (0.53)
      ...seq(1200, 600, () => both(0.45)), // mid-torso .. shoulders (0.36)
      ...seq(1800, 600, () => both(0.2)), // above shoulders
    ];
    expect(levels(run(frames))).toEqual([0, 1, 2, 3]);
  });

  it("emits only on change and does not flicker when hovering at a boundary", () => {
    let k = 0;
    const frames = [
      ...seq(0, 600, () => both(0.2)),
      // Hover around the shoulder line (0.36) by +/- 0.03, inside the 0.05 hysteresis.
      ...seq(600, 3000, () => both(0.36 + (k++ % 2 === 0 ? 0.03 : -0.03))),
    ];
    expect(levels(run(frames))).toEqual([3]);
  });
});

describe("GestureEngine spread", () => {
  it("turns spread on when wrists are over 2.2 shoulder widths apart and off when they close", () => {
    // Shoulder width 0.22, so the threshold is 0.484.
    const frames = [
      ...seq(0, 300, () => ({ l: { x: 0.4, y: 0.5 }, r: { x: 0.6, y: 0.5 } })),
      ...seq(300, 300, () => ({ l: { x: 0.2, y: 0.5 }, r: { x: 0.8, y: 0.5 } })),
      ...seq(600, 300, () => ({ l: { x: 0.4, y: 0.5 }, r: { x: 0.6, y: 0.5 } })),
    ];
    expect(ofType(run(frames), "spread").map((s) => s.on)).toEqual([true, false]);
  });
});

describe("GestureEngine presence", () => {
  it("emits presence true on the first frame with a person", () => {
    const presence = ofType(run([...seq(0, 500, () => ({ present: false })), ...seq(500, 500, () => ({}))]), "presence");
    expect(presence).toEqual([{ type: "presence", present: true, t: expect.closeTo(500, 0) }]);
  });

  it("reports nothing while nobody has appeared yet", () => {
    expect(ofType(run(seq(0, 5000, () => ({ present: false }))), "presence")).toHaveLength(0);
  });

  it("emits presence false once after 2 s without a person, then true when they return", () => {
    const frames = [...seq(0, 500, () => ({})), ...seq(500, 4000, () => ({ present: false })), ...seq(4500, 500, () => ({}))];
    const presence = ofType(run(frames), "presence");
    expect(presence.map((p) => p.present)).toEqual([true, false, true]);
    // 2 s after the last frame with a person (466.7 ms).
    expect(presence[1]?.t).toBeGreaterThanOrEqual(2466);
    expect(presence[1]?.t).toBeLessThan(2500);
  });

  it("does not report absence for a dropout shorter than 2 s", () => {
    const frames = [...seq(0, 500, () => ({})), ...seq(500, 1500, () => ({ present: false })), ...seq(2000, 500, () => ({}))];
    expect(ofType(run(frames), "presence").map((p) => p.present)).toEqual([true]);
  });
});

describe("GestureEngine stop and resume", () => {
  const fists: Pose = { open: { l: 0.1, r: 0.1 } };
  const openHands: Pose = { open: { l: 0.9, r: 0.9 } };

  it("emits stop once when both fists are held 1 s", () => {
    const stops = ofType(run([...seq(0, 300, () => openHands), ...seq(300, 3000, () => fists)]), "stop");
    expect(stops).toHaveLength(1);
    expect(stops[0]?.t).toBeGreaterThanOrEqual(1300);
    expect(stops[0]?.t).toBeLessThan(1400);
  });

  it("does not stop for one fist or a fist held under 1 s", () => {
    const frames = [
      ...seq(0, 2000, () => ({ open: { l: 0.1, r: 0.9 } })),
      ...seq(2000, 800, () => fists),
      ...seq(2800, 500, () => openHands),
    ];
    expect(ofType(run(frames), "stop")).toHaveLength(0);
  });

  it("resumes once when both hands are open for 300 ms after a stop", () => {
    const frames = [...seq(0, 1500, () => fists), ...seq(1500, 1500, () => openHands)];
    const intents = run(frames);
    const resumes = ofType(intents, "resume");
    expect(resumes).toHaveLength(1);
    expect(resumes[0]?.t).toBeGreaterThanOrEqual(1800);
    expect(resumes[0]?.t).toBeLessThan(1900);
    expect(intents.findIndex((i) => i.type === "stop")).toBeLessThan(intents.findIndex((i) => i.type === "resume"));
  });

  it("never resumes without a prior stop", () => {
    expect(ofType(run(seq(0, 2000, () => openHands)), "resume")).toHaveLength(0);
  });
});

describe("GestureEngine tihai", () => {
  it("emits one tihai for a pinch held 300 ms and re-arms after release", () => {
    const pinch: Pose = { pinch: { r: 0.1 }, open: { r: 0.6 } };
    const frames = [
      ...seq(0, 200, () => ({})),
      ...seq(200, 1000, () => pinch),
      ...seq(1200, 300, () => ({})),
      ...seq(1500, 200, () => pinch), // too short
      ...seq(1700, 300, () => ({})),
    ];
    const tihais = ofType(run(frames), "tihai");
    expect(tihais).toHaveLength(1);
    expect(tihais[0]?.t).toBeGreaterThanOrEqual(500);
    expect(tihais[0]?.t).toBeLessThan(600);
  });
});

describe("GestureEngine head gestures", () => {
  const nodHead = (dy: number): BodyFrame["head"] => ({
    nose: { x: 0.5, y: 0.22 + dy },
    leftEar: HEAD.leftEar,
    rightEar: HEAD.rightEar,
  });

  it("emits a nod for each of three nods", () => {
    // Three 500 ms nods of 0.04 down-and-back.
    const frames = seq(0, 2500, (ms) => {
      const m = ms - 500;
      const dy = m >= 0 && m < 1500 ? (0.04 * (1 - Math.cos((2 * Math.PI * m) / 500))) / 2 : 0;
      return { head: nodHead(dy) };
    });
    expect(ofType(run(frames), "nod")).toHaveLength(3);
  });

  it("ignores head motion that is too small or too slow", () => {
    const tiny = seq(0, 3000, (ms) => ({ head: nodHead((0.01 * (1 - Math.cos((2 * Math.PI * ms) / 500))) / 2) }));
    const slow = seq(0, 6000, (ms) => ({ head: nodHead((0.04 * (1 - Math.cos((2 * Math.PI * ms) / 2000))) / 2) }));
    expect(ofType(run(tiny), "nod")).toHaveLength(0);
    expect(ofType(run(slow), "nod")).toHaveLength(0);
  });

  /** Ear line rotated by `deg` around the nose; positive drops the right ear (head tilts to the user's right). */
  const tilted = (deg: number): BodyFrame["head"] => {
    const a = (deg * Math.PI) / 180;
    const r = 0.05;
    return {
      nose: HEAD.nose,
      leftEar: { x: 0.5 - r * Math.cos(a), y: 0.21 - r * Math.sin(a) },
      rightEar: { x: 0.5 + r * Math.cos(a), y: 0.21 + r * Math.sin(a) },
    };
  };

  it("emits tilt once per hold over 12 degrees for 400 ms, with direction", () => {
    const frames = [
      ...seq(0, 300, () => ({})),
      ...seq(300, 1000, () => ({ head: tilted(20) })),
      ...seq(1300, 300, () => ({})),
      ...seq(1600, 1000, () => ({ head: tilted(-20) })),
      ...seq(2600, 300, () => ({ head: tilted(8) })),
    ];
    expect(ofType(run(frames), "tilt").map((i) => i.dir)).toEqual([1, -1]);
  });

  it("does not tilt for a brief tilt under 400 ms", () => {
    const frames = [...seq(0, 300, () => ({})), ...seq(300, 250, () => ({ head: tilted(20) })), ...seq(550, 500, () => ({}))];
    expect(ofType(run(frames), "tilt")).toHaveLength(0);
  });
});

describe("GestureEngine idle", () => {
  it("emits nothing but the initial presence and intensity level for the idle fixture", () => {
    const intents = run(fixture("idle"));
    expect(intents.map((i) => i.type)).toEqual(["presence", "intensity"]);
  });
});

describe("GestureEngine review fixes", () => {
  it.each([
    [0.1, 1],
    [0.15, 1],
    [0.2, 1],
    [0.1, 2],
  ])("ignores a %s downward wrist outlier lasting %i frame(s)", (size, frames) => {
    const REST: Vec2 = { x: 0.66, y: 0.46 };
    const k0 = 30;
    const intents = run(
      seq(0, 3000, (ms) => {
        const k = Math.round(ms / (1000 / FPS));
        return { r: k >= k0 && k < k0 + frames ? { x: REST.x, y: REST.y + size } : REST };
      }),
    );
    expect(ofType(intents, "strike")).toHaveLength(0);
  });

  it("emits no strikes for 20 s of +/-0.01 jitter with +/-0.08 glitches on 2% of frames", () => {
    const rand = rng(1234);
    const noisy = (p: Vec2): Vec2 => {
      const glitch = rand() < 0.02 ? (rand() < 0.5 ? -0.08 : 0.08) : 0;
      return { x: p.x + (rand() * 0.02 - 0.01), y: p.y + (rand() * 0.02 - 0.01) + glitch };
    };
    const frames = seq(0, 20000, () => ({ l: noisy(L_REST), r: noisy(R_REST) }));
    expect(ofType(run(frames), "strike")).toHaveLength(0);
  });

  it("does not flicker spread when the wrists hover around 2.2 shoulder widths", () => {
    // Shoulder width 0.22: 2.2x = 0.484. Alternate 0.47 / 0.50 apart.
    let k = 0;
    const frames = seq(0, 4000, () => {
      const half = (k++ % 2 === 0 ? 0.47 : 0.5) / 2;
      return { l: { x: 0.5 - half, y: 0.5 }, r: { x: 0.5 + half, y: 0.5 } };
    });
    expect(ofType(run(frames), "spread").length).toBeLessThanOrEqual(1);
  });

  it("holds a dropped wrist for intensity so dropouts do not change the level", () => {
    // Left alone is below the hips (0); the mean with the right wrist is between mid-torso and shoulders (2).
    let k = 0;
    const frames = seq(0, 10000, () => ({ l: { x: 0.34, y: 0.8 }, r: k++ % 10 >= 7 ? undefined : { x: 0.66, y: 0.15 } }));
    expect(ofType(run(frames), "intensity").map((i) => i.level)).toEqual([2]);
  });

  it("falls back to the present wrist after a long dropout", () => {
    const frames = [
      ...seq(0, 500, () => ({ l: { x: 0.34, y: 0.8 }, r: { x: 0.66, y: 0.15 } })),
      ...seq(500, 1500, () => ({ l: { x: 0.34, y: 0.8 }, r: undefined })),
    ];
    expect(ofType(run(frames), "intensity").map((i) => i.level)).toEqual([2, 0]);
  });

  it("does not tilt when the ears are crossed or collapsed", () => {
    const crossed = { nose: HEAD.nose, leftEar: { x: 0.55, y: 0.21 }, rightEar: { x: 0.45, y: 0.22 } };
    const collapsed = { nose: HEAD.nose, leftEar: { x: 0.5, y: 0.2 }, rightEar: { x: 0.505, y: 0.21 } };
    expect(ofType(run(seq(0, 2000, () => ({ head: crossed }))), "tilt")).toHaveLength(0);
    expect(ofType(run(seq(0, 2000, () => ({ head: collapsed }))), "tilt")).toHaveLength(0);
  });

  it("turns spread off when the person leaves", () => {
    const frames = [
      ...seq(0, 500, () => ({ l: { x: 0.2, y: 0.5 }, r: { x: 0.8, y: 0.5 } })),
      ...seq(500, 2500, () => ({ present: false })),
    ];
    const intents = run(frames).filter((i) => i.type === "spread" || i.type === "presence");
    expect(intents.map((i) => (i.type === "spread" ? `spread ${i.on}` : `presence ${(i as { present: boolean }).present}`))).toEqual([
      "presence true",
      "spread true",
      "presence false",
      "spread false",
    ]);
  });
});

describe("GestureEngine strike frame-rate independence", () => {
  /** Count strikes for one right-hand sweep (cosine ease from y 0.35) starting at 500 ms plus a phase offset. */
  const strikesFor = (fps: number, travel: number, dur: number, phase: number) => {
    const engine = new GestureEngine();
    const step = 1000 / fps;
    const off = 500 + phase * step;
    const intents: Intent[] = [];
    for (let k = 0; k < 2 * fps; k++) {
      const t = k * step - off;
      const u = t <= 0 ? 0 : t >= dur ? 1 : (1 - Math.cos((Math.PI * t) / dur)) / 2;
      intents.push(...engine.update(frame(k * step, { r: { x: 0.66, y: 0.35 + travel * u } })));
    }
    return ofType(intents, "strike");
  };
  const registered = (fps: number, travel: number, dur: number) => {
    let hits = 0;
    for (let p = 0; p < 10; p++) if (strikesFor(fps, travel, dur, p / 10).length === 1) hits++;
    return hits;
  };

  const STRIKES: Array<[travel: number, dur: number]> = [
    [0.15, 100],
    [0.2, 100],
    [0.25, 120],
    [0.3, 33],
  ];
  for (const fps of [30, 24, 20]) {
    it.each(STRIKES)(`registers %s in %i ms at every phase at ${fps} fps`, (travel, dur) => {
      expect(registered(fps, travel, dur)).toBe(10);
    });
  }

  it("registers 0.20 in 100 ms at every phase at 15 fps", () => {
    expect(registered(15, 0.2, 100)).toBe(10);
  });

  it("registers a strike that starts with a slow step (0.15 in 150 ms) at every phase at 30 fps", () => {
    expect(registered(30, 0.15, 150)).toBe(10);
  });

  it("stamps the strike with the end frame's time, confirmed on the following frame", () => {
    const step = 1000 / FPS;
    const frames = seq(0, 2000, (ms) => {
      const t = ms - 500;
      const u = t <= 0 ? 0 : t >= 100 ? 1 : (1 - Math.cos((Math.PI * t) / 100)) / 2;
      return { r: { x: 0.66, y: 0.35 + 0.2 * u } };
    });
    const engine = new GestureEngine();
    const emitted = frames.flatMap((f, i) => ofType(engine.update(f), "strike").map((s) => ({ s, i })));
    expect(emitted).toHaveLength(1);
    const { s, i } = emitted[0]!;
    expect(s.t).toBe(frames[i - 1]!.t);
    expect(s.t).toBeGreaterThanOrEqual(600 - step);
    expect(s.at.y).toBeGreaterThan(0.5);
  });

  it("drops a candidate whose raw wrist snaps back up on the next frame", () => {
    // Two frames 0.12 down, then back: the second frame ends the filtered motion with the raw wrist still down.
    const REST: Vec2 = { x: 0.66, y: 0.46 };
    for (const size of [0.12, 0.2, 0.3]) {
      const intents = run(
        seq(0, 2000, (ms) => {
          const k = Math.round(ms / (1000 / FPS));
          return { r: k === 30 || k === 31 ? { x: REST.x, y: REST.y + size } : REST };
        }),
      );
      expect(ofType(intents, "strike")).toHaveLength(0);
    }
  });
});

describe("GestureEngine strike robustness", () => {
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

  // Acceptance floors (controller ruling, fix round 4). Every rate is swept over the sampling phase, because a
  // rhythm that lines up with the frames at one phase can fall between them at another.
  describe("5 per second rhythm (0.2 down in 100 ms, up in 100 ms), 15 strokes at each sampling phase", () => {
    const perPhase = (fps: number, count = 20) =>
      phases(count).map((p) => {
        const start = 500 + (p * 1000) / fps;
        return strikesIn(wristSignal(fps, start + 15 * 200 + 800, rhythmY(0.2, 100, 100, start, start + 15 * 200))).length;
      });

    it.each([
      [30, 295],
      [24, 240],
      [20, 180],
    ])("registers at %i fps at least %i of 300 strokes over 20 phases, and never more than one per stroke", (fps, floor) => {
      const hits = perPhase(fps);
      expect(sum(hits)).toBeGreaterThanOrEqual(floor);
      expect(Math.max(...hits)).toBeLessThanOrEqual(15);
    });

    it("locks on at every one of 100 phases at 20 fps: only the first strokes are missed", () => {
      expect(Math.min(...perPhase(20, 100))).toBeGreaterThanOrEqual(12);
    });
  });

  describe("rhythm with the wrist lost for 600 ms (2000-2600 ms), at 10 sampling phases", () => {
    /** Strikes for a rhythm running from about 500 ms to 6500 ms, and the times its strokes land after the gap. */
    const withDropout = (fps: number, down: number, up: number, phase: number) => {
      const start = 500 - (phase * 1000) / fps;
      const y = rhythmY(0.2, down, up, start, start + 6000);
      const strikes = strikesIn(wristSignal(fps, 7000, (t) => (t >= 2000 && t < 2600 ? undefined : y(t))));
      const landings: number[] = [];
      for (let t = start + down; t < start + 6000; t += down + up) if (t >= 2600) landings.push(t);
      return { strikes, landings };
    };

    it("picks a 5 per second rhythm up again within two strokes at 30 fps and then keeps it", () => {
      for (const phase of phases(10)) {
        const { strikes, landings } = withDropout(30, 100, 100, phase);
        const firstAfter = strikes.find((s) => s.t >= 2600)!;
        // The first stroke after the gap may already be on its way down when the wrist comes back.
        expect(firstAfter.t).toBeLessThan(landings[1]! + 50);
        expect(strikes.filter((s) => s.t >= 3000 && s.t < 6000)).toHaveLength(15);
      }
    });

    it("registers at least three quarters of a 4 per second rhythm (down 100 ms, up 150 ms) after the gap at 24 fps", () => {
      const late = phases(10).map((phase) => withDropout(24, 100, 150, phase).strikes.filter((s) => s.t >= 3000 && s.t < 6000).length);
      // 12 strokes land between 3 s and 6 s at each phase.
      expect(sum(late)).toBeGreaterThanOrEqual(90);
      expect(Math.max(...late)).toBeLessThanOrEqual(12);
    });
  });

  describe("phantom budgets (20 s of both wrists at rest, +/-0.01 jitter, glitched frames)", () => {
    const phantoms = (fps: number, seeds: number, p: number, glitch: number) => {
      let total = 0;
      for (let seed = 1; seed <= seeds; seed++) total += strikesIn(glitchyRest(fps, 20000, seed, 0.01, p, glitch)).length;
      return total;
    };

    it.each([30, 20, 15])("emits no strikes for 2 percent +/-0.08 glitches over 100 seeds at %i fps", (fps) => {
      expect(phantoms(fps, 100, 0.02, 0.08)).toBe(0);
    });

    it("emits at most one strike per 10 seeds for 5 percent +/-0.10 glitches over 100 seeds at 30 fps", () => {
      expect(phantoms(30, 100, 0.05, 0.1)).toBeLessThanOrEqual(10);
    });
  });

  it.each(["linear", "cosine"] as const)("emits at most one strike in 50 slow %s 0.3 lowerings over 1 s with +/-0.03 jitter", (shape) => {
    let total = 0;
    for (let seed = 1; seed <= 50; seed++) total += strikesIn(slowLowering(30, seed, shape, 0.3, 1000, 0.03)).length;
    expect(total).toBeLessThanOrEqual(1);
  });

  it("ends the strike where the hand slows down, even if it keeps sinking", () => {
    // 0.2 in 100 ms from 500 ms, then another 0.1 over the next 500 ms.
    const strikes = strikesIn(wristSignal(30, 2000, (t) => strikeY(0.2, 100, 500)(t) + 0.1 * Math.min(1, Math.max(0, (t - 600) / 500))));
    expect(strikes).toHaveLength(1);
    expect(strikes[0]!.t).toBeCloseTo(600, 6);
  });

  it("does not take two outliers in a row for a rhythm", () => {
    // Two-frame +0.12 outliers 200 ms apart look like two strokes of a 20 fps rhythm; it takes a third to be one.
    const outliers = (count: number) =>
      wristSignal(30, 3000, (t) => {
        const k = Math.round(t / (1000 / 30)) - 30;
        return 0.46 + (k >= 0 && k < 6 * count && k % 6 < 2 ? 0.12 : 0);
      });
    expect(strikesIn(outliers(1))).toHaveLength(0);
    expect(strikesIn(outliers(2))).toHaveLength(0);
    expect(strikesIn(outliers(3))).toHaveLength(1);
  });

  it("seeds the test generator so that neighbouring seeds give unrelated streams", () => {
    const firsts = Array.from({ length: 1000 }, (_, seed) => rng(seed)());
    const mean = sum(firsts) / firsts.length;
    const steps = firsts.slice(1).map((v, i) => Math.abs(v - firsts[i]!));
    // Uniform and independent: mean 1/2, mean distance between neighbours 1/3.
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
    expect(sum(steps) / steps.length).toBeGreaterThan(0.3);
    expect(new Set(firsts).size).toBe(1000);
  });

  it("emits a strike whose wrist is lost as soon as the hand arrives, stamped with the last frame that had it", () => {
    // 0.2 in 100 ms from 500 ms at 30 fps: the hand arrives at 600 ms; frames from 633 ms on have no wrist.
    for (const missMs of [40, 100, 200]) {
      const frames = seq(0, 1500, (ms) => {
        if (ms > 610 && ms < 610 + missMs) return { r: undefined };
        const m = ms - 500;
        const u = m <= 0 ? 0 : m >= 100 ? 1 : (1 - Math.cos((Math.PI * m) / 100)) / 2;
        return { r: { x: 0.66, y: 0.35 + 0.2 * u } };
      });
      const strikes = ofType(run(frames), "strike");
      expect(strikes).toHaveLength(1);
      expect(strikes[0]?.t).toBeCloseTo(600, 6);
      expect(strikes[0]?.at.y).toBeGreaterThan(0.5);
    }
  });

  /** A 0.2-in-100 ms strike at 30 fps whose wrist is lost from `from` ms for `ms` ms. */
  const strikeThenLost = (from: number, ms: number, after: Vec2 | "stay" = "stay") =>
    seq(0, 2000, (t) => {
      const m = t - 500;
      const u = m <= 0 ? 0 : m >= 100 ? 1 : (1 - Math.cos((Math.PI * m) / 100)) / 2;
      if (t >= from && t < from + ms) return { r: undefined };
      if (after !== "stay" && t >= from + ms) return { r: after };
      return { r: { x: 0.66, y: 0.35 + 0.2 * u } };
    });

  it("emits a strike whose wrist is lost right after it ends once the confirm window passes", () => {
    // Find the end frame of the clean strike, then lose the wrist from the next frame on.
    const clean = run(strikeThenLost(0, 0));
    const endT = ofType(clean, "strike")[0]!.t;
    const frames = strikeThenLost(endT + 1, 1000);
    const engine = new GestureEngine();
    const emitted = frames.flatMap((f) => ofType(engine.update(f), "strike").map((s) => ({ s, at: f.t })));
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.s.t).toBe(endT);
    // Held through the missing frames until 60 ms after the end, not dropped and not emitted early.
    expect(emitted[0]!.at - endT).toBeGreaterThanOrEqual(60);
    expect(emitted[0]!.at - endT).toBeLessThan(60 + 1000 / FPS);
  });

  it("confirms a strike when the wrist returns still down within the window", () => {
    const clean = run(strikeThenLost(0, 0));
    const endT = ofType(clean, "strike")[0]!.t;
    expect(ofType(run(strikeThenLost(endT + 1, 40)), "strike").map((s) => s.t)).toEqual([endT]);
  });

  it("drops a one-frame descent whose wrist is lost and then reappears back at rest", () => {
    // A teleport down in one frame, lost right after its end frame, then back at the start: an outlier.
    const TOP: Vec2 = { x: 0.66, y: 0.35 };
    const DOWN: Vec2 = { x: 0.66, y: 0.6 };
    const teleport = (lostFrom: number, back: Vec2) =>
      seq(0, 2000, (ms) => {
        if (ms < 1000) return { r: TOP };
        if (ms < lostFrom) return { r: DOWN };
        if (ms < lostFrom + 40) return { r: undefined };
        return { r: back };
      });
    const endT = ofType(run(teleport(Infinity, DOWN)), "strike")[0]!.t;
    expect(ofType(run(teleport(endT + 1, TOP)), "strike")).toHaveLength(0);
    expect(ofType(run(teleport(endT + 1, DOWN)), "strike").map((s) => s.t)).toEqual([endT]);
  });

  it("emits a one-frame descent whose wrist then stays lost: a fast strike blurs at the bottom", () => {
    const frames = seq(0, 2000, (ms) => (ms < 1000 ? { r: { x: 0.66, y: 0.35 } } : ms < 1030 ? { r: { x: 0.66, y: 0.6 } } : { r: undefined }));
    const strikes = ofType(run(frames), "strike");
    expect(strikes).toHaveLength(1);
    expect(strikes[0]!.t).toBeCloseTo(1000, 6);
  });
});
