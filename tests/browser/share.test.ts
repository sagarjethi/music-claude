import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { shareOrDownload } from "../../src/record/share";

const clip = new Blob(["clip"], { type: "video/mp4" });
let downloads: { name: string; href: string }[];
let revoked: string[];

beforeEach(() => {
  downloads = [];
  revoked = [];
  vi.useFakeTimers();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ name: this.download, href: this.href });
  });
  const revoke = URL.revokeObjectURL.bind(URL);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
    revoked.push(url);
    revoke(url);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "share");
  Reflect.deleteProperty(navigator, "canShare");
});

/** Puts a share sheet in the browser; headless Chromium has none. */
function shareSheet(share: (data: ShareData) => Promise<void>, canShare = true) {
  const spy = vi.fn(share);
  Object.defineProperty(navigator, "share", { value: spy, configurable: true });
  Object.defineProperty(navigator, "canShare", { value: (d: ShareData) => canShare && !!d.files?.length, configurable: true });
  return spy;
}

test("the clip goes to the share sheet as a file with the text", async () => {
  const share = shareSheet(async () => {});
  expect(await shareOrDownload(clip, "airtaal", "Made with AirTaal")).toBe("shared");
  const data = share.mock.calls[0]![0];
  expect(data.text).toBe("Made with AirTaal");
  expect(data.files).toHaveLength(1);
  expect(data.files![0]!.name).toBe("airtaal.mp4");
  expect(data.files![0]!.type).toBe("video/mp4");
  expect(await data.files![0]!.text()).toBe("clip");
  expect(downloads).toEqual([]);
});

test.each([
  ["closing the share sheet", "AbortError"],
  ["asking again while a share is open", "InvalidStateError"],
])("%s is a cancel, not a download", async (_name, error) => {
  shareSheet(() => Promise.reject(new DOMException("no", error)));
  expect(await shareOrDownload(clip, "airtaal", "")).toBe("cancelled");
  expect(downloads).toEqual([]);
});

test.each(["NotAllowedError", "DataError"])("a share that fails with %s downloads the clip instead", async (name) => {
  shareSheet(() => Promise.reject(new DOMException("no", name)));
  expect(await shareOrDownload(clip, "airtaal", "")).toBe("downloaded");
  expect(downloads.map((d) => d.name)).toEqual(["airtaal.mp4"]);
});

test("a browser that cannot share files downloads the clip", async () => {
  const share = shareSheet(async () => {}, false);
  expect(await shareOrDownload(clip, "airtaal", "")).toBe("downloaded");
  expect(share).not.toHaveBeenCalled();
  expect(downloads).toHaveLength(1);
});

test("a download holds the clip's bytes, then its object URL is revoked and no link is left behind", async () => {
  expect(await shareOrDownload(clip, "airtaal", "")).toBe("downloaded");
  const { href } = downloads[0]!;
  expect(await (await fetch(href)).text()).toBe("clip");
  expect(revoked).toEqual([]);
  vi.runAllTimers();
  expect(revoked).toEqual([href]);
  expect(document.querySelector("a[download]")).toBeNull();
});

test.each([
  ["video/mp4", "airtaal", "airtaal.mp4"],
  ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "airtaal.webm", "airtaal.mp4"],
  ["video/webm;codecs=vp9,opus", "airtaal", "airtaal.webm"],
  ["video/webm", "airtaal.mp4", "airtaal.webm"],
  ["video/webm", "take 1.5", "take 1.5.webm"],
])("a %s clip named %s is saved as %s", async (type, name, saved) => {
  await shareOrDownload(new Blob(["clip"], { type }), name, "");
  expect(downloads[0]!.name).toBe(saved);
});
