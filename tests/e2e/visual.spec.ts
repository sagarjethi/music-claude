import { expect, test } from "@playwright/test";

// The stage is 1080 x 1920; the viewport matches it so the baseline is the recording, pixel for pixel.
test.use({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });

/**
 * The dev stage preview (`?stage`) replays the strike-right fixture with a scripted note feed. Frozen at
 * 10.92 s it shows the second Sam of teentaal a quarter second after the player's Na on the dayan: the drum
 * reacting, the bol pop, the Sam light crossing the pond, and the whole HUD.
 */
test("baithak stage, a player's Na landing on Sam", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/?stage&t=10.92");
  await page.waitForFunction(() => document.documentElement.dataset.stage === "ready", null, { timeout: 90_000 });
  await expect(page).toHaveScreenshot("baithak-na-on-sam.png", { maxDiffPixelRatio: 0.02 });
});
