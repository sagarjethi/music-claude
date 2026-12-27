/// <reference types="node" />
// The gallery's storage: a private Blob store, so a clip can only be watched through a link signed here.
//
//   recordings/<name>.mp4   the uploaded videos
//   pending/<id>.json       clips waiting for review
//   approved/<id>.json      clips shown in the gallery
import { createHash, timingSafeEqual } from "node:crypto";
import { del, get, issueSignedToken, list, presignUrl, put } from "@vercel/blob";
import { parseRecord, RECORDINGS_PREFIX, type ClipRecord, type RecordingEntry } from "./_meta.js";

export type Shelf = "pending" | "approved";

/** Clips that may wait for review at once. Uploads stop there, so nobody can fill the store. */
export const MAX_UNREVIEWED = 50;
const MIN_PASSWORD = 16;
const LINK_MS = 6 * 60 * 60 * 1000;
const access = "private" as const;

export function json(body: unknown, status = 200, cacheControl = "no-store"): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": cacheControl } });
}

/** Settings still missing, by name. The gallery stays closed until review is possible. */
export function missingSettings(env: NodeJS.ProcessEnv = process.env): string[] {
  const missing: string[] = [];
  if (!env.BLOB_STORE_ID && !env.BLOB_READ_WRITE_TOKEN) missing.push("BLOB_STORE_ID");
  if (!env.BLOB_WEBHOOK_PUBLIC_KEY) missing.push("BLOB_WEBHOOK_PUBLIC_KEY");
  if ((env.GALLERY_ADMIN_PASSWORD ?? "").length < MIN_PASSWORD) missing.push(`GALLERY_ADMIN_PASSWORD (${MIN_PASSWORD} characters or more)`);
  return missing;
}

/** The answer for a gallery that is not set up, or null when it is. The names go to the server log only. */
export function notReady(): Response | null {
  const missing = missingSettings();
  if (missing.length === 0) return null;
  console.warn("gallery closed, missing settings:", missing.join(", "));
  return json({ error: "storage_not_configured", message: "Gallery storage is not set up yet." }, 503);
}

const digest = (s: string) => createHash("sha256").update(s).digest();

export function isReviewer(headers: Headers): boolean {
  const password = process.env.GALLERY_ADMIN_PASSWORD ?? "";
  const given = /^Bearer (.+)$/.exec(headers.get("authorization") ?? "")?.[1];
  if (password.length < MIN_PASSWORD || !given) return false;
  // The header carries the password as base64 UTF-8, because headers cannot hold every character.
  return timingSafeEqual(digest(Buffer.from(given, "base64").toString("utf8")), digest(password));
}

async function pathnames(prefix: string): Promise<string[]> {
  const found: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    found.push(...page.blobs.sort((a, b) => +new Date(b.uploadedAt) - +new Date(a.uploadedAt)).map((b) => b.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return found;
}

const recordPath = (shelf: Shelf, id: string) => `${shelf}/${id}.json`;

export async function readRecord(shelf: Shelf, id: string): Promise<ClipRecord | null> {
  const found = await get(recordPath(shelf, id), { access, useCache: false });
  if (found?.statusCode !== 200) return null;
  try {
    return parseRecord(await new Response(found.stream).json());
  } catch {
    return null;
  }
}

async function writeRecord(shelf: Shelf, record: ClipRecord): Promise<void> {
  await put(recordPath(shelf, record.id), JSON.stringify(record), { access, contentType: "application/json", addRandomSuffix: false, allowOverwrite: true });
}

export const addPending = (record: ClipRecord) => writeRecord("pending", record);

/** The newest clips on a shelf, each with a link that works for a few hours. */
export async function clipsOn(shelf: Shelf, max: number): Promise<RecordingEntry[]> {
  const ids = (await pathnames(`${shelf}/`)).slice(0, max).map((p) => p.slice(shelf.length + 1, -".json".length));
  const records = (await Promise.all(ids.map((id) => readRecord(shelf, id)))).filter((r) => r !== null);
  if (records.length === 0) return [];
  const validUntil = Date.now() + LINK_MS;
  const token = await issueSignedToken({ operations: ["get"], validUntil });
  const entries = await Promise.all(records.map(async ({ pathname, ...rest }) => {
    const { presignedUrl } = await presignUrl(token, { operation: "get", pathname, access, validUntil });
    return { ...rest, videoUrl: presignedUrl };
  }));
  return entries.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/** Counts videos, not records, so an upload that never reports back still uses up a place. */
export async function reviewQueueFull(): Promise<boolean> {
  const [videos, approved] = await Promise.all([pathnames(RECORDINGS_PREFIX), pathnames("approved/")]);
  return videos.length - approved.length >= MAX_UNREVIEWED;
}

/** Shows a waiting clip in the gallery. False when there is no such clip. */
export async function approve(id: string): Promise<boolean> {
  const record = await readRecord("pending", id);
  if (!record) return (await readRecord("approved", id)) !== null;
  await writeRecord("approved", record);
  await del(recordPath("pending", id));
  return true;
}

/** Deletes a clip for good: the video first, so a failure halfway leaves a record to try again with. */
export async function remove(id: string): Promise<boolean> {
  const record = (await readRecord("pending", id)) ?? (await readRecord("approved", id));
  if (!record) return false;
  await del(record.pathname);
  await del([recordPath("pending", id), recordPath("approved", id)]);
  return true;
}
