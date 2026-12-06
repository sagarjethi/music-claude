import { afterEach, describe, expect, it } from "vitest";
import type { NoteEvent } from "../../src/engine/noteEvents";
import type { GridPos } from "../../src/engine/tala";
import { computeLayout } from "../../src/layout/stageLayout";
import { Stage } from "../../src/render/stage";
import { BAITHAK } from "../../src/templates/baithak";
import type { BodyFrame } from "../../src/tracking/bodyFrame";

/** A player standing where the visual spec's reference player stands, in normalized mirrored video space. */
const FRAME: BodyFrame = {
  t: 0,
  present: true,
  head: { nose: { x: 0.5, y: 0.34 }, leftEar: { x: 0.49, y: 0.335 }, rightEar: { x: 0.51, y: 0.335 } },
  shoulders: { l: { x: 0.4725, y: 0.4167 }, r: { x: 0.5275, y: 0.4167 } },
  hips: { l: { x: 0.483, y: 0.5677 }, r: { x: 0.517, y: 0.5677 } },
  wrists: { l: { x: 0.44, y: 0.56 }, r: { x: 0.566, y: 0.59 } },
  hands: {},
};

let stage: Stage | undefined;
afterEach(() => {
  stage?.destroy();
  stage = undefined;
  document.body.replaceChildren();
});

describe("Stage", () => {
  it("answers a dayan Na with a drum reaction and a bol label in Latin and Devanagari", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    stage = await Stage.create(host, { width: 1080, height: 1920 });
    expect(stage.canvas.width).toBe(1080);
    expect(stage.canvas.height).toBe(1920);
    await stage.setTemplate(BAITHAK);

    const pos: GridPos = { cycle: 0, beat: 1, sixteenth: 0 };
    const layout = computeLayout(FRAME, BAITHAK, null);
    stage.update(FRAME, layout, pos, 1.0);
    expect(stage.debug.reactionScale("dayan")).toBe(1);
    expect(stage.debug.bolLabels()).toEqual([]);

    const note: NoteEvent = {
      time: 1.0,
      instrument: "dayan",
      stroke: "na",
      velocity: 0.9,
      source: "player",
      zoneId: "zone-dayan-rim",
      grid: pos,
    };
    stage.onNote(note);
    for (let i = 1; i <= 3; i++) stage.update(FRAME, layout, pos, 1.0 + i / 60);

    expect(stage.debug.reactionScale("dayan")).not.toBe(1);
    expect(stage.debug.reactionScale("baya")).toBe(1);
    expect(stage.debug.bolLabels()).toContain("Na");
    expect(stage.debug.bolLabels()).toContain("ना");
  }, 60_000);
});
