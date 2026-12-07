import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GestureEngine } from "../../src/gestures/detectors";
import { computeLayout, hitTest, toStage, DEFAULT_STAGE } from "../../src/layout/stageLayout";
import { BAITHAK } from "../../src/templates/baithak";
import type { BodyFrame, Vec2 } from "../../src/tracking/bodyFrame";
import { makeIdle, makeJam, makeStrikeRight, serialize } from "../fixtures/make-fixtures";

const load = (name: string): BodyFrame[] =>
  JSON.parse(readFileSync(new URL(`../fixtures/bodyframes/${name}`, import.meta.url), "utf8")) as BodyFrame[];

describe("bodyframe fixtures", () => {
  it("are up to date with make-fixtures (run npm run fixtures)", () => {
    expect(readFileSync(new URL("../fixtures/bodyframes/strike-right.json", import.meta.url), "utf8")).toBe(serialize(makeStrikeRight()));
    expect(readFileSync(new URL("../fixtures/bodyframes/idle.json", import.meta.url), "utf8")).toBe(serialize(makeIdle()));
    expect(readFileSync(new URL("../fixtures/bodyframes/jam.json", import.meta.url), "utf8")).toBe(serialize(makeJam()));
  });

  it("jam: a player who fits the stage strikes both drums, also when looped", () => {
    const frames = load("jam.json");
    const period = frames.at(-1)!.t - frames[0]!.t + 1000 / 30;
    const gestures = new GestureEngine();
    const hits: string[] = [];
    for (let loop = 0; loop < 2; loop++) {
      for (const f of frames) {
        const layout = computeLayout(f, BAITHAK, null);
        // Real arms: no wrist is further from its shoulder than 0.56 m on shoulders 0.36 m apart.
        const at = (p: Vec2) => toStage(p, DEFAULT_STAGE);
        const span = (a: Vec2, b: Vec2) => Math.hypot(at(a).x - at(b).x, at(a).y - at(b).y);
        for (const side of ["l", "r"] as const) {
          expect(span(f.shoulders![side], f.wrists[side]!) / span(f.shoulders!.l, f.shoulders!.r)).toBeLessThan(0.56 / 0.36);
        }
        for (const i of gestures.update({ ...f, t: f.t + loop * period })) {
          expect(["tihai", "stop", "nod", "tilt"]).not.toContain(i.type);
          if (i.type !== "strike") continue;
          const hit = hitTest(toStage(i.at, DEFAULT_STAGE), layout, BAITHAK);
          hits.push(hit ? `${hit.instrument} ${hit.zone.stroke}` : "miss");
        }
      }
    }
    const once = ["dayan na", "dayan tin", "baya ge", "dayan tin", "dayan na", "baya ge"];
    // The last strike of a loop is confirmed by the first frames of the next one.
    expect(hits).toEqual([...once, ...once.slice(0, -1)]);
  });

  it("strike-right: the right wrist drops from chest to the right hip fast, at 30 fps", () => {
    const frames = load("strike-right.json");
    const dts = frames.slice(1).map((f, i) => f.t - frames[i]!.t);
    dts.forEach((d) => expect(d).toBeCloseTo(1000 / 30, 1));
    const first = frames[0]!;
    const last = frames.at(-1)!;
    expect(first.wrists.r!.y).toBeCloseTo(0.46, 2);
    expect(last.wrists.r!.y).toBeCloseTo(0.72, 2);
    expect(last.wrists.r!.x).toBeGreaterThan(0.5); // screen right = user's right
    expect(Math.abs(last.wrists.r!.y - last.hips!.r.y)).toBeLessThan(0.05);
    // peak downward speed in normalized units per second
    const speeds = frames.slice(1).map((f, i) => (f.wrists.r!.y - frames[i]!.wrists.r!.y) / ((f.t - frames[i]!.t) / 1000));
    expect(Math.max(...speeds)).toBeGreaterThan(2);
    expect(frames.every((f) => f.present && f.hands.r && f.hands.l && f.hands.r.open > 0.8)).toBe(true);
  });

  it("idle: 3 s of standing with only small jitter", () => {
    const frames = load("idle.json");
    expect(frames.at(-1)!.t - frames[0]!.t).toBeGreaterThanOrEqual(2900);
    const ys = frames.map((f) => f.wrists.r!.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(0.0101);
    expect(frames.every((f) => f.present && f.hips && f.shoulders && f.head)).toBe(true);
  });
});
