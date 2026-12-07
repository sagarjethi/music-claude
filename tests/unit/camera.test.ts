import { afterEach, describe, expect, it, vi } from "vitest";
import { CameraError, openCamera } from "../../src/camera/camera";

function stubGetUserMedia(impl: () => Promise<MediaStream>) {
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(impl) } });
}
const domError = (name: string) => Object.assign(new Error(name), { name });

describe("openCamera", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["NotAllowedError", "denied"],
    ["SecurityError", "denied"],
    ["NotFoundError", "notFound"],
    ["OverconstrainedError", "notFound"],
    ["NotReadableError", "busy"],
    ["AbortError", "other"],
  ])("rejects %s as CameraError kind %s", async (name, kind) => {
    stubGetUserMedia(() => Promise.reject(domError(name)));
    const err = await openCamera().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CameraError);
    expect((err as CameraError).kind).toBe(kind);
  });

  it("rejects with kind other when the camera API is unavailable (insecure context)", async () => {
    vi.stubGlobal("navigator", {});
    const err = await openCamera().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CameraError);
    expect((err as CameraError).kind).toBe("other");
  });

  it("stops the stream tracks when the video cannot start playing", async () => {
    const track = { stop: vi.fn() };
    const stream = { getTracks: () => [track] } as unknown as MediaStream;
    stubGetUserMedia(() => Promise.resolve(stream));
    vi.stubGlobal("document", {
      createElement: () => ({ play: () => Promise.reject(domError("NotAllowedError")) }),
    });
    const err = await openCamera().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CameraError);
    expect((err as CameraError).kind).toBe("other");
    expect(track.stop).toHaveBeenCalledOnce();
  });
});
