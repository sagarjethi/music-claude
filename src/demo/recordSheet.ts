/** The sheet shown after a recording: preview, download, share, and an opt-in submit to the public gallery. */

export interface ClipMeta {
  mode: "jam" | "playalong";
  template: string;
  grade?: string;
  accuracy?: number;
}

export type Submit = (blob: Blob, meta: ClipMeta & { title: string }, onProgress: (pct: number) => void) => Promise<{ url: string }>;

/** On a wide screen the clip sits beside its actions, and a landscape clip gets the room it needs. */
const SHEET_CSS = `
  .at-sheet{box-sizing:border-box;width:min(440px,100%);margin:auto;background:#140B2E;border:1.5px solid #F2B544;border-radius:24px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.6)}
  .at-sheet button:disabled{opacity:.45;cursor:not-allowed}
  .at-sheet video{width:100%;max-height:52vh;border-radius:14px;background:#000;display:block}
  @media (min-width:900px){
    .at-sheet{width:fit-content;max-width:min(1160px,100%);padding:28px}
    .at-sheet__body{display:grid;grid-template-columns:auto minmax(300px,360px);gap:28px;align-items:center}
    .at-sheet video{width:auto;max-width:100%;max-height:70vh}
  }`;

const GOLD = "#F2B544", CREAM = "#FFF3D6", INK = "#140B2E";

export function showRecordSheet(blob: Blob, meta: ClipMeta, submit: Submit | null): void {
  const ext = blob.type.includes("mp4") ? "mp4" : "webm";
  const file = new File([blob], `airtaal-${Date.now()}.${ext}`, { type: blob.type });
  const url = URL.createObjectURL(blob);
  const canShare = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });

  const el = document.createElement("div");
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Your recording");
  el.style.cssText = `position:fixed;inset:0;z-index:5;display:grid;place-items:center;background:rgba(11,6,24,.86);backdrop-filter:blur(6px);font-family:system-ui;color:${CREAM};padding:16px;overflow:auto`;
  el.innerHTML = `
    <style>${SHEET_CSS}</style>
    <div class="at-sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <h2 style="margin:0;font:700 26px Georgia,serif;color:${GOLD}">Your clip</h2>
        <button data-close class="at-btn" aria-label="Close">✕</button>
      </div>
      <div class="at-sheet__body"><video src="${url}#t=0.1" controls playsinline></video><div>
      <div style="display:flex;gap:8px;margin:14px 0;flex-wrap:wrap">
        <button data-download class="at-btn">Download clip</button>
        ${canShare ? `<button data-share class="at-btn">Share</button>` : ""}
      </div>
      <form data-submit style="border-top:1px solid rgba(242,181,68,.35);padding-top:14px;display:${submit ? "block" : "none"}">
        <label for="at-clip-title" style="display:block;font-size:14px;margin-bottom:6px">Title</label>
        <input id="at-clip-title" name="title" maxlength="60" value="${meta.mode === "playalong" ? "My Play-along run" : "My AirTaal jam"}" style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:12px;border:1px solid ${GOLD};background:#0B0618;color:${CREAM};font-size:16px">
        <label style="display:flex;gap:10px;align-items:flex-start;margin:12px 0;font-size:14px;line-height:1.4">
          <input type="checkbox" name="consent" style="margin-top:3px;accent-color:${GOLD}">
          <span>I agree that this video, including my face and the audio, will be uploaded and shown publicly in the AirTaal gallery.</span>
        </label>
        <button type="submit" class="at-btn" disabled style="background:${GOLD};color:${INK}">Submit to gallery</button>
        <p data-status role="status" style="min-height:1.2em;font-size:14px;margin:10px 0 0"></p>
      </form></div></div>
    </div>`;
  document.body.append(el);

  const close = () => { URL.revokeObjectURL(url); el.remove(); };
  el.querySelector<HTMLButtonElement>("[data-close]")!.onclick = close;
  el.querySelector<HTMLButtonElement>("[data-download]")!.onclick = () => {
    const a = document.createElement("a");
    a.href = url; a.download = file.name; a.click();
  };
  el.querySelector<HTMLButtonElement>("[data-share]")?.addEventListener("click", () => {
    void navigator.share({ files: [file], title: "AirTaal", text: "I played tabla in the air #AirTaal https://music-orchestra-team.vercel.app" }).catch(() => undefined);
  });

  const form = el.querySelector<HTMLFormElement>("[data-submit]")!;
  const consent = form.querySelector<HTMLInputElement>("[name=consent]")!;
  const btn = form.querySelector<HTMLButtonElement>("[type=submit]")!;
  const status = form.querySelector<HTMLParagraphElement>("[data-status]")!;
  consent.onchange = () => { btn.disabled = !consent.checked; };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!submit || !consent.checked) return;
    btn.disabled = true;
    const title = (form.querySelector<HTMLInputElement>("[name=title]")!.value.trim() || "AirTaal reel").slice(0, 60);
    status.textContent = "Uploading...";
    try {
      await submit(blob, { ...meta, title }, (pct) => { status.textContent = `Uploading... ${Math.round(pct)}%`; });
      status.innerHTML = `Submitted. <a href="/gallery" style="color:${GOLD}">See it in the gallery</a>`;
    } catch (err) {
      btn.disabled = false;
      status.textContent = `Upload failed: ${(err as Error).message}`;
    }
  };
}
