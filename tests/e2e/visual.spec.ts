import { expect, test } from "@playwright/test";

// The stage is 1080 x 1920; the viewport matches it so the baseline is the recording, pixel for pixel.
test.use({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });

/**
 * The dev stage preview (`?stage`) plays a scripted two-hand player over the strike-right fixture's body.
 * Frozen at 10.92 s it shows the second Sam of teentaal a quarter second after the player's Dha (Na on the
 * dayan, Ge on the baya): both drums reacting, both bol pops, the Sam light crossing the pond, and the HUD.
 */
test("baithak stage, a player's Dha landing on Sam", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/?stage&t=10.92");
  await page.waitForFunction(() => document.documentElement.dataset.stage === "ready", null, { timeout: 90_000 });
  await expect(page).toHaveScreenshot("baithak-dha-on-sam.png", { maxDiffPixelRatio: 0.02, timeout: 30_000 });
});
