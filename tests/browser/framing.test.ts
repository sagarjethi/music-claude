import { expect, test } from "vitest";
import { computeLayout, fitOf } from "../../src/layout/stageLayout";
import { BAITHAK } from "../../src/templates/baithak";
import { createFraming } from "../../src/ui/framing";
import { LAPTOP, stand, viewOf } from "../fixtures/person";

const STEP_BACK = "Step back until you fit";
const STRIKE = "Strike the drums with your hands";

/** The guide, fed at 30 fps with a 1.70 m person at a laptop. */
function guide() {
  const framing = createFraming();
  let t = 0;
  const view = viewOf(LAPTOP);
  return {
    framing,
    line: () => framing.el.querySelector("p")!.textContent,
    filled: () => Number(framing.el.querySelector("clipPath rect")!.getAttribute("height")),
    standAt(distance: number, ms: number) {
      const f = stand(LAPTOP, distance);
      const fit = fitOf(f, computeLayout(f, BAITHAK, null, view), BAITHAK, view);
      for (const end = t + ms; t < end; t += 1000 / 30) framing.see(t, fit);
    },
  };
}

test("a player too close is asked to step back until they fit, however long it takes", () => {
  const g = guide();
  expect(g.line()).toBe(STEP_BACK);
  g.standAt(0.7, 5000);
  expect(g.line()).toBe(STEP_BACK);
  expect(g.filled()).toBeGreaterThan(0);
  g.standAt(1.3, 100);
  expect(g.line()).toBe(STRIKE);
});

test("walking too close for more than a second brings the guide back, a lean forward does not", () => {
  const g = guide();
  g.standAt(1.3, 500);
  g.framing.played();
  g.standAt(1.3, 100);
  expect(g.line()).toBe("");
  g.standAt(0.7, 900);
  g.standAt(1.3, 500);
  expect(g.line()).toBe("");
  g.standAt(0.7, 1200);
  expect(g.line()).toBe(STEP_BACK);
  g.standAt(1.3, 100);
  expect(g.line()).toBe("");
});
