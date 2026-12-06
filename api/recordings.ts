/// <reference types="node" />
import { list, type ListBlobResultBlob } from "@vercel/blob";
import { RECORDINGS_PREFIX, parseEntry, type RecordingEntry } from "./_meta.js";

const MAX_ENTRIES = 100;
const MAX_PAGES = 20;

function json(body: unknown, status: number, cacheControl: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": cacheControl },
  });
}

async function readSidecar(blob: ListBlobResultBlob): Promise<RecordingEntry | null> {
  try {
    const res = await fetch(blob.url, { cache: "no-store" });
    if (!res.ok) return null;
    return parseEntry(await res.json());
  } catch {
    return null;
  }
}

export async function GET(): Promise<Response> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return json({ error: "storage_not_configured", message: "Gallery storage is not set up yet." }, 503, "no-store");
  }

  try {
    const sidecars: ListBlobResultBlob[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await list({ prefix: RECORDINGS_PREFIX, cursor, limit: 1000 });
      for (const b of res.blobs) if (b.pathname.endsWith(".json")) sidecars.push(b);
      if (!res.hasMore || !res.cursor) break;
      cursor = res.cursor;
    }

    sidecars.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
    const entries = (await Promise.all(sidecars.slice(0, MAX_ENTRIES).map(readSidecar)))
      .filter((e): e is RecordingEntry => e !== null)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    return json({ recordings: entries }, 200, "public, s-maxage=30, stale-while-revalidate=60");
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not list recordings.";
    return json({ error: "list_failed", message }, 500, "no-store");
  }
}
