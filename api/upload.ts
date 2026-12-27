import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { addPending, json, notReady, reviewQueueFull } from "./_gallery.js";
import { ALLOWED_CONTENT_TYPES, MAX_UPLOAD_BYTES, VIDEO_PATHNAME, idFromPathname, isSameOrigin, parseRecord, sanitizeMeta } from "./_meta.js";

const UPLOAD_MS = 30 * 60 * 1000;

/** Hands out one-off upload links, and files each finished upload for review. */
export async function POST(request: Request): Promise<Response> {
  const closed = notReady();
  if (closed) return closed;

  let body: HandleUploadPresignedBody;
  try {
    body = (await request.json()) as HandleUploadPresignedBody;
  } catch {
    return json({ error: "bad_request", message: "Invalid JSON body." }, 400);
  }

  try {
    if (body?.type === "blob.generate-presigned-url") {
      // Only our own pages may ask for an upload link. The storage callback has no Origin; its signature is checked instead.
      if (!isSameOrigin(request.headers)) return json({ error: "forbidden", message: "Uploads are only accepted from this site." }, 403);
      if (await reviewQueueFull()) return json({ error: "queue_full", message: "Too many clips are waiting for review. Try again later." }, 429);
    }
    const result = await handleUploadPresigned({
      body,
      request,
      getSignedToken: async (pathname, clientPayload) => {
        if (!VIDEO_PATHNAME.test(pathname)) throw new Error("Pathname must look like recordings/<name>.mp4 or .webm");
        const limits = { allowedContentTypes: ALLOWED_CONTENT_TYPES, maximumSizeInBytes: MAX_UPLOAD_BYTES, validUntil: Date.now() + UPLOAD_MS };
        return {
          token: await issueSignedToken({ pathname, operations: ["put"], ...limits }),
          urlOptions: {
            ...limits,
            addRandomSuffix: true,
            allowOverwrite: false,
            tokenPayload: JSON.stringify({ ...sanitizeMeta(clientPayload), createdAt: new Date().toISOString() }),
          },
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        const meta = JSON.parse(tokenPayload ?? "{}") as Record<string, unknown>;
        const record = parseRecord({ createdAt: new Date().toISOString(), ...meta, id: idFromPathname(blob.pathname), pathname: blob.pathname });
        if (record) await addPending(record);
      },
    });
    return json(result);
  } catch (err) {
    console.error("upload rejected", err);
    return json({ error: "upload_rejected", message: "The upload was rejected." }, 400);
  }
}
