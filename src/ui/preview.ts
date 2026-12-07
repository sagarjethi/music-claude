import { APP_URL } from "../brand";
import { canShareClip, downloadClip, shareOrDownload } from "../record/share";
import { fromMarkup, part } from "./dom";

export const SUGGESTED_TEXT = `I just played tabla in the air \u{1F941} #AirTaal ${APP_URL}`;
/** How long a clip may take to show its first frame before it counts as broken. */
const PLAYABLE_TIMEOUT_MS = 5000;

/**
 * The sheet with the finished clip. Retake, or Escape, closes it and calls `onRetake`; `close` only takes it away.
 * Either way the clip's object URL is revoked.
 */
export function openPreview(host: HTMLElement, opts: { clip: Blob; note?: string; onRetake: () => void }): { close(): void } {
  const { clip } = opts;
  const name = `airtaal-jam-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}`;
  const dialog = fromMarkup(`
    <dialog class="at-preview" aria-labelledby="at-preview-title">
      <div class="at-preview__sheet">
        <video controls loop playsinline></video>
        <div class="at-preview__side">
          <h2 id="at-preview-title">Your clip</h2>
          <p class="at-preview__note"></p>
          <label for="at-caption">Caption</label>
          <textarea id="at-caption" rows="2"></textarea>
          <button type="button" class="at-quiet" data-do="copy">Copy caption</button>
          <div class="at-preview__actions">
            <button type="button" class="at-primary" data-do="share">Share</button>
            <button type="button" class="at-secondary" data-do="download">Download</button>
          </div>
          <button type="button" class="at-quiet" data-do="retake">Retake</button>
          <p class="at-preview__status" role="status"></p>
        </div>
      </div>
    </dialog>`) as HTMLDialogElement;
  const video = part<HTMLVideoElement>(dialog, "video");
  const caption = part<HTMLTextAreaElement>(dialog, "textarea");
  const status = part(dialog, "[role=status]");
  const note = part(dialog, ".at-preview__note");
  const action = (what: string) => part<HTMLButtonElement>(dialog, `[data-do=${what}]`);
  const share = action("share");
  const download = action("download");
  const url = URL.createObjectURL(clip);
  caption.value = SUGGESTED_TEXT;
  note.textContent = opts.note ?? "";
  note.hidden = !opts.note;
  // Without a share sheet, Share would only download too, so Download takes its place as the main button.
  if (!canShareClip(clip)) {
    share.hidden = true;
    download.className = "at-primary";
  }

  share.onclick = async () => {
    share.disabled = true;
    status.textContent = "";
    const result = await shareOrDownload(clip, name, caption.value);
    share.disabled = false;
    if (result !== "cancelled") status.textContent = result === "shared" ? "Shared" : "Sharing did not work, so the clip was downloaded.";
  };
  download.onclick = () => {
    downloadClip(clip, name);
    status.textContent = "Downloaded";
  };
  action("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(caption.value);
      status.textContent = "Caption copied";
    } catch {
      caption.select();
      status.textContent = "Copying is blocked here. The caption is selected, so you can copy it yourself.";
    }
  };
  action("retake").onclick = () => dialog.close();

  const closed = new AbortController();
  const release = () => {
    closed.abort();
    dialog.removeEventListener("close", retake);
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
    dialog.remove();
  };
  const retake = () => {
    release();
    opts.onRetake();
  };
  dialog.addEventListener("close", retake);
  host.append(dialog);
  dialog.showModal();
  (share.hidden ? download : share).focus();
  play(video, url, closed.signal);
  return { close: release };
}

/**
 * Plays the clip from the start, but never in a hidden page: it waits for the page to be seen, pauses when it is left
 * and goes on when it is back. Where the browser wants a tap first, the video's own controls are there for it.
 */
function play(video: HTMLVideoElement, url: string, signal: AbortSignal): void {
  let wanted = false;
  let started = false;
  const go = () => {
    wanted = true;
    if (!document.hidden && !signal.aborted) video.play().catch(() => undefined);
  };
  document.addEventListener(
    "visibilitychange",
    () => {
      if (!document.hidden) {
        if (wanted) go();
        return;
      }
      // A clip the player paused stays paused when they are back, one they played goes on.
      if (started) wanted = !video.paused;
      video.pause();
    },
    { signal },
  );
  video.addEventListener("playing", () => (started = true), { signal });
  video.addEventListener(
    "loadedmetadata",
    () => {
      if (video.duration !== Infinity) return go();
      // A recorded WebM does not know its length. Seeking past the end makes the browser find it.
      const known = () => {
        if (!Number.isFinite(video.duration)) return;
        video.removeEventListener("durationchange", known);
        video.currentTime = 0;
        go();
      };
      video.addEventListener("durationchange", known);
      video.currentTime = Number.MAX_SAFE_INTEGER;
    },
    { once: true },
  );
  video.src = url;
}

/** Whether the browser can show at least the first frame of `clip`. */
export async function isPlayable(clip: Blob): Promise<boolean> {
  const url = URL.createObjectURL(clip);
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  let timer = 0;
  try {
    return await new Promise<boolean>((done) => {
      video.onloadeddata = () => done(video.videoWidth > 0);
      video.onerror = () => done(false);
      timer = window.setTimeout(() => done(false), PLAYABLE_TIMEOUT_MS);
      video.src = url;
    });
  } finally {
    clearTimeout(timer);
    video.onerror = null;
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}
