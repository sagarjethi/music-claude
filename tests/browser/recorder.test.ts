import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { peak } from "./audioHelpers";
import { pickMimeType, Recorder, RecordingError, recordingUnsupportedReason } from "../../src/record/recorder";

// Audio starts only after a user gesture, as in the app. One click lasts for the whole page; it comes before any
// drawing, because a click waits many frames to be delivered while a full-size canvas repaints.
beforeAll(() => userEvent.click(document.body));

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanups.splice(0)) await undo();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The stage's shape at a quarter of its pixels: headless Chromium paints and encodes on the CPU. */
const WIDTH = 540;
const HEIGHT = 960;
/** Real recordings take real time, and much more of it on a busy machine. */
vi.setConfig({ testTimeout: 90_000 });

/** A moving picture and a 440 Hz tone, standing in for the stage and the mixer's record tap. */
async function makeSources() {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const g = canvas.getContext("2d")!;
  let raf = 0;
  const draw = () => {
    // Moves with the clock, not per frame, so it looks the same at any frame rate.
    const seconds = performance.now() / 1000;
    g.fillStyle = `hsl(${(seconds * 90) % 360} 80% 50%)`;
    g.fillRect(0, 0, WIDTH, HEIGHT);
    g.fillStyle = "white";
    g.fillRect((seconds * 180) % 500, 200, 40, 400);
    raf = requestAnimationFrame(draw);
  };
  draw();
  // No output device: nothing here is listened to, and opening the speakers is slow on a busy machine.
  const ctx = new AudioContext({ sinkId: { type: "none" } } as AudioContextOptions);
  const tone = new OscillatorNode(ctx, { frequency: 440 });
  const tap = ctx.createMediaStreamDestination();
  tone.connect(tap);
  tone.start();
  cleanups.push(() => {
    cancelAnimationFrame(raf);
    return ctx.close();
  });
  await ctx.resume();
  return { canvas, audio: tap.stream };
}

/** The same kinds of stream with nothing in them, for tests that never encode. */
function emptySources() {
  const canvas = document.createElement("canvas");
  canvas.getContext("2d");
  const ctx = new AudioContext({ sinkId: { type: "none" } } as AudioContextOptions);
  cleanups.push(() => ctx.close());
  return { canvas, audio: ctx.createMediaStreamDestination().stream };
}

/** Loads the clip as the preview sheet would. Recorded WebM has no duration until it is seeked to its end. */
async function loadClip(blob: Blob): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  const url = URL.createObjectURL(blob);
  cleanups.push(() => URL.revokeObjectURL(url));
  video.muted = true;
  const event = (name: string) =>
    new Promise<void>((resolve, reject) => {
      video.addEventListener(name, () => resolve(), { once: true });
      video.addEventListener("error", () => reject(new Error(video.error?.message)), { once: true });
    });
  const loaded = event("loadedmetadata");
  video.src = url;
  await loaded;
  if (video.duration === Infinity) {
    const seeked = event("seeked");
    video.currentTime = 1e6;
    await seeked;
  }
  return video;
}

async function decodeAudio(blob: Blob): Promise<AudioBuffer> {
  return new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer());
}

/** The average colour of the frame at `time`. */
async function colourAt(video: HTMLVideoElement, time: number): Promise<number[]> {
  const seeked = new Promise((r) => video.addEventListener("seeked", r, { once: true }));
  video.currentTime = time;
  await seeked;
  const g = new OffscreenCanvas(1, 1).getContext("2d")!;
  g.drawImage(video, 0, 0, 1, 1);
  return [...g.getImageData(0, 0, 1, 1).data.subarray(0, 3)];
}

const noTick = () => {};

/** A delivered piece larger than this holds media: the header MP4 starts with is about 1 KB. */
const MEDIA_BYTES = 10 * 1024;

/** The browser's own recorder, watched so that tests wait for encoded media instead of for time to pass. */
class WatchedRecorder extends MediaRecorder {
  static last: WatchedRecorder;
  mediaPieces = 0;
  bytes = 0;
  readonly stopped: Promise<unknown>;
  constructor(stream: MediaStream, options?: MediaRecorderOptions) {
    super(stream, options);
    WatchedRecorder.last = this;
    this.addEventListener("dataavailable", (e) => {
      this.bytes += e.data.size;
      if (e.data.size > MEDIA_BYTES) this.mediaPieces++;
    });
    this.stopped = new Promise((r) => this.addEventListener("stop", r));
  }
}

/** A recorder on the real encoder, limited to one container when given. */
async function realRecorder(container = "") {
  const isTypeSupported = MediaRecorder.isTypeSupported.bind(MediaRecorder);
  vi.spyOn(MediaRecorder, "isTypeSupported").mockImplementation((m) => m.startsWith(container) && isTypeSupported(m));
  vi.stubGlobal("MediaRecorder", WatchedRecorder);
  const { canvas, audio } = await makeSources();
  return { canvas, audio, recorder: new Recorder(canvas, audio) };
}

/** Waits until the running recording has delivered this many pieces of media, each at least about a second long. */
async function mediaDelivered(pieces = 1) {
  const { last } = WatchedRecorder;
  await vi.waitFor(() => expect(last.mediaPieces).toBeGreaterThanOrEqual(pieces), { timeout: 60_000 });
}

test("clips are MP4 when the browser can record it, H.264 with AAC first", () => {
  expect(pickMimeType(() => true)).toBe("video/mp4;codecs=avc1.42E01E,mp4a.40.2");
  expect(pickMimeType((m) => m === "video/mp4" || m.startsWith("video/webm"))).toBe("video/mp4");
});

test("clips fall back to WebM, VP9 before VP8, and to nothing", () => {
  expect(pickMimeType((m) => m.startsWith("video/webm"))).toBe("video/webm;codecs=vp9,opus");
  expect(pickMimeType((m) => m.startsWith("video/webm") && !m.includes("vp9"))).toBe("video/webm;codecs=vp8,opus");
  expect(pickMimeType((m) => m === "video/webm")).toBe("video/webm");
  expect(pickMimeType(() => false)).toBeNull();
});

test("recording is supported here, with no reason to hide it", () => {
  expect(Recorder.supported()).toBe(true);
  expect(recordingUnsupportedReason()).toBeNull();
});

test.each([
  ["MediaRecorder is missing", () => vi.stubGlobal("MediaRecorder", undefined)],
  ["no format is supported", () => vi.spyOn(MediaRecorder, "isTypeSupported").mockReturnValue(false)],
  ["canvas capture is missing", () => vi.stubGlobal("HTMLCanvasElement", class {})],
])("recording is unsupported with a one-line reason when %s", (_name, breakIt) => {
  breakIt();
  expect(Recorder.supported()).toBe(false);
  expect(recordingUnsupportedReason()).toMatch(/^[^\n]+\.$/);
});

test.each(["video/mp4", "video/webm"])("a recorded %s clip plays back with moving picture and sound", async (container) => {
  const { recorder } = await realRecorder(container);
  recorder.start({ maxSeconds: null, onTick: noTick });
  await mediaDelivered(2);
  const blob = await recorder.stop();

  expect(blob.type).toBe(container);
  expect(blob.size).toBeGreaterThan(10 * 1024);
  const video = await loadClip(blob);
  expect([video.videoWidth, video.videoHeight]).toEqual([540, 960]);
  expect(video.duration).toBeGreaterThan(1);
  const { duration } = video;
  const colours: number[][] = [];
  for (const part of [0, 0.25, 0.5, 0.75]) colours.push(await colourAt(video, duration * part));
  const change = colours.map((c) => Math.max(...c.map((v, i) => Math.abs(v - colours[0]![i]!))));
  expect(Math.max(...change)).toBeGreaterThan(50);
  const sound = await decodeAudio(blob);
  expect(sound.duration).toBeGreaterThan(1);
  expect(peak(sound.getChannelData(0), 0, sound.duration, sound.sampleRate)).toBeGreaterThan(0.5);
});

test("stopping ends the canvas capture but leaves the shared audio tap live for the next clip", async () => {
  const { canvas, audio, recorder } = await realRecorder();
  const captures: MediaStream[] = [];
  const captureStream = canvas.captureStream.bind(canvas);
  canvas.captureStream = (fps) => {
    const stream = captureStream(fps);
    captures.push(stream);
    return stream;
  };
  for (let take = 0; take < 2; take++) {
    recorder.start({ maxSeconds: null, onTick: noTick });
    await mediaDelivered();
    expect((await recorder.stop()).size).toBeGreaterThan(0);
  }
  expect(captures.flatMap((s) => s.getTracks()).map((t) => t.readyState)).toEqual(["ended", "ended"]);
  expect(audio.getTracks().map((t) => t.readyState)).toEqual(["live"]);
});

test("stopping twice gives the same clip and reports it once", async () => {
  const { recorder } = await realRecorder();
  const onStop = vi.fn();
  recorder.start({ maxSeconds: null, onTick: noTick, onStop });
  await mediaDelivered();
  const [first, second] = await Promise.all([recorder.stop(), recorder.stop()]);
  expect(second).toBe(first);
  expect(await recorder.stop()).toBe(first);
  expect(onStop.mock.calls).toEqual([[first]]);
});

test("a capped recording stops itself and hands over the clip stop() gives", async () => {
  const { recorder } = await realRecorder();
  const began = performance.now();
  const clip = await new Promise<Blob>((onStop, onError) => {
    recorder.start({ maxSeconds: 3, onTick: noTick, onStop, onError });
  });
  expect(performance.now() - began).toBeGreaterThan(2900);
  expect(await recorder.stop()).toBe(clip);
  expect((await loadClip(clip)).duration).toBeGreaterThan(0.5);
});

test.each(["video/mp4", "video/webm"])("a %s recording that fails keeps everything the encoder delivered", async (container) => {
  const { recorder } = await realRecorder(container);
  const onError = vi.fn();
  recorder.start({ maxSeconds: null, onTick: noTick, onError });
  await mediaDelivered();
  const real = WatchedRecorder.last;
  // Browsers refuse a new track in a stream being recorded: a real error, with media still in the encoder.
  real.stream.addTrack(emptySources().canvas.captureStream().getVideoTracks()[0]!);
  await real.stopped;
  await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
  const error = onError.mock.calls[0]![0] as RecordingError;
  await expect(recorder.stop()).rejects.toBe(error);
  expect(error.message).toContain("failed");
  expect(error.partial!.size).toBe(real.bytes);
  expect((await loadClip(error.partial!)).duration).toBeGreaterThan(0.5);
});

test("stopping before starting is rejected", async () => {
  const { canvas, audio } = emptySources();
  await expect(new Recorder(canvas, audio).stop()).rejects.toThrow("not started");
});

test("starting twice throws and leaves the running recording alone", async () => {
  const { recorder } = await realRecorder();
  recorder.start({ maxSeconds: null, onTick: noTick });
  expect(() => recorder.start({ maxSeconds: null, onTick: noTick })).toThrow("already recording");
  await mediaDelivered();
  const stopping = recorder.stop();
  expect(() => recorder.start({ maxSeconds: null, onTick: noTick })).toThrow("already recording");
  expect((await stopping).size).toBeGreaterThan(0);
});

test.each([0, -1, NaN, Infinity])("a cap of %s seconds is refused", (maxSeconds) => {
  const { canvas, audio } = emptySources();
  expect(() => new Recorder(canvas, audio).start({ maxSeconds, onTick: noTick })).toThrow("maxSeconds");
});

test("starting in a browser that cannot record throws the reason", () => {
  const { canvas, audio } = emptySources();
  vi.spyOn(MediaRecorder, "isTypeSupported").mockReturnValue(false);
  const reason = recordingUnsupportedReason()!;
  expect(() => new Recorder(canvas, audio).start({ maxSeconds: null, onTick: noTick })).toThrow(reason);
});

/** Stands in for the browser's encoder, for exact times and for failures it cannot be made to have. Tests drive its events. */
class FakeMediaRecorder extends EventTarget {
  static last: FakeMediaRecorder;
  static isTypeSupported = () => true;
  state = "inactive";
  readonly stream: MediaStream;
  readonly options: MediaRecorderOptions;
  timeslice: number | undefined;
  constructor(stream: MediaStream, options: MediaRecorderOptions) {
    super();
    this.stream = stream;
    this.options = options;
    FakeMediaRecorder.last = this;
    // Ends the recording a test leaves running, so no capture or clock outlives it.
    cleanups.push(() => this.dispatchEvent(new Event("stop")));
  }
  start(timeslice?: number) {
    this.timeslice = timeslice;
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
  }
  data(text: string) {
    this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob([text]) }));
  }
  /** The browser's last events: what was still in the encoder, then stop. */
  finish(text: string) {
    this.state = "inactive";
    this.data(text);
    this.dispatchEvent(new Event("stop"));
  }
  /** Browsers report the error first and then finish() as usual. */
  error(message: string) {
    this.state = "inactive";
    this.dispatchEvent(Object.assign(new Event("error"), { error: new DOMException(message, "EncodingError") }));
  }
  fail(message: string, lastData: string) {
    this.error(message);
    this.finish(lastData);
  }
}

function startFake(maxSeconds: number | null = null) {
  const { canvas, audio } = emptySources();
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  const recorder = new Recorder(canvas, audio);
  const onStop = vi.fn();
  const onError = vi.fn();
  const onTick = vi.fn();
  recorder.start({ maxSeconds, onTick, onStop, onError });
  return { recorder, audio, onTick, onStop, onError, fake: FakeMediaRecorder.last };
}

test("clips are encoded at 8 Mbps video and 192 kbps audio, in one-second pieces", () => {
  const { fake } = startFake();
  expect(fake.options).toMatchObject({ videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 192_000 });
  expect(fake.timeslice).toBe(1000);
});

test("a capped recording counts down each second and stops exactly at the cap", async () => {
  vi.useFakeTimers();
  const { fake, onTick } = startFake(3);
  await vi.advanceTimersByTimeAsync(2999);
  expect(onTick.mock.calls).toEqual([[2], [1]]);
  expect(fake.state).toBe("recording");
  await vi.advanceTimersByTimeAsync(1);
  expect(onTick.mock.calls).toEqual([[2], [1], [0]]);
  expect(fake.state).toBe("inactive");
  await vi.advanceTimersByTimeAsync(5000);
  expect(onTick).toHaveBeenCalledTimes(3);
});

test("an uncapped recording ticks without a countdown, until it is stopped", async () => {
  vi.useFakeTimers();
  const { recorder, fake, onTick } = startFake();
  await vi.advanceTimersByTimeAsync(2500);
  expect(onTick.mock.calls).toEqual([[null], [null]]);
  const stopping = recorder.stop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(onTick).toHaveBeenCalledTimes(2);
  fake.finish("clip");
  await stopping;
});

test("stopping by hand while the cap's stop is finishing gives the one clip", async () => {
  vi.useFakeTimers();
  const { recorder, fake, onStop, onError } = startFake(2);
  const stop = vi.spyOn(fake, "stop");
  await vi.advanceTimersByTimeAsync(2000);
  const stopping = recorder.stop();
  expect(stop).toHaveBeenCalledOnce();
  fake.finish("clip");
  const clip = await stopping;
  expect(await clip.text()).toBe("clip");
  expect(onStop.mock.calls).toEqual([[clip]]);
  expect(onError).not.toHaveBeenCalled();
});

test("an encoder failure is reported with all that was recorded, and frees the recorder", async () => {
  const { recorder, audio, onStop, onError, fake } = startFake();
  fake.data("first second");
  fake.fail("encoder died", ", last piece");
  await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
  const error = onError.mock.calls[0]![0] as RecordingError;
  expect(error).toBeInstanceOf(RecordingError);
  expect(error.message).toContain("encoder died");
  expect(await error.partial!.text()).toBe("first second, last piece");
  await expect(recorder.stop()).rejects.toBe(error);
  expect(onStop).not.toHaveBeenCalled();
  expect(fake.stream.getTracks().map((t) => t.readyState)).toEqual(["ended", "ended"]);
  expect(audio.getTracks().map((t) => t.readyState)).toEqual(["live"]);
  expect(() => recorder.start({ maxSeconds: null, onTick: noTick })).not.toThrow();
});

test("an empty recording is an error, not an empty clip", async () => {
  const { recorder, fake } = startFake();
  const stopping = recorder.stop();
  fake.finish("");
  await expect(stopping).rejects.toThrow("empty");
  await expect(stopping).rejects.toHaveProperty("partial", null);
});

test.each([
  ["after stop()", (recorder: Recorder) => void recorder.stop().catch(() => {}), "did not finish"],
  ["after an error", (_: Recorder, fake: FakeMediaRecorder) => fake.error("encoder died"), "encoder died"],
])("an encoder that never finishes %s is an error, not a hang", async (_name, end, message) => {
  vi.useFakeTimers();
  const { recorder, audio, onError, fake } = startFake();
  fake.data("kept");
  end(recorder, fake);
  await vi.advanceTimersByTimeAsync(9999);
  expect(onError).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(onError).toHaveBeenCalledOnce();
  const error = onError.mock.calls[0]![0] as RecordingError;
  expect(error.message).toContain(message);
  expect(await error.partial!.text()).toBe("kept");
  expect(fake.stream.getTracks().map((t) => t.readyState)).toEqual(["ended", "ended"]);
  expect(audio.getTracks().map((t) => t.readyState)).toEqual(["live"]);
});

test("a recorder that refuses to start throws, releases its tracks and can be retried", async () => {
  const { canvas, audio } = emptySources();
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  const refuse = vi.spyOn(FakeMediaRecorder.prototype, "start").mockImplementationOnce(() => {
    throw new DOMException("no encoder", "NotSupportedError");
  });
  const recorder = new Recorder(canvas, audio);
  expect(() => recorder.start({ maxSeconds: null, onTick: noTick })).toThrow("no encoder");
  expect(refuse).toHaveBeenCalledOnce();
  expect(FakeMediaRecorder.last.stream.getTracks().map((t) => t.readyState)).toEqual(["ended", "ended"]);
  await expect(recorder.stop()).rejects.toThrow("not started");
  expect(() => recorder.start({ maxSeconds: null, onTick: noTick })).not.toThrow();
});
