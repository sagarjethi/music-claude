import type { RecordingEntry } from "./client";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31536000],
  ["month", 2592000],
  ["week", 604800],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

function relativeDate(iso: string, now = Date.now()): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

/** One clip: the video, its title and how it was played. */
export function card(entry: RecordingEntry): HTMLElement {
  const article = el("article", "card");

  const video = el("video");
  // The #t fragment makes browsers paint the first frame as a preview, since cards have no poster.
  video.src = `${entry.videoUrl}#t=0.1`;
  video.controls = true;
  video.playsInline = true;
  video.preload = "metadata";
  video.setAttribute("aria-label", entry.title);

  const meta = el("div", "meta");
  meta.append(el("h2", "title", entry.title));

  const row = el("div", "row");
  let badgeText = "Jam";
  if (entry.mode === "playalong") {
    badgeText = "Play-along";
    if (entry.grade) badgeText += ` ${entry.grade}`;
    if (typeof entry.accuracy === "number") badgeText += ` - ${entry.accuracy}%`;
  }
  row.append(el("span", `badge ${entry.mode}`, badgeText));

  const sub = el("div", "sub");
  const time = el("time", "dot", relativeDate(entry.createdAt));
  time.dateTime = entry.createdAt;
  time.title = new Date(entry.createdAt).toLocaleString();
  sub.append(el("span", "template", entry.template), time);
  meta.append(row, sub);

  article.append(video, meta);
  return article;
}
