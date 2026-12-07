import { chromium, expect as baseExpect, test, type Page } from "@playwright/test";

/** Every wait ends on a condition, so a long limit costs nothing and lets a busy machine finish. */
const expect = baseExpect.configure({ timeout: 30_000 });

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
  actionTimeout: 30_000,
  channel: "chromium",
  launchOptions: { args: ["--use-fake-ui-for-media-stream", FAKE_CAMERA, ...GPU] },
});

declare global {
  interface Window {
    /** What the app exposes in dev builds (src/app.ts). */
    __airtaal?: { notesPlayed: number; playerNotes: number; audioState: () => string; destroy: () => void };
    /** Streams the page got from the camera, kept by keepStreams. */
    __streams?: MediaStream[];
    /** The video element that plays the camera. */
    __camera?: HTMLMediaElement;
  }
}

async function startReplay(page: Page): Promise<void> {
  await page.goto("/studio?replay=jam");
  await page.getByRole("button", { name: "Start playing" }).click();
  // The canvas is there while the stage still loads; the controls come when it is live.
  await expect(page.locator(".at-live")).toBeVisible(LOAD);
}

const record = (page: Page) => page.getByRole("button", { name: "Record", exact: true });
const stop = (page: Page) => page.getByRole("button", { name: "Stop recording" });
const preview = (page: Page) => page.getByRole("dialog", { name: "Your clip" });

/** Waits until the recording's clock shows `seconds` or more. */
async function recordedFor(page: Page, seconds: number): Promise<void> {
  const passed = async () => Number(/^0:(\d\d) \/ 0:30$/.exec((await page.getByRole("timer").textContent()) ?? "")?.[1]);
  await expect.poll(passed, { timeout: 40_000 }).toBeGreaterThanOrEqual(seconds);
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
  await expect(page.getByRole("timer")).toHaveText("0:00 / 0:30");
  await recordedFor(page, 4);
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
  await recordedFor(page, 2);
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

test("a stage that gets ready after the tab was left stays silent until the tab is back", async ({ page }) => {
  let finish = () => {};
  const held = new Promise<void>((done) => (finish = done));
  await page.route("**/stage-art/tanpura.svg", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/studio?replay=jam");
  await page.getByRole("button", { name: "Start playing" }).click();
  await expect(page.getByText("Painting the stage")).toBeVisible();
  await expect.poll(() => audioState(page)).toBe("running");
  await setHidden(page, true);
  finish();
  await expect(page.locator(".at-live")).toBeVisible(LOAD);
  await expect.poll(() => audioState(page)).toBe("suspended");
  await setHidden(page, false);
  await expect.poll(() => audioState(page)).toBe("running");
});

test("sound that starts late, after the tab was left, is stopped again", async ({ page }) => {
  await page.addInitScript(() => {
    const Context = window.AudioContext;
    window.AudioContext = class extends Context {
      constructor(options?: AudioContextOptions) {
        super(options);
        document.addEventListener("test-late-start", () => void this.resume());
        this.addEventListener("statechange", () => (document.documentElement.dataset.states += ` ${this.state}`));
      }
    };
  });
  await startReplay(page);
  await setHidden(page, true);
  await expect.poll(() => audioState(page)).toBe("suspended");
  await page.evaluate(() => {
    document.documentElement.dataset.states = "";
    document.dispatchEvent(new Event("test-late-start"));
  });
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.states)).toBe(" running suspended");
});

test("leaving the tab while recording ends the clip there", async ({ page }) => {
  await startReplay(page);
  await record(page).click();
  await recordedFor(page, 2);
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

test("an interruption while recording ends the clip, with nothing over Stop", async ({ page }) => {
  await page.addInitScript(() => {
    const Context = window.AudioContext;
    window.AudioContext = class extends Context {
      constructor(options?: AudioContextOptions) {
        super(options);
        // A call comes in: the sound stops by itself and resume() stays pending.
        document.addEventListener("test-interrupt", () => {
          this.resume = () => new Promise<void>(() => undefined);
          void this.suspend();
        });
        document.addEventListener("test-call-over", () => Reflect.deleteProperty(this, "resume"));
      }
    };
    // Whether the sound gate was ever up while a clip was being recorded or saved.
    new MutationObserver(() => {
      const state = document.querySelector<HTMLElement>(".at-record")?.dataset.state;
      const gate = document.querySelector<HTMLElement>(".at-gate");
      if (gate && !gate.hidden && (state === "recording" || state === "saving")) document.documentElement.dataset.covered = "yes";
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  await startReplay(page);
  await record(page).click();
  await recordedFor(page, 2);
  await page.evaluate(() => document.dispatchEvent(new Event("test-interrupt")));
  await expect(preview(page)).toBeVisible(LOAD);
  expect(await page.evaluate(() => document.documentElement.dataset.covered)).toBeUndefined();
  await expect.poll(() => page.locator("dialog video").evaluate((v: HTMLVideoElement) => v.currentTime), LOAD).toBeGreaterThan(0.5);

  // Back on the stage the call is still on, so the sound needs a tap.
  await page.getByRole("button", { name: "Retake" }).click();
  const gate = page.getByRole("button", { name: "Tap to continue" });
  await expect(gate).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event("test-call-over")));
  await gate.click();
  await expect(gate).toBeHidden();
});

test("a preview that opens in a hidden tab stays silent until the tab is back", async ({ page }) => {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (document.hidden) document.documentElement.dataset.playedHidden = "yes";
      return play.call(this);
    };
  });
  await startReplay(page);
  await record(page).click();
  await recordedFor(page, 2);
  await setHidden(page, true);
  await expect(preview(page)).toBeVisible(LOAD);
  const video = page.locator("dialog video");
  const state = () => video.evaluate((v: HTMLVideoElement) => [v.paused, Number.isFinite(v.duration) && v.readyState >= 2]);
  await expect.poll(state, LOAD).toEqual([true, true]);
  expect(await page.evaluate(() => document.documentElement.dataset.playedHidden)).toBeUndefined();

  await setHidden(page, false);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), LOAD).toBeGreaterThan(0.2);
  await setHidden(page, true);
  await expect.poll(state).toEqual([true, true]);
  await setHidden(page, false);
  await expect.poll(state).toEqual([false, true]);

  // Paused by hand, left, back: it stays paused. Played by hand, left again: it must stop all the same.
  await video.evaluate((v: HTMLVideoElement) => v.pause());
  await setHidden(page, true);
  await setHidden(page, false);
  await expect.poll(state).toEqual([true, true]);
  const from = await video.evaluate((v: HTMLVideoElement) => v.play().then(() => v.currentTime));
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).not.toBe(from);
  await setHidden(page, true);
  expect(await state()).toEqual([true, true]);
  await setHidden(page, false);
  await expect.poll(state).toEqual([false, true]);
});

test("a camera picture the browser paused plays again when the tab is back", async ({ page }) => {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.srcObject) window.__camera = this;
      return play.call(this);
    };
  });
  await page.goto("/studio");
  await page.getByRole("button", { name: "Start playing" }).click();
  await expect(record(page)).toBeVisible(LOAD);
  await setHidden(page, true);
  await page.evaluate(() => window.__camera?.pause());
  await setHidden(page, false);
  await expect.poll(() => page.evaluate(() => window.__camera?.paused)).toBe(false);
});

test("the screen stays awake while the stage is live, and may sleep when it is not", async ({ page }) => {
  await page.addInitScript(() => {
    let held = 0;
    const show = () => (document.documentElement.dataset.locks = String(held));
    Object.defineProperty(navigator, "wakeLock", {
      value: {
        request: async () => {
          const lock = new EventTarget() as EventTarget & { released: boolean; release: () => Promise<void> };
          held++;
          show();
          lock.released = false;
          lock.release = async () => {
            if (lock.released) return;
            lock.released = true;
            held--;
            show();
          };
          // Browsers take the lock back when the tab is left.
          document.addEventListener("visibilitychange", () => document.hidden && void lock.release());
          return lock;
        },
      },
    });
  });
  const locks = () => page.evaluate(() => document.documentElement.dataset.locks);
  await startReplay(page);
  await expect.poll(locks).toBe("1");
  await setHidden(page, true);
  expect(await locks()).toBe("0");
  await setHidden(page, false);
  await expect.poll(locks).toBe("1");
  await record(page).click();
  await recordedFor(page, 1);
  expect(await locks()).toBe("1");
  await stop(page).click();
  await expect(preview(page)).toBeVisible(LOAD);
  await expect.poll(locks).toBe("0");
  await page.getByRole("button", { name: "Retake" }).click();
  await expect.poll(locks).toBe("1");
  await page.evaluate(() => window.__airtaal?.destroy());
  await expect.poll(locks).toBe("0");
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
  await recordedFor(page, 2);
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
  await recordedFor(page, 1);
  await page.evaluate(() => window.__airtaal?.destroy());
  expect(await trackStates(page)).toEqual(["ended"]);
  await expect.poll(() => audioState(page)).toBe("closed");
  await expect(page.locator("#app > *")).toHaveCount(0);
  await expect(page.locator("dialog")).toHaveCount(0);
});
