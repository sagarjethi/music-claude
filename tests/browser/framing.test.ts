import { expect, test } from "vitest";
import { createFraming } from "../../src/ui/framing";
import { LAPTOP, PHONE } from "../fixtures/person";
import { measure, type Scene } from "../fixtures/scene";

const STRIKE = "Strike the drums with your hands";
const laptop = (distance: number, x = 0): Scene => ({ camera: LAPTOP, distance, x });

/** The guide on the page, fed at 30 fps. */
function guide() {
  const framing = createFraming();
  let t = 0;
  return {
    framing,
    stand(scene: Scene, ms: number) {
      const { standing } = measure(scene);
      for (const end = t + ms; t < end; t += 1000 / 30) framing.see(t, standing);
    },
    line: () => framing.el.querySelector("p")!.textContent,
    outlined: () => framing.el.dataset.state === "stand",
    filled: () => Number(framing.el.querySelector("#at-framing-fill rect")!.getAttribute("height")),
  };
}

test.each([
  [laptop(0.6), "Step back until you fit", true],
  [laptop(3.0), "Come a little closer", true],
  [laptop(1.3, 0.25), "Move to the middle", true],
  [{ camera: PHONE, distance: 0.6, cameraHeight: 0.3 }, "Raise the camera", false],
])("says what to change, with the outline where it helps (%#)", (scene, line, outlined) => {
  const g = guide();
  expect(g.line()).toBe("Step back until you fit");
  g.stand(scene, 3000);
  expect(g.line()).toBe(line);
  expect(g.outlined()).toBe(outlined);
  expect(g.filled()).toBeGreaterThan(0);
  g.stand(laptop(1.3), 3000);
  expect(g.line()).toBe(STRIKE);
  expect(g.outlined()).toBe(false);
});

test("goes quiet after the first strike, and comes back for who walks too close but not for a lean", () => {
  const g = guide();
  g.stand(laptop(1.3), 1000);
  g.framing.played();
  g.stand(laptop(1.3), 100);
  expect(g.line()).toBe("");
  g.stand(laptop(0.6), 900);
  g.stand(laptop(1.3), 1500);
  expect(g.line()).toBe("");
  g.stand(laptop(0.6), 2500);
  expect(g.line()).toBe("Step back until you fit");
});

test("someone who plays from too far away keeps the advice but gets the stage back", () => {
  const g = guide();
  g.stand(laptop(3.0), 3000);
  g.framing.played();
  g.stand(laptop(3.0), 100);
  expect(g.line()).toBe("Come a little closer");
  expect(g.outlined()).toBe(false);
});
