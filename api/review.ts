import { approve, clipsOn, isReviewer, json, notReady, remove } from "./_gallery.js";
import { CLIP_ID } from "./_meta.js";

const denied = () => json({ error: "unauthorized", message: "Wrong password." }, 401);

/** Clips waiting for review, and the ones already in the gallery. */
export async function GET(request: Request): Promise<Response> {
  const closed = notReady();
  if (closed) return closed;
  if (!isReviewer(request.headers)) return denied();
  try {
    const [pending, approved] = await Promise.all([clipsOn("pending", 100), clipsOn("approved", 100)]);
    const shown = new Set(approved.map((c) => c.id));
    return json({ pending: pending.filter((c) => !shown.has(c.id)), approved });
  } catch (err) {
    console.error("review list failed", err);
    return json({ error: "list_failed", message: "Could not list the clips." }, 500);
  }
}

/** { id, action: "approve" | "delete" } */
export async function POST(request: Request): Promise<Response> {
  const closed = notReady();
  if (closed) return closed;
  if (!isReviewer(request.headers)) return denied();
  const body = (await request.json().catch(() => null)) as { id?: unknown; action?: unknown } | null;
  const id = typeof body?.id === "string" && CLIP_ID.test(body.id) ? body.id : null;
  if (!id || (body?.action !== "approve" && body?.action !== "delete")) {
    return json({ error: "bad_request", message: "Send an id, and approve or delete." }, 400);
  }
  try {
    const found = await (body.action === "approve" ? approve(id) : remove(id));
    return found ? json({ ok: true }) : json({ error: "not_found", message: "That clip is gone." }, 404);
  } catch (err) {
    console.error("review failed", err);
    return json({ error: "review_failed", message: "That did not work. Try again." }, 500);
  }
}
