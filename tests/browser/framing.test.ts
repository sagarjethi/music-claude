import { expect, test } from "vitest";
import type { Fit } from "../../src/layout/stageLayout";
import { createFraming } from "../../src/ui/framing";
import { LAPTOP, PHONE } from "../fixtures/person";
import { lookAndFit, type Scene } from "../fixtures/scene";

const STEP_BACK = "Step back until you fit";
const CLOSER = "Come a little closer";
const MIDDLE = "Move to the middle";
const STRIKE = "Strike the drums with your hands";

const laptop = (distance: number, x = 0): Scene => ({ camera: LAPTOP, distance, x });

/** The guide, fed at 30 fps. */
function guide() {
  const framing = createFraming();
  let t = 0;
  const see = (fit: Fit, ms: number) => {
    for (const end = t + ms; t < end; t += 1000 / 30) framing.see(t, fit);
  };
  return {
    framing,
    see,
    stand: (scene: Scene, ms: number) => see(lookAndFit(scene).fit, ms),
    line: () => framing.el.querySelector("p")!.textContent,
    outlined: () => framing.el.dataset.state === "stand",
    filled: () => Number(framing.el.querySelector("#at-framing-fill rect")!.getAttribute("height")),
  };
}

test("a player too close is asked to step back until they fit, however long it takes", () => {
  const g = guide();
  expect(g.line()).toBe(STEP_BACK);
  g.stand(laptop(0.7), 5000);
  expect(g.line()).toBe(STEP_BACK);
  expect(g.filled()).toBeGreaterThan(0);
  g.stand(laptop(1.3), 100);
  expect(g.line()).toBe(STRIKE);
  expect(g.outlined()).toBe(false);
});

test("walking too close for more than a second brings the guide back, a lean forward does not", () => {
  const g = guide();
  g.stand(laptop(1.3), 500);
  g.framing.played();
  g.stand(laptop(1.3), 100);
  expect(g.line()).toBe("");
  g.stand(laptop(0.7), 900);
  g.stand(laptop(1.3), 500);
  expect(g.line()).toBe("");
  g.stand(laptop(0.7), 1200);
  expect(g.line()).toBe(STEP_BACK);
  g.stand(laptop(1.3), 100);
  expect(g.line()).toBe("");
});

test.each([laptop(2.5), laptop(3.0), { camera: PHONE, distance: 1.9 }, { camera: PHONE, distance: 2.5 }])("a player too far away is asked to come closer (%#)", (scene) => {
  const g = guide();
  g.stand(scene, 1500);
  expect(g.line()).toBe(CLOSER);
  expect(g.outlined()).toBe(true);
  g.stand({ ...scene, distance: 1.2 }, 100);
  expect(g.line()).toBe(STRIKE);
});

test("someone who plays from too far away keeps the advice but gets the stage back", () => {
  const g = guide();
  g.stand(laptop(3.0), 1500);
  g.framing.played();
  g.stand(laptop(3.0), 100);
  expect(g.line()).toBe(CLOSER);
  expect(g.outlined()).toBe(false);
});

test("at the edge of the range the advice does not flicker", () => {
  const { fit } = lookAndFit(laptop(1.3));
  const g = guide();
  g.see({ ...fit, shoulderWidth: 400 }, 1500);
  const lines = new Set<string | null>();
  for (let i = 0; i < 60; i++) {
    g.see({ ...fit, shoulderWidth: i % 2 ? 430 : 447 }, 100);
    lines.add(g.line());
  }
  expect([...lines]).toEqual([CLOSER]);
});

test.each([laptop(1.3, 0.2), laptop(1.5, -0.25), { camera: PHONE, distance: 1.0, x: 0.2 }])("a player beside the middle is asked to move there (%#)", (scene) => {
  const g = guide();
  g.stand(scene, 1500);
  expect(g.line()).toBe(MIDDLE);
  g.stand({ ...scene, x: 0 }, 100);
  expect(g.line()).toBe(STRIKE);
});

test("a phone on the floor gets the general advice, not a call to come closer", () => {
  const g = guide();
  g.stand({ camera: PHONE, distance: 0.8, cameraHeight: 0.3 }, 1500);
  expect(g.line()).toBe(STEP_BACK);
});
