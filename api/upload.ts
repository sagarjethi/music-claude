/// <reference types="node" />
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { put } from "@vercel/blob";
import {
  ALLOWED_CONTENT_TYPES,
  MAX_UPLOAD_BYTES,
  RECORDINGS_PREFIX,
  VIDEO_PATHNAME,
  idFromPathname,
  isSameOrigin,
  sanitizeMeta,
  type RecordingEntry,
} from "./_meta.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return json({ error: "storage_not_configured", message: "Gallery storage is not set up yet." }, 503);
  }

  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return json({ error: "bad_request", message: "Invalid JSON body." }, 400);
  }

  // Only our own pages may ask for an upload token. The storage callback has no Origin; its signature is checked instead.
  if (body?.type === "blob.generate-client-token" && !isSameOrigin(request.headers)) {
    return json({ error: "forbidden", message: "Uploads are only accepted from this site." }, 403);
  }

  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        if (!VIDEO_PATHNAME.test(pathname)) {
          throw new Error("Pathname must look like recordings/<name>.mp4 or .webm");
        }
        const meta = sanitizeMeta(clientPayload);
        return {
          allowedContentTypes: ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          addRandomSuffix: true,
          allowOverwrite: false,
          tokenPayload: JSON.stringify({ ...meta, createdAt: new Date().toISOString() }),
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        if (!VIDEO_PATHNAME.test(blob.pathname)) return;
        const id = idFromPathname(blob.pathname);
        if (!id) return;
        let createdAt = new Date().toISOString();
        try {
          const parsed = JSON.parse(tokenPayload ?? "{}") as { createdAt?: unknown };
          if (typeof parsed.createdAt === "string" && Number.isFinite(Date.parse(parsed.createdAt))) {
            createdAt = parsed.createdAt;
          }
        } catch {
          // fall back to now
        }
        const entry: RecordingEntry = { id, videoUrl: blob.url, createdAt, ...sanitizeMeta(tokenPayload) };
        await put(`${RECORDINGS_PREFIX}${id}.json`, JSON.stringify(entry), {
          access: "public",
          contentType: "application/json",
          addRandomSuffix: false,
          allowOverwrite: true,
        });
      },
    });
    return json(result);
  } catch (err) {
    console.error("upload rejected", err);
    return json({ error: "upload_rejected", message: "The upload was rejected." }, 400);
  }
}
