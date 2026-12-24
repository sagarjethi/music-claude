import { expect, test, type Page } from "@playwright/test";

/** The live demo at /play has to be comfortable on any screen: it fills the space, nothing overflows, and it plays. */
const VIEWS = [
  { name: "desktop", width: 1920, height: 1080, wide: true },
  { name: "laptop", width: 1440, height: 900, wide: true },
  { name: "small laptop", width: 1280, height: 640, wide: true },
  { name: "ultrawide", width: 2560, height: 1080, wide: true },
  { name: "tablet landscape", width: 1024, height: 768, wide: true },
  { name: "tablet portrait", width: 768, height: 1024, wide: false },
  { name: "phone", width: 390, height: 844, wide: false },
  { name: "phone landscape", width: 844, height: 390, wide: true },
];

interface Probe { debug: { drumHits: number; peak: number; frames: number; videoW: number; zone: string } }
const probe = (page: Page) => page.evaluate(() => (window as unknown as { __airtaal: Probe }).__airtaal.debug);

async function start(page: Page, mode: "touch" | "camera"): Promise<void> {
  await page.goto("/play");
  await page.locator(`[data-start=${mode}]`).click();
  await expect(page.locator(".atui-start")).toHaveAttribute("data-state", "closed", { timeout: 60_000 });
}

/** The drawn stage in CSS px (the canvas letterboxes inside its box). */
const drawn = (page: Page) => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>("#c")!, r = c.getBoundingClientRect();
  const k = Math.min(r.width / c.width, r.height / c.height);
  return { w: c.width * k, h: c.height * k, boxW: r.width, boxH: r.height, aspect: c.width / c.height };
});

test.describe.configure({ mode: "parallel" });

for (const v of VIEWS) {
  test(`${v.name} (${v.width}x${v.height}): the stage fills the screen, the controls fit and a key plays the drum`, async ({ page }, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: v.width, height: v.height });
    await page.goto("/play");
    const cta = page.locator("[data-start=camera]");
    await expect(cta).toBeInViewport({ ratio: 1 });
    await info.attach("start", { body: await page.screenshot(), contentType: "image/png" });

    await start(page, "touch");
    const d = await drawn(page);
    expect(d.aspect > 1).toBe(v.wide);
    expect(d.w * d.h).toBeGreaterThan(0.93 * d.boxW * d.boxH);
    expect(d.boxH).toBeGreaterThan(v.height * 0.7);
    for (const b of await page.locator(".atui-dock button:visible").all()) await expect(b).toBeInViewport({ ratio: 0.99 });
    const cut = await page.locator(".atui-dock button:visible").evaluateAll((bs) => bs.filter((b) => {
      const l = b.querySelector(".atui-btn__label")!.getBoundingClientRect(), r = b.getBoundingClientRect();
      return l.left < r.left - 1 || l.right > r.right + 1;
    }).map((b) => b.getAttribute("data-name")));
    expect(cut).toEqual([]);

    await page.keyboard.press("a");
    await expect.poll(async () => (await probe(page)).drumHits).toBe(1);
    await expect.poll(async () => (await probe(page)).peak).toBeGreaterThan(0.02);
    await info.attach("stage", { body: await page.screenshot(), contentType: "image/png" });
  });
}

test("Reel view switches to 9:16 and back, and follows a window resize", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await start(page, "touch");
  await page.keyboard.press("v");
  await expect.poll(async () => (await drawn(page)).aspect).toBeCloseTo(9 / 16, 2);
  await page.keyboard.press("v");
  await expect.poll(async () => (await drawn(page)).aspect).toBeGreaterThan(1.6);
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect.poll(async () => (await drawn(page)).aspect).toBeLessThan(1);
});

test("every key plays the stroke it is labelled with", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await start(page, "touch");
  const keys = { a: "zone-baya-open", s: "zone-baya-syahi", j: "zone-dayan-center", k: "zone-dayan-syahi", l: "zone-dayan-rim" };
  for (const [key, zone] of Object.entries(keys)) {
    await page.keyboard.press(key);
    await expect.poll(async () => (await probe(page)).zone).toBe(zone);
  }
  await page.keyboard.press("d");
  await page.keyboard.press("j");
  await expect.poll(async () => (await probe(page)).zone).toBe("zone-dhol-treble");
});

test("the landing page tabla answers a tap, and nothing scrolls sideways", async ({ page }) => {
  for (const width of [1920, 1280, 820, 390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await page.locator("[data-drum=dayan]").click();
    await expect(page.locator(".drums .hit")).toHaveText("ना");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("a pointer hit lands on the drum that is drawn there, in both compositions", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await start(page, "touch");
  const box = (await page.locator("#c").boundingBox())!;
  // The open skin of the baya, left of centre near the bottom of a landscape stage.
  await page.mouse.click(box.x + box.width * 0.36, box.y + box.height * 0.72);
  await expect.poll(async () => (await probe(page)).drumHits).toBe(1);
  await page.keyboard.press("v");
  await expect.poll(async () => (await drawn(page)).aspect).toBeCloseTo(9 / 16, 2);
  const d = await drawn(page);
  const x0 = box.x + (d.boxW - d.w) / 2, y0 = box.y + (d.boxH - d.h) / 2;
  await page.mouse.click(x0 + d.w * (36 + 244 * 1.12) / 1080, y0 + d.h * (1080 + 215 * 1.12) / 1920);
  await expect.poll(async () => (await probe(page)).drumHits).toBe(2);
});

test("with a camera on a laptop the picture runs, and a clip records at the shape on screen", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await start(page, "camera");
  await expect.poll(async () => (await probe(page)).frames, { timeout: 30_000 }).toBeGreaterThan(3);
  expect((await probe(page)).videoW).toBe(1280);
  await page.keyboard.press(" ");
  await page.waitForTimeout(1500);
  // Resizing while recording must not change the clip's shape.
  const before = (await drawn(page)).aspect;
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.waitForTimeout(700);
  expect((await drawn(page)).aspect).toBe(before);
  await page.keyboard.press(" ");
  const video = page.locator(".at-sheet video");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth / v.videoHeight), { timeout: 20_000 }).toBeCloseTo(before, 1);
  await info.attach("sheet", { body: await page.screenshot(), contentType: "image/png" });
});
