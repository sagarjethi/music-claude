/**
 * AirTaal play UI: the start screen, the control dock and the toasts. Plain DOM, no framework.
 *
 * The module owns no app state. Every control calls a handler and shows what the handler returns, so the
 * stage (demo.ts) stays the single source of truth:
 *
 *   const ui = createUi(root, handlers);
 *   ui.mountDock();     // appended to root, below the stage canvas
 *   ui.showStart();     // Start buttons call handlers.start(mode); the screen closes itself when it resolves
 *
 * Control names, used by setPressed, setLabel and setEnabled:
 *   "tabla" | "dhol" | "tanpura" | "theka" | "melody" | "accompany" | "playalong" | "loop" | "follow" | "reel" | "record"
 *
 * Keyboard: T tabla, D dhol, 1 tanpura, 2 theka, 3 melody, 4 accompany, 5 play-along, 6 loop, 7 follow, V view, Space record.
 * Shortcuts are ignored while typing in a field, while the start screen is open and while any other
 * dialog (the record sheet) is open.
 */
import { REPO_URL } from "../brand";
import "./ui.css";

export type StartMode = "camera" | "touch";
export type Instrument = "tabla" | "dhol";
export type ToggleName = "tanpura" | "theka" | "accompany" | "playalong" | "loop" | "follow" | "reel";
export type ControlName = Instrument | ToggleName | "melody" | "record";

export interface UiHandlers {
  /** Unlock audio, open the camera for "camera", load everything. Reject to show an error on the start screen. */
  start(mode: StartMode): Promise<void>;
  setInstrument(i: Instrument): void;
  /** Flip a toggle and return its new state. For "loop" the state is "the looper is doing something"; set its label with ui.setLabel. */
  toggle(name: ToggleName): boolean;
  /** Step to the next melody instrument and return its name, or "Off". */
  cycleMelody(): string;
  /** Start recording, or stop if already recording. Report the state back with ui.setRecording. */
  record(): void;
}

export interface Ui {
  /** Start screen: what to do in three steps, why the camera is needed, the touch fallback, the privacy line and site links. */
  showStart(): void;
  hideStart(): void;
  /** Show a problem on the start screen and re-enable its buttons. */
  showError(msg: string): void;
  /** Build the control dock and append it to `host` (default: the root passed to createUi). */
  mountDock(host?: HTMLElement): void;
  /** Pressed state of any control. Setting "tabla" or "dhol" on clears the other. */
  setPressed(name: ControlName, on: boolean): void;
  /** Replace a control's visible label, for example setLabel("melody", "Sitar"). */
  setLabel(name: ControlName, text: string): void;
  /** Disable a control, with the reason shown in its tooltip. */
  setEnabled(name: ControlName, on: boolean, reason?: string): void;
  /** A short message above the dock. ms = 0 keeps it until the next toast; an empty text clears it. */
  toast(text: string, ms?: number): void;
  /** Recording state: the lamp becomes a stop square, the ring fills and the timer reads "0:12 / 0:30". */
  setRecording(on: boolean, seconds?: number): void;
  dispose(): void;
}

export interface UiOptions {
  /** Length of a reel, for the timer and the ring. Default 30. */
  maxRecordSeconds?: number;
}

const svg = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS: Record<Exclude<ControlName, "record">, string> = {
  tabla: svg(`<ellipse cx="7.6" cy="8.6" rx="5.1" ry="2.5"/><path d="M2.5 8.6l.9 6.9c.5 2.6 7.9 2.6 8.4 0l.9-6.9"/><ellipse cx="7.6" cy="8.6" rx="1.7" ry=".8" fill="currentColor" stroke="none"/><ellipse cx="17.6" cy="9.4" rx="3.9" ry="1.9"/><path d="M13.7 9.4l.7 7.2c.4 1.9 6 1.9 6.4 0l.7-7.2"/><ellipse cx="17.6" cy="9.4" rx="1.3" ry=".6" fill="currentColor" stroke="none"/>`),
  dhol: svg(`<ellipse cx="5.2" cy="12" rx="2.4" ry="5.6"/><path d="M5.2 6.4h13.6M5.2 17.6h13.6"/><path d="M18.8 6.4c1.3 0 2.4 2.5 2.4 5.6s-1.1 5.6-2.4 5.6"/><path d="M7.6 7l2.8 10 2.8-10 2.8 10 2.6-9.4"/>`),
  tanpura: svg(`<circle cx="8.4" cy="16" r="5"/><path d="M11.9 12.4L19.6 3"/><path d="M17 4.4l2.2 1.8M15.3 6.5l2.2 1.8"/><path d="M6.4 16.2h4"/>`),
  theka: svg(`<circle cx="12" cy="3.6" r="2" fill="currentColor" stroke="none"/><circle cx="17.9" cy="6.1" r="1.1" fill="currentColor" stroke="none"/><circle cx="20.4" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="17.9" cy="17.9" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="20.4" r="1.5"/><circle cx="6.1" cy="17.9" r="1.1" fill="currentColor" stroke="none"/><circle cx="3.6" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="6.1" cy="6.1" r="1.1" fill="currentColor" stroke="none"/>`),
  melody: svg(`<path d="M3.6 5.2l10.6 8.6"/><path d="M12.4 15.9l3.4-4.3 5 6.6c-2.9 1.9-6.6 1-8.4-2.3z"/><circle cx="6.9" cy="7.9" r=".7" fill="currentColor" stroke="none"/><circle cx="9.6" cy="10.1" r=".7" fill="currentColor" stroke="none"/>`),
  playalong: svg(`<circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="9.6" stroke-dasharray="2.4 3.2"/>`),
  loop: svg(`<path d="M16.5 2.8l3.2 3.2-3.2 3.2"/><path d="M19.7 6H8.4A4.4 4.4 0 004 10.4v1.2"/><path d="M7.5 21.2L4.3 18l3.2-3.2"/><path d="M4.3 18h11.3a4.4 4.4 0 004.4-4.4v-1.2"/>`),
  accompany: svg(`<ellipse cx="7.4" cy="15.6" rx="4.9" ry="4.3"/><ellipse cx="7.4" cy="15.6" rx="1.5" ry="1.3" fill="currentColor" stroke="none"/><ellipse cx="16.6" cy="15.6" rx="4.9" ry="4.3"/><ellipse cx="16.6" cy="15.6" rx="1.5" ry="1.3" fill="currentColor" stroke="none"/><path d="M7.4 11.3C8 5.6 16 5.6 16.6 11.3"/>`),
  reel: svg(`<rect x="7.6" y="2.8" width="8.8" height="18.4" rx="2"/><path d="M4.4 7.4v9.2M19.6 7.4v9.2" opacity=".6"/><path d="M11 9.6l3 2.4-3 2.4z" fill="currentColor"/>`),
  follow: svg(`<path d="M9.9 3h4.2l3.1 18H6.8z"/><path d="M11.4 15.4L18 5.6"/><circle cx="18.3" cy="5.2" r="1.5" fill="currentColor" stroke="none"/><path d="M7.6 16.6h8.8"/>`),
};

interface ControlDef { name: Exclude<ControlName, "record">; label: string; tip: string; key: string; /** Shorter label for phones. */ short?: string; /** What it does, in a word or two, shown under the label where there is room. */ hint: string }
const INSTRUMENTS: ControlDef[] = [
  { name: "tabla", label: "Tabla", tip: "Tabla pair", key: "T", hint: "pair" },
  { name: "dhol", label: "Dhol", tip: "Dhol", key: "D", hint: "barrel" },
];
const BACKING: ControlDef[] = [
  { name: "tanpura", label: "Tanpura", tip: "Tanpura drone under your playing", key: "1", hint: "drone" },
  { name: "theka", label: "Theka", tip: "Theka: the teentaal groove plays with you", key: "2", hint: "drum groove" },
  { name: "melody", label: "Melody", tip: "Melody on Sam: shehnai, sitar or piano", key: "3", hint: "tune" },
  { name: "accompany", label: "Accompany", tip: "Accompany: manjira, melody and tihai answer your playing", key: "4", short: "Answer", hint: "band answers" },
];
const MODES: ControlDef[] = [
  { name: "playalong", label: "Play-along", tip: "Play-along: hit each ring as it closes", key: "5", hint: "guided" },
  { name: "loop", label: "Loop", tip: "Loop: record one cycle from Sam, then play over it. Press again to clear", key: "6", hint: "layer up" },
  { name: "follow", label: "Follow", tip: "Follow: the tempo follows your hands", key: "7", hint: "your tempo" },
];
const VIEW: ControlDef = { name: "reel", label: "Reel view", tip: "Reel view: play and record in a tall 9:16 frame", key: "V", short: "Reel", hint: "9:16 clip" };
const KEYS: Record<string, ControlName> = { t: "tabla", d: "dhol", "1": "tanpura", "2": "theka", "3": "melody", "4": "accompany", "5": "playalong", "6": "loop", "7": "follow", v: "reel", " ": "record" };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const STEP_ART = {
  // A player framed head to waist, with marks showing the step back.
  stand: `<svg viewBox="0 0 68 60" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 56V25a17 17 0 0134 0v31" opacity=".55"/><circle cx="34" cy="24" r="5.2"/><path d="M24 54v-9c0-6 4.4-10.4 10-10.4S44 39 44 45v9"/><path d="M24.6 42l-7.4-6.4M43.4 42l7.4-6.4"/><path d="M5 30l-3 3 3 3M63 30l3 3-3 3" opacity=".8"/></svg>`,
  // A fingertip flicking down onto a drum skin.
  flick: `<svg viewBox="0 0 68 60" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="34" cy="47" rx="24" ry="8"/><ellipse cx="34" cy="47" rx="8" ry="2.6" fill="currentColor" stroke="none" opacity=".85"/><ellipse class="atui-flick-ring" cx="34" cy="47" rx="15" ry="5" stroke="#FF8C2A"/><g class="atui-flick-hand"><path d="M30.5 36V16.5a3.5 3.5 0 017 0V30"/><path d="M37.5 27.5c4.2-.6 8 1.5 8 5.2v2.8M30.5 27c-3.6 1-6 3.6-6 7.3"/><path d="M22 9v6M34 4v5M46 9v6" opacity=".6"/></g></svg>`,
  // A 9:16 reel with the record lamp.
  record: `<svg viewBox="0 0 68 60" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="20" y="4" width="28" height="52" rx="6"/><circle cx="34" cy="44" r="5.4" fill="#D62839" stroke="none"/><circle cx="34" cy="44" r="8.2" opacity=".7"/><path d="M26 28a8 8 0 0116 0v6H26z" opacity=".55"/><circle cx="34" cy="17" r="3.4" opacity=".55"/></svg>`,
};

export function createUi(root: HTMLElement, handlers: UiHandlers, opts: UiOptions = {}): Ui {
  const maxSeconds = opts.maxRecordSeconds ?? 30;
  let startEl: HTMLElement | null = null;
  let dockEl: HTMLElement | null = null;
  let toastEl: HTMLElement | null = null;
  let toastTimer = 0;
  let recording = false;
  /** Puts the start buttons back to their idle labels. Set when the start screen is built. */
  let resetStart: () => void = () => {};
  const buttons = new Map<ControlName, HTMLButtonElement>();
  /** State set before the dock exists (for example record disabled on an unsupported browser) is applied on mount. */
  const pending: (() => void)[] = [];
  const whenMounted = (fn: () => void) => { if (dockEl) fn(); else pending.push(fn); };

  // -- Start screen -------------------------------------------------------------------------------
  const buildStart = (): HTMLElement => {
    const el = document.createElement("section");
    el.className = "atui atui-start";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-labelledby", "atui-start-title");
    el.dataset.state = "closed";
    el.innerHTML = `
      <div class="atui-start__panel">
        <header class="atui-start__head">
          <p class="atui-start__deva" lang="hi">हवा में ताल बजाओ</p>
          <h1 class="atui-start__title" id="atui-start-title">AirTaal</h1>
          <p class="atui-start__lede">Play Indian drums in the air. Your webcam follows your hands, and every hit makes a real tabla or dhol sound.</p>
        </header>
        <ol class="atui-steps">
          <li class="atui-step">${STEP_ART.stand}<span class="atui-step__title">Stand back</span><span class="atui-step__text">Fit your head, hands and waist in view.</span></li>
          <li class="atui-step">${STEP_ART.flick}<span class="atui-step__title">Flick down</span><span class="atui-step__text">Flick a fingertip onto a drum.</span></li>
          <li class="atui-step">${STEP_ART.record}<span class="atui-step__title">Record</span><span class="atui-step__text">Save a clip of up to 30 seconds.</span></li>
        </ol>
        <div class="atui-start__actions">
          <button type="button" class="atui-cta" data-start="camera">Start with camera</button>
          <button type="button" class="atui-link-btn" data-start="touch">No camera? Play with touch or mouse</button>
          <p class="atui-start__error" role="alert" hidden></p>
          <p class="atui-start__privacy">Your browser will ask for the camera. The picture stays on your device: nothing is uploaded unless you choose to submit a clip.</p>
        </div>
        <nav class="atui-start__nav" aria-label="AirTaal"><a href="/">Home</a><a href="/gallery">Gallery</a><a href="/credits.html">Sound credits</a><a href="${REPO_URL}" target="_blank" rel="noopener">GitHub</a></nav>
      </div>`;
    const btns = [...el.querySelectorAll<HTMLButtonElement>("[data-start]")];
    const idle = new Map(btns.map((b) => [b, b.textContent ?? ""]));
    const setBusy = (active: HTMLButtonElement | null) => {
      for (const b of btns) {
        b.disabled = active !== null;
        b.textContent = b === active ? (b.dataset.start === "camera" ? "Opening the camera..." : "Loading the instruments...") : idle.get(b)!;
      }
    };
    resetStart = () => setBusy(null);
    for (const b of btns) {
      b.addEventListener("click", () => {
        const mode = b.dataset.start as StartMode;
        setBusy(b);
        el.querySelector<HTMLElement>(".atui-start__error")!.hidden = true;
        handlers.start(mode).then(
          () => { setBusy(null); api.hideStart(); },
          (err: unknown) => api.showError(describeStartError(err, mode)),
        );
      });
    }
    return el;
  };

  // -- Dock ---------------------------------------------------------------------------------------
  const button = (def: ControlDef, role: "toggle" | "radio"): string => `
    <button type="button" class="atui-btn" data-name="${def.name}" ${role === "radio" ? `role="radio" aria-checked="false"` : `aria-pressed="false"`} aria-keyshortcuts="${def.key}" aria-label="${esc(def.tip)}">
      ${ICONS[def.name]}<span class="atui-btn__label">${def.short ? `<span class="atui-wide">${def.label}</span><span class="atui-narrow">${def.short}</span>` : def.label}</span><span class="atui-hint" aria-hidden="true">${def.hint}</span>
      <span class="atui-tip" aria-hidden="true"><span data-tip>${esc(def.tip)}</span><kbd>${def.key}</kbd></span>
    </button>`;

  const press = (name: ControlName) => {
    const b = buttons.get(name);
    if (!b || b.disabled) return;
    if (name === "tabla" || name === "dhol") { handlers.setInstrument(name); api.setPressed(name, true); }
    else if (name === "melody") {
      const value = handlers.cycleMelody().replace(/^melody:\s*/i, "");
      const off = /^off$/i.test(value) || value === "";
      api.setLabel("melody", off ? "Melody" : value);
      api.setPressed("melody", !off);
    } else if (name === "record") handlers.record();
    else api.setPressed(name, handlers.toggle(name));
  };

  const onKey = (e: KeyboardEvent) => {
    if (!dockEl || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    const name = KEYS[e.key.toLowerCase()];
    if (!name) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']")) return;
    if (startEl?.dataset.state === "open") return;
    if ([...document.querySelectorAll<HTMLElement>("[role='dialog']")].some((d) => d !== startEl && d.isConnected)) return;
    // A keyboard user who has tabbed to a button expects Space to press that button.
    if (e.key === " " && target?.matches("button:focus-visible, a:focus-visible")) return;
    e.preventDefault();
    press(name);
  };

  const api: Ui = {
    showStart() {
      if (!startEl) { startEl = buildStart(); root.appendChild(startEl); void startEl.offsetWidth; }
      startEl.dataset.state = "open";
      startEl.querySelector<HTMLButtonElement>("[data-start='camera']")?.focus({ preventScroll: true });
    },
    hideStart() {
      if (startEl) startEl.dataset.state = "closed";
    },
    showError(msg) {
      if (!startEl) api.showStart();
      const el = startEl!.querySelector<HTMLElement>(".atui-start__error")!;
      el.textContent = msg;
      el.hidden = false;
      resetStart();
    },

    mountDock(host = root) {
      if (dockEl) return;
      const el = document.createElement("div");
      el.className = "atui atui-dock";
      el.setAttribute("role", "toolbar");
      el.setAttribute("aria-label", "Instruments and modes");
      el.innerHTML = `
        <div class="atui-toasts"><div class="atui-toast" role="status" aria-live="polite"></div></div>
        <div class="atui-group atui-group--instrument" role="radiogroup" aria-label="Instrument">${INSTRUMENTS.map((d) => button(d, "radio")).join("")}</div>
        <div class="atui-toggles">
          <div class="atui-group" role="group" aria-label="Backing">${BACKING.map((d) => button(d, "toggle")).join("")}</div>
          <div class="atui-group" role="group" aria-label="Modes">${MODES.map((d) => button(d, "toggle")).join("")}</div>
        </div>
        <div class="atui-group atui-group--rec" role="group" aria-label="Record">
          <span class="atui-timer" hidden></span>
          ${button(VIEW, "toggle")}
          <button type="button" class="atui-btn atui-rec" data-name="record" aria-pressed="false" aria-keyshortcuts="Space" aria-label="Record a reel">
            <span class="atui-rec__lamp"><svg viewBox="0 0 36 36" aria-hidden="true"><circle class="atui-rec__track" cx="18" cy="18" r="15.9"/><circle class="atui-rec__arc" cx="18" cy="18" r="15.9" pathLength="100"/></svg><span class="atui-rec__core"></span></span>
            <span class="atui-btn__label">Record</span><span class="atui-hint" aria-hidden="true">up to ${maxSeconds}s</span>
            <span class="atui-tip" aria-hidden="true"><span data-tip>Record a ${maxSeconds} second reel</span><kbd>Space</kbd></span>
          </button>
        </div>`;
      for (const b of el.querySelectorAll<HTMLButtonElement>("button[data-name]")) {
        const name = b.dataset.name as ControlName;
        buttons.set(name, b);
        b.addEventListener("click", () => press(name));
      }
      toastEl = el.querySelector<HTMLElement>(".atui-toast");
      host.appendChild(el);
      dockEl = el;
      document.addEventListener("keydown", onKey);
      api.setPressed("tabla", true);
      for (const fn of pending.splice(0)) fn();
    },

    setPressed(name, on) {
      whenMounted(() => {
        if (name === "tabla" || name === "dhol") {
          const chosen: Instrument = on ? name : name === "tabla" ? "dhol" : "tabla";
          for (const i of ["tabla", "dhol"] as const) buttons.get(i)?.setAttribute("aria-checked", String(i === chosen));
        } else if (name === "record") api.setRecording(on);
        else buttons.get(name)?.setAttribute("aria-pressed", String(on));
      });
    },
    setLabel(name, text) {
      whenMounted(() => {
        const label = buttons.get(name)?.querySelector(".atui-btn__label");
        if (label) label.textContent = text;
      });
    },
    setEnabled(name, on, reason) {
      whenMounted(() => {
        const b = buttons.get(name);
        if (!b) return;
        b.disabled = !on;
        const tip = b.querySelector<HTMLElement>("[data-tip]");
        if (tip) {
          tip.dataset.base ??= tip.textContent ?? "";
          tip.textContent = !on && reason ? reason : tip.dataset.base;
        }
        if (!on && reason) b.title = reason; else b.removeAttribute("title");
      });
    },

    toast(text, ms = 2600) {
      whenMounted(() => {
        if (!toastEl) return;
        clearTimeout(toastTimer);
        if (!text) { toastEl.dataset.show = "false"; return; }
        toastEl.textContent = text;
        toastEl.dataset.show = "true";
        if (ms > 0) toastTimer = window.setTimeout(() => { if (toastEl) toastEl.dataset.show = "false"; }, ms);
      });
    },

    setRecording(on, seconds = 0) {
      whenMounted(() => {
        const b = buttons.get("record"), timer = dockEl?.querySelector<HTMLElement>(".atui-timer");
        if (!b || !timer) return;
        if (on !== recording) {
          recording = on;
          b.setAttribute("aria-pressed", String(on));
          b.setAttribute("aria-label", on ? "Stop recording" : "Record a reel");
          b.querySelector(".atui-btn__label")!.textContent = on ? "Stop" : "Record";
          timer.hidden = !on;
        }
        const s = Math.min(maxSeconds, Math.max(0, seconds));
        b.querySelector<SVGCircleElement>(".atui-rec__arc")!.style.strokeDashoffset = String(on ? 100 - (s / maxSeconds) * 100 : 100);
        if (on) timer.textContent = `${clock(s)} / ${clock(maxSeconds)}`;
      });
    },

    dispose() {
      document.removeEventListener("keydown", onKey);
      clearTimeout(toastTimer);
      startEl?.remove(); dockEl?.remove();
      startEl = dockEl = toastEl = null;
      buttons.clear();
    },
  };
  return api;
}

/** Errors in the interface's voice: what happened and what to do next. */
function describeStartError(err: unknown, mode: StartMode): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "The camera is blocked for this site. Allow it from the address bar and press Start with camera again, or play with touch.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found on this device. Plug one in and try again, or play with touch.";
  if (name === "NotReadableError") return "Another app is using the camera. Close it and try again, or play with touch.";
  const detail = err instanceof Error && err.message ? err.message.replace(/\.$/, "") : "something went wrong";
  if (/touch/i.test(detail)) return `Could not start: ${detail}.`;
  return mode === "camera" ? `Could not start: ${detail}. Try again, or play with touch.` : `Could not start: ${detail}. Reload the page and try again.`;
}
