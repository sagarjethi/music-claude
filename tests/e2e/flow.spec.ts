import { chromium, expect, test, type Page } from "@playwright/test";

/** For waits that include loading or encoding, which take long on a busy machine or without a GPU. */
const LOAD = { timeout: 90_000 };
test.describe.configure({ timeout: 180_000 });
/**
 * The stage, the tracker and the encoder run at once here. In software that starves the fake camera and every timer,
 * so on a Mac these tests use the GPU, which takes the full browser instead of the headless shell.
 */
const GPU = process.platform === "darwin" ? ["--use-angle=metal"] : [];
const FAKE_CAMERA = "--use-fake-device-for-media-stream";
test.use({
  actionTimeout: 15_000,
  channel: "chromium",
  launchOptions: { args: ["--use-fake-ui-for-media-stream", FAKE_CAMERA, ...GPU] },
});

declare global {
  interface Window {
    /** What the app exposes in dev builds (src/app.ts). */
    __airtaal?: { notesPlayed: number; playerNotes: number; audioState: () => string; destroy: () => void };
    /** Streams the page got from the camera, kept by keepStreams. */
    __streams?: MediaStream[];
  }
}

async function startReplay(page: Page): Promise<void> {
  await page.goto("/studio?replay=jam");
  await page.getByRole("button", { name: "Start playing" }).click();
  await expect(page.locator("canvas")).toBeVisible(LOAD);
  await expect(page.getByRole("button", { name: "Start playing" })).toBeHidden(LOAD);
}

const record = (page: Page) => page.getByRole("button", { name: "Record", exact: true });
const stop = (page: Page) => page.getByRole("button", { name: "Stop recording" });
const preview = (page: Page) => page.getByRole("dialog", { name: "Your clip" });

/** Waits until the recording's countdown clock shows `seconds` or less. */
async function recordedUntil(page: Page, seconds: number): Promise<void> {
  const left = async () => Number((await page.getByRole("timer").textContent())?.split(":")[1]);
  await expect.poll(left, { timeout: 40_000 }).toBeLessThanOrEqual(seconds);
}

/** What the browser does when the tab is left or comes back. */
const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);

const audioState = (page: Page) => page.evaluate(() => window.__airtaal?.audioState());

const notes = (page: Page) => page.evaluate(() => window.__airtaal?.playerNotes ?? 0);

test("Start brings up the stage and the player's strikes sound", async ({ page }) => {
  await page.goto("/studio?replay=jam");
  await expect(page.getByText("Your camera stays on your device. Nothing is uploaded unless you choose to submit a reel.")).toBeVisible();
  await page.getByRole("button", { name: "Start playing" }).click();
  await expect(page.locator("canvas")).toBeVisible(LOAD);
  await expect.poll(() => notes(page), LOAD).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__airtaal?.audioState())).toBe("running");
  await expect(page.getByRole("button", { name: "Start playing" })).toBeHidden();
});

test("a blocked camera is explained, and Retry works once it is allowed", async ({ baseURL }) => {
  // A fake camera, but without the config's flag that answers every permission prompt with yes.
  const browser = await chromium.launch({ channel: "chromium", args: [FAKE_CAMERA, ...GPU] });
  try {
    const context = await browser.newContext({ baseURL: baseURL! });
    const page = await context.newPage();
    await page.goto("/studio");
    await page.getByRole("button", { name: "Start playing" }).click();
    await expect(page.getByRole("alert")).toContainText("The camera is blocked");
    // The failed start let go of everything: no sound is left running and no stage is left behind.
    await expect.poll(() => page.evaluate(() => window.__airtaal?.audioState())).toBe("closed");
    await expect(page.locator("canvas")).toHaveCount(0);

    await context.grantPermissions(["camera"]);
    await page.getByRole("button", { name: "Retry" }).click();
    // The real camera path with the real models. The fake camera shows no person, so the stage asks for one.
    await expect(page.locator("canvas")).toBeVisible(LOAD);
    await expect(page.getByText("Step back until you fit")).toBeVisible(LOAD);
    await expect(page.getByRole("alert")).toBeHidden();
    expect(await page.evaluate(() => window.__airtaal?.audioState())).toBe("running");
  } finally {
    await browser.close();
  }
});

const domError = (name: string) =>
  `navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("test", "${name}"));`;

for (const [what, script, message] of [
  ["no camera", domError("NotFoundError"), "No camera found"],
  ["a camera another app holds", domError("NotReadableError"), "The camera is in use"],
  [
    "no WebGL 2",
    `const get = HTMLCanvasElement.prototype.getContext;
     HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === "webgl2" ? null : get.call(this, type, ...rest); };`,
    "This browser cannot draw the stage",
  ],
] as const) {
  test(`${what} is explained with a Retry`, async ({ page }) => {
    await page.addInitScript(script);
    await page.goto("/studio");
    await page.getByRole("button", { name: "Start playing" }).click();
    await expect(page.getByRole("alert")).toContainText(message, LOAD);
    await expect(page.getByRole("button", { name: "Retry" })).toBeFocused();
  });
}

for (const [what, url, message] of [
  ["art", "**/stage-art/tanpura.svg", "The stage did not load"],
  ["model", "**/mediapipe/*.task", "Hand tracking did not load"],
] as const) {
  test(`${what} that does not load is explained, and Retry loads it`, async ({ page }) => {
    await page.route(url, (route) => route.abort());
    await page.goto("/studio");
    await page.getByRole("button", { name: "Start playing" }).click();
    await expect(page.getByRole("alert")).toContainText(message, LOAD);
    await expect(page.locator("canvas")).toHaveCount(0);

    await page.unroute(url);
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText("Step back until you fit")).toBeVisible(LOAD);
  });
}

test("Record, Stop, and the clip plays in the preview; Retake goes back to the stage", async ({ page }) => {
  await startReplay(page);
  await record(page).click();
  await expect(page.getByRole("button", { name: "Cancel recording" })).toBeVisible();
  await expect(stop(page)).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText("0:30");
  await recordedUntil(page, 26);
  await stop(page).click();

  await expect(preview(page)).toBeVisible({ timeout: 20_000 });
  const video = page.locator("video");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.duration), LOAD).toBeGreaterThan(3);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.duration)).toBeLessThan(30);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), LOAD).toBeGreaterThan(0.5);
  expect(await video.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight, v.error])).toEqual([1080, 1920, null]);
  await expect(page.getByLabel("Caption")).toHaveValue("I just played tabla in the air \u{1F941} #AirTaal https://music-orchestra-team.vercel.app");
  // The stage is silent while the clip plays.
  await expect.poll(() => audioState(page)).toBe("suspended");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toMatch(/^airtaal-.*\.(mp4|webm)$/);

  const url = await video.evaluate((v: HTMLVideoElement) => v.src);
  await page.getByRole("button", { name: "Retake" }).click();
  await expect(preview(page)).toBeHidden();
  await expect(record(page)).toBeVisible();
  await expect.poll(() => audioState(page)).toBe("running");
  expect(await page.evaluate((u) => fetch(u).then(() => "alive", () => "revoked"), url)).toBe("revoked");
  const before = await notes(page);
  await expect.poll(() => notes(page), LOAD).toBeGreaterThan(before);
});

test("the countdown can be cancelled, and nothing is recorded", async ({ page }) => {
  await page.addInitScript(() => {
    const start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function (...args) {
      document.documentElement.dataset.recorded = "yes";
      start.apply(this, args);
    };
  });
  await startReplay(page);
  await record(page).click();
  await expect(page.locator(".at-count")).toContainText("3");
  await expect(page.locator(".at-count")).toContainText("2");
  await page.getByRole("button", { name: "Cancel recording" }).click();
  await expect(record(page)).toBeVisible();
  await expect(page.locator(".at-count")).toBeHidden();
  // Well past where the countdown would have ended, measured in strokes the player has made since.
  const before = await notes(page);
  await expect.poll(() => notes(page), LOAD).toBeGreaterThan(before + 5);
  await expect(record(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.recorded)).toBeUndefined();
});

test("a browser that cannot record says so in place of the button, and the rest works", async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, "MediaRecorder"));
  await startReplay(page);
  await expect(page.getByText("This browser cannot record video.")).toBeVisible();
  await expect(record(page)).toBeHidden();
  await expect.poll(() => notes(page), LOAD).toBeGreaterThan(0);
});

test("a recorder that fails midway still gives the part it saved", async ({ page }) => {
  await page.addInitScript(() => {
    const start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function (...args) {
      start.apply(this, args);
      let pieces = 0;
      this.addEventListener("dataavailable", () => {
        if (++pieces === 2) this.dispatchEvent(new Event("error"));
      });
    };
  });
  await startReplay(page);
  await record(page).click();
  await expect(preview(page)).toBeVisible(LOAD);
  await expect(page.getByText("The recording stopped early. This is the part that was saved.")).toBeVisible();
  await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime), LOAD).toBeGreaterThan(0.5);
});

test("Share cannot be pressed twice while the share sheet is open", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = (data) =>
      new Promise((done) => {
        document.documentElement.dataset.shared = data?.text ?? "";
        document.addEventListener("test-shared", () => done(), { once: true });
      });
  });
  await startReplay(page);
  await record(page).click();
  await recordedUntil(page, 28);
  await stop(page).click();
  const share = page.getByRole("button", { name: "Share" });
  await share.click(LOAD);
  await expect(share).toBeDisabled();
  await page.evaluate(() => document.dispatchEvent(new Event("test-shared")));
  await expect(share).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.dataset.shared)).toContain("#AirTaal");
});

test("leaving the tab pauses the sound and coming back resumes it", async ({ page }) => {
  await startReplay(page);
  await setHidden(page, true);
  await expect.poll(() => audioState(page)).toBe("suspended");
  await setHidden(page, false);
  await expect.poll(() => audioState(page)).toBe("running");
  await expect(page.getByRole("button", { name: "Tap to continue" })).toBeHidden();
});

test("leaving the tab while recording ends the clip there", async ({ page }) => {
  await startReplay(page);
  await record(page).click();
  await recordedUntil(page, 28);
  await setHidden(page, true);
  await setHidden(page, false);
  await expect(preview(page)).toBeVisible(LOAD);
  await expect.poll(() => audioState(page)).toBe("suspended");
});

test("sound that does not come back by itself asks for a tap", async ({ page }) => {
  await page.addInitScript(() => {
    const resume = AudioContext.prototype.resume;
    AudioContext.prototype.resume = function () {
      // What iOS does while a call or another app holds the audio: the promise stays pending.
      return document.documentElement.dataset.interrupted ? new Promise<void>(() => undefined) : resume.call(this);
    };
  });
  await startReplay(page);
  await setHidden(page, true);
  await expect.poll(() => audioState(page)).toBe("suspended");
  await page.evaluate(() => (document.documentElement.dataset.interrupted = "yes"));
  await setHidden(page, false);
  const gate = page.getByRole("button", { name: "Tap to continue" });
  await expect(gate).toBeVisible();
  await page.evaluate(() => delete document.documentElement.dataset.interrupted);
  await gate.click();
  await expect(gate).toBeHidden();
  expect(await audioState(page)).toBe("running");
});

/** Keeps the streams the app opens where the test can reach them. */
const keepStreams = (page: Page) =>
  page.addInitScript(() => {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const streams: MediaStream[] = (window.__streams = []);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const stream = await open(c);
      streams.push(stream);
      return stream;
    };
  });
const trackStates = (page: Page) => page.evaluate(() => window.__streams?.flatMap((s) => s.getTracks().map((t) => t.readyState)));

test("a camera that goes away mid-session is explained, after the clip it was recording", async ({ page }) => {
  await keepStreams(page);
  await page.goto("/studio");
  await page.getByRole("button", { name: "Start playing" }).click();
  await record(page).click(LOAD);
  await recordedUntil(page, 28);
  await page.evaluate(() => window.__streams?.[0]?.getTracks()[0]?.dispatchEvent(new Event("ended")));
  await expect(preview(page)).toBeVisible(LOAD);
  await page.getByRole("button", { name: "Retake" }).click();
  await expect(page.getByRole("alert")).toContainText("The camera stopped");
  expect(await trackStates(page)).toEqual(["ended"]);

  await page.getByRole("button", { name: "Retry" }).click();
  await expect(record(page)).toBeVisible(LOAD);
  expect(await trackStates(page)).toEqual(["ended", "live"]);
});

test("destroy lets go of the camera, the sound, the stage and a running recording", async ({ page }) => {
  await keepStreams(page);
  await page.goto("/studio");
  await page.getByRole("button", { name: "Start playing" }).click();
  await record(page).click(LOAD);
  await recordedUntil(page, 29);
  await page.evaluate(() => window.__airtaal?.destroy());
  expect(await trackStates(page)).toEqual(["ended"]);
  await expect.poll(() => audioState(page)).toBe("closed");
  await expect(page.locator("#app > *")).toHaveCount(0);
  await expect(page.locator("dialog")).toHaveCount(0);
});
