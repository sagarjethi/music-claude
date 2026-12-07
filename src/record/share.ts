/**
 * Opens the share sheet with the clip, or downloads it when the browser cannot share files or refuses to.
 * "cancelled" means the user closed the share sheet, or one was already open, so nothing was saved.
 * Call it directly from a click: sharing needs the user gesture. The file extension follows the clip's type.
 */
export async function shareOrDownload(
  blob: Blob,
  name: string,
  text: string,
): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = clipFile(blob, name);
  if (canShare(file)) {
    try {
      await navigator.share({ files: [file], text });
      return "shared";
    } catch (error) {
      // InvalidStateError: a share is already open, and that one still has the clip.
      const reason = error instanceof DOMException ? error.name : "";
      if (reason === "AbortError" || reason === "InvalidStateError") return "cancelled";
      // Any other failure, such as NotAllowedError, must not cost the user the clip.
    }
  }
  download(file);
  return "downloaded";
}

/** Whether this browser has a share sheet that takes the clip as a file. */
export const canShareClip = (blob: Blob): boolean => canShare(clipFile(blob, "clip"));

/** Saves the clip as a file. The extension follows the clip's type. */
export const downloadClip = (blob: Blob, name: string): void => download(clipFile(blob, name));

function canShare(file: File): boolean {
  // Missing in some browsers, whatever the DOM types say.
  const nav: Partial<Pick<Navigator, "share" | "canShare">> = navigator;
  return !!nav.share && !!nav.canShare?.({ files: [file] });
}

function clipFile(blob: Blob, name: string): File {
  const type = blob.type.startsWith("video/mp4") ? "video/mp4" : "video/webm";
  return new File([blob], `${name.replace(/\.(mp4|webm)$/i, "")}.${type === "video/mp4" ? "mp4" : "webm"}`, { type });
}

/** Browsers read the URL after the click returns, so it stays valid for a while. */
const REVOKE_AFTER_MS = 60_000;

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}
