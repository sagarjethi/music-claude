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
    ["NotReadableError", "other"],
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
});
