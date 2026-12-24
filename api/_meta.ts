// Shared, dependency-free metadata rules for the recordings gallery.
// Files starting with "_" in api/ are not deployed as routes.

export const TITLE_MAX = 60;
export const TEMPLATE_MAX = 40;
export const GRADE_MAX = 4;
export const MAX_UPLOAD_BYTES = 60 * 1024 * 1024;
export const ALLOWED_CONTENT_TYPES = ["video/mp4", "video/webm"];
export const RECORDINGS_PREFIX = "recordings/";

/** Video pathnames a client may request: recordings/<safe-name>.<mp4|webm>. */
export const VIDEO_PATHNAME = /^recordings\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,80}\.(mp4|webm)$/;

export type RecordingMode = "jam" | "playalong";

export interface CleanMeta {
  title: string;
  mode: RecordingMode;
  template: string;
  grade?: string;
  accuracy?: number;
}

export interface RecordingEntry extends CleanMeta {
  id: string;
  videoUrl: string;
  createdAt: string;
}

/** Remove HTML tags, angle brackets, control characters; collapse whitespace; clamp length. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const stripped = value
    .replace(/<[^>]*>?/g, " ")
    .replace(/[<>]/g, "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(stripped).slice(0, max).join("").trim();
}

/** Turn untrusted client metadata (object or JSON string) into safe gallery metadata. */
export function sanitizeMeta(raw: unknown): CleanMeta {
  let input: unknown = raw;
  if (typeof raw === "string") {
    try {
      input = JSON.parse(raw);
    } catch {
      input = {};
    }
  }
  const obj = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;

  const mode: RecordingMode = obj.mode === "playalong" ? "playalong" : "jam";
  const meta: CleanMeta = {
    title: cleanText(obj.title, TITLE_MAX) || "Untitled jam",
    mode,
    template: cleanText(obj.template, TEMPLATE_MAX) || "freestyle",
  };

  const grade = cleanText(obj.grade, GRADE_MAX).replace(/[^A-Za-z0-9+-]/g, "");
  if (grade) meta.grade = grade;

  const acc = typeof obj.accuracy === "string" ? Number(obj.accuracy) : obj.accuracy;
  if (typeof acc === "number" && Number.isFinite(acc)) {
    meta.accuracy = Math.round(Math.min(100, Math.max(0, acc)));
  }
  return meta;
}

/** Id of a recording from its video pathname, e.g. "recordings/airtaal-Ab12.mp4" -> "airtaal-Ab12". */
export function idFromPathname(pathname: string): string {
  const base = pathname.slice(pathname.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return (dot > 0 ? base.slice(0, dot) : base).replace(/[^A-Za-z0-9_-]/g, "");
}

/** Validate a sidecar JSON read back from storage; returns null if it is not trustworthy. */
export function parseEntry(raw: unknown): RecordingEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id.replace(/[^A-Za-z0-9_-]/g, "") : "";
  const videoUrl = typeof obj.videoUrl === "string" ? obj.videoUrl : "";
  if (!id || !isBlobUrl(videoUrl)) return null;
  const created = typeof obj.createdAt === "string" ? Date.parse(obj.createdAt) : NaN;
  if (!Number.isFinite(created)) return null;
  return { id, videoUrl, createdAt: new Date(created).toISOString(), ...sanitizeMeta(obj) };
}

/** True when a browser sent the request from a page on this same site. */
export function isSameOrigin(headers: Headers): boolean {
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  const origin = headers.get("origin");
  if (!host || !origin) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Only https URLs served by Vercel Blob are accepted as video sources. */
export function isBlobUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}
