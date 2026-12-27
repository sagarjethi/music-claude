import "./gallery.css";
import { card, el } from "./card";
import { GalleryUnavailableError, listRecordings } from "./client";

const grid = document.getElementById("grid") as HTMLElement;
const status = document.getElementById("status") as HTMLElement;

function setStatus(heading: string, body: string, link?: { href: string; label: string }): void {
  status.replaceChildren(el("strong", undefined, heading), document.createTextNode(body));
  if (link) {
    const a = el("a", undefined, link.label);
    a.href = link.href;
    status.append(" ", a);
  }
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
