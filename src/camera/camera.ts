export type CameraErrorKind = "denied" | "notFound" | "busy" | "other";

export class CameraError extends Error {
  readonly kind: CameraErrorKind;
  constructor(kind: CameraErrorKind, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CameraError";
    this.kind = kind;
  }
}

function kindOf(err: unknown): CameraErrorKind {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "notFound";
  // The camera exists and is allowed but cannot be read, nearly always because another app holds it.
  if (name === "NotReadableError") return "busy";
  return "other";
}

/** Opens the front camera. Frames stay on the device; nothing is uploaded. */
export async function openCamera(): Promise<{ video: HTMLVideoElement; stream: MediaStream }> {
  const media = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
  if (!media?.getUserMedia) throw new CameraError("other", "Camera API unavailable (a secure https context is required)");
  let stream: MediaStream;
  try {
    stream = await media.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (err) {
    throw new CameraError(kindOf(err), err instanceof Error ? err.message : String(err), { cause: err });
  }
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  try {
    await video.play();
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    throw new CameraError("other", "Camera stream could not start", { cause: err });
  }
  return { video, stream };
}
