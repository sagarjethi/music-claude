import "./gallery.css";
import { GalleryUnavailableError, listRecordings, type RecordingEntry } from "./client";

const grid = document.getElementById("grid") as HTMLElement;
const status = document.getElementById("status") as HTMLElement;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setStatus(heading: string, body: string, link?: { href: string; label: string }): void {
  status.replaceChildren(el("strong", undefined, heading), document.createTextNode(body));
  if (link) {
    const a = el("a", undefined, link.label);
    a.href = link.href;
    status.append(" ", a);
  }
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

function card(entry: RecordingEntry): HTMLElement {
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

function showSkeletons(count: number): void {
  const items: HTMLElement[] = [];
  for (let i = 0; i < count; i++) {
    const article = el("article", "card");
    article.setAttribute("aria-hidden", "true");
    const meta = el("div", "meta");
    meta.append(el("div", "title", "\u00a0"));
    article.append(el("div", "skeleton"), meta);
    items.push(article);
  }
  grid.replaceChildren(...items);
}

// Only one video plays at a time.
grid.addEventListener(
  "play",
  (e) => {
    for (const v of grid.querySelectorAll("video")) if (v !== e.target) v.pause();
  },
  true,
);

async function load(): Promise<void> {
  status.replaceChildren();
  grid.setAttribute("aria-busy", "true");
  showSkeletons(8);
  try {
    const recordings = await listRecordings();
    grid.replaceChildren(...recordings.map(card));
    if (recordings.length === 0) {
      setStatus("No reels yet", "Be the first: play a groove in the air and share your recording.", { href: "/play", label: "Start playing" });
    }
  } catch (err) {
    grid.replaceChildren();
    if (err instanceof GalleryUnavailableError) {
      setStatus("Gallery storage is not set up yet", "Recordings will appear here once the gallery storage is connected.");
    } else {
      setStatus("Could not load the gallery", "Check your connection and refresh the page.");
    }
  } finally {
    grid.removeAttribute("aria-busy");
  }
}

void load();
