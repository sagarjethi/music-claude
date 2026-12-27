import { clipsOn, json, notReady } from "./_gallery.js";

/** The public gallery: approved clips only. */
export async function GET(): Promise<Response> {
  const closed = notReady();
  if (closed) return closed;
  try {
    return json({ recordings: await clipsOn("approved", 100) }, 200, "public, s-maxage=30, stale-while-revalidate=60");
  } catch (err) {
    console.error("list failed", err);
    return json({ error: "list_failed", message: "Could not list recordings." }, 500);
  }
}
