import "./gallery.css";
import { card, el } from "./card";
import type { RecordingEntry } from "./client";

interface Clips { pending: RecordingEntry[]; approved: RecordingEntry[] }

const main = document.getElementById("review") as HTMLElement;
/** Kept in memory only, so closing or reloading the page signs out. */
let password = "";

async function call<T>(body?: object): Promise<T> {
  const bytes = new TextEncoder().encode(password);
  const res = await fetch("/api/review", {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${btoa(String.fromCharCode(...bytes))}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!res.ok || !data) throw new Error(data?.message ?? "Could not reach the server. Try again.");
  return data;
}

function signIn(): void {
  const form = el("form", "signin");
  const label = el("label", undefined, "Password");
  label.htmlFor = "password";
  const input = el("input");
  Object.assign(input, { id: "password", type: "password", autocomplete: "current-password", required: true });
  const button = el("button", "act act-main", "Sign in");
  const error = el("p", "error");
  error.setAttribute("role", "alert");
  form.append(label, input, button, error);
  form.onsubmit = async (e) => {
    e.preventDefault();
    password = input.value;
    button.disabled = true;
    error.textContent = "";
    try {
      show(await call<Clips>());
    } catch (err) {
      error.textContent = (err as Error).message;
      button.disabled = false;
      input.select();
    }
  };
  main.replaceChildren(form);
  input.focus();
}

function show({ pending, approved }: Clips): void {
  const shelf = (title: string, empty: string, clips: RecordingEntry[], waiting: boolean) => {
    const section = el("section", "shelf");
    const heading = el("h2", undefined, `${title} (${clips.length})`);
    const grid = el("div", "grid grid-review");
    grid.append(...clips.map((c) => reviewCard(c, waiting)));
    section.append(heading, clips.length ? grid : el("p", "empty", empty));
    return section;
  };
  main.replaceChildren(
    shelf("Waiting for review", "Nothing is waiting.", pending, true),
    shelf("In the gallery", "No clips are public yet.", approved, false),
  );
}

function reviewCard(clip: RecordingEntry, waiting: boolean): HTMLElement {
  const node = card(clip);
  const row = el("div", "actions");
  const error = el("p", "error");
  error.setAttribute("role", "alert");
  const buttons: HTMLButtonElement[] = [];
  const add = (text: string, className: string, action: "approve" | "delete") => {
    const b = el("button", className, text);
    b.setAttribute("aria-label", `${text}: ${clip.title}`);
    b.onclick = async () => {
      if (action === "delete" && !confirm(`Delete "${clip.title}" for good? This cannot be undone.`)) return;
      for (const x of buttons) x.disabled = true;
      error.textContent = "";
      try {
        await call({ id: clip.id, action });
        show(await call<Clips>());
      } catch (err) {
        error.textContent = (err as Error).message;
        for (const x of buttons) x.disabled = false;
      }
    };
    buttons.push(b);
    row.append(b);
  };
  if (waiting) add("Approve", "act act-main", "approve");
  add("Delete", "act", "delete");
  node.append(row, error);
  return node;
}

// Only one video plays at a time.
main.addEventListener("play", (e) => {
  for (const v of main.querySelectorAll("video")) if (v !== e.target) v.pause();
}, true);

signIn();
