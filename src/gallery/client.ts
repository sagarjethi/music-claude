import { uploadPresigned } from "@vercel/blob/client";
import type { RecordingEntry } from "../../api/_meta.js";

export type { RecordingEntry };

export interface RecordingMeta {
  title: string;
  mode: "jam" | "playalong";
  template: string;
  grade?: string;
  accuracy?: number;
}

/** Thrown when the server reports that Vercel Blob storage is not configured (HTTP 503). */
export class GalleryUnavailableError extends Error {
  constructor(message = "Gallery storage is not set up yet.") {
    super(message);
    this.name = "GalleryUnavailableError";
  }
}

function extensionFor(blob: Blob): "mp4" | "webm" {
  return blob.type.startsWith("video/mp4") ? "mp4" : "webm";
}

/** Strip codec parameters so the type matches the server allow-list exactly. */
function baseType(blob: Blob): string {
  return extensionFor(blob) === "mp4" ? "video/mp4" : "video/webm";
}

/** Send a recorded clip for review. It joins the public gallery once it is approved. */
export async function submitRecording(
  blob: Blob,
  meta: RecordingMeta,
  onProgress?: (pct: number) => void,
): Promise<void> {
  const ext = extensionFor(blob);
  try {
    await uploadPresigned(`recordings/airtaal.${ext}`, blob, {
      access: "private",
      handleUploadUrl: "/api/upload",
      contentType: baseType(blob),
      clientPayload: JSON.stringify(meta),
      multipart: blob.size > 8 * 1024 * 1024,
      onUploadProgress: onProgress ? (e) => onProgress(Math.round(e.percentage)) : undefined,
    });
    onProgress?.(100);
  } catch (err) {
    if (await storageMissing()) throw new GalleryUnavailableError();
    throw new Error("The clip did not go through. Try again later, or download it.", { cause: err });
  }
}

async function storageMissing(): Promise<boolean> {
  try {
    const res = await fetch("/api/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    return res.status === 503;
  } catch {
    return false;
  }
}

/** Fetch the newest recordings (max 100). Throws GalleryUnavailableError when storage is not set up. */
export async function listRecordings(): Promise<RecordingEntry[]> {
  const res = await fetch("/api/recordings", { headers: { Accept: "application/json" } });
  if (res.status === 503) throw new GalleryUnavailableError();
  if (!res.ok) throw new Error(`Could not load recordings (HTTP ${res.status}).`);
  const data = (await res.json()) as { recordings?: RecordingEntry[] };
  return Array.isArray(data.recordings) ? data.recordings : [];
}
