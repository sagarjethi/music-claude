import { APP_NAME } from "../brand";
import type { SessionFailure, StartStep } from "../session";
import type { Template } from "../templates";
import { fromMarkup, part, standBack } from "./dom";
import { createModePicker, createTemplatePicker } from "./picker";

/** `audio` and `appLoad` fail before there is a session. */
export type StartFailure = SessionFailure | "audio" | "appLoad";

const FAILURES: Record<StartFailure, [title: string, help: string]> = {
  denied: ["The camera is blocked", "AirTaal needs to see your hands. Allow the camera for this site in your browser's settings, then press Retry."],
  notFound: ["No camera found", "Connect a camera, then press Retry."],
  busy: ["The camera is in use", "Close the other app or tab that is using it, then press Retry."],
  camera: ["The camera did not start", "Check that the camera is connected and works in other apps, then press Retry."],
  webgl: ["This browser cannot draw the stage", "It needs WebGL 2. Turn on hardware acceleration in the browser's settings, or use a current Chrome, Edge or Safari."],
  stageLoad: ["The stage did not load", "Check your connection, then press Retry."],
  trackingLoad: ["Hand tracking did not load", "Check your connection, then press Retry."],
  trackingLost: ["Hand tracking stopped", "Press Retry to start it again."],
  cameraLost: ["The camera stopped", "Check that it is still connected and allowed, then press Retry."],
  pictureLost: ["The picture stopped", "The browser took back the graphics memory. Close other heavy tabs, then press Retry."],
  audio: ["The sound did not start", "Check that this device has a working sound output, then press Retry."],
  appLoad: ["The app did not finish loading", "Check your connection. Retry loads the page again."],
};

/** In the order they are reported while several are still open. */
const STEPS: [StartStep, string][] = [
  ["camera", "Allow the camera when your browser asks"],
  ["tracking", "Loading hand tracking"],
  ["stage", "Painting the stage"],
];

export interface StartScreen {
  el: HTMLElement;
  show(): void;
  hide(): void;
  showLoading(): void;
  stepDone(step: StartStep): void;
  showError(kind: StartFailure): void;
}

export function createStartScreen(opts: {
  templates: readonly Template[];
  selected: Template;
  /** Start or Retry was pressed. Called inside the tap, so audio may be unlocked in it. */
  onStart: (template: Template) => void;
}): StartScreen {
  const el = fromMarkup(`
    <main class="at-start" data-state="ready">
      <header class="at-start__title">
        <h1>${APP_NAME}</h1>
        <p lang="hi">हवा में ताल बजाओ</p>
      </header>
      <div class="at-start__art" aria-hidden="true">
        <div class="at-start__ring"><span class="at-start__bol">धा</span></div>
        <img class="at-start__tabla" src="/stage-art/tabla-pair.svg" alt="" draggable="false">
      </div>
      <div class="at-start__panel">
        <div class="at-start__ready">
          <p class="at-start__how">Stand back. Raise your hands. Play.</p>
          <button type="button" class="at-primary at-start__go">Start playing</button>
          <p class="at-start__privacy">Your camera stays on your device. Nothing is uploaded unless you choose to submit a reel.</p>
        </div>
        <div class="at-start__loading">
          <p class="at-start__how" role="status"></p>
          <progress max="${STEPS.length}" value="0" aria-label="Getting ready"></progress>
          <p class="at-start__privacy"></p>
        </div>
        <div class="at-start__error">
          <div role="alert"><h2></h2><p></p></div>
          <button type="button" class="at-primary">Retry</button>
        </div>
      </div>
    </main>`);
  const ready = part(el, ".at-start__ready");
  const loading = part(el, ".at-start__loading");
  const error = part(el, ".at-start__error");
  const status = part(loading, "[role=status]");
  const bar = part<HTMLProgressElement>(loading, "progress");
  const go = part<HTMLButtonElement>(ready, "button");
  const retry = part<HTMLButtonElement>(error, "button");
  part(loading, ".at-start__privacy").textContent = `${standBack()}.`;

  const templates = createTemplatePicker(opts.templates, opts.selected);
  ready.append(createModePicker(), templates.el);
  go.onclick = retry.onclick = () => opts.onStart(templates.value());

  const open = new Set<StartStep>();
  const setState = (state: "ready" | "loading" | "error") => {
    el.dataset.state = state;
    el.hidden = false;
    ready.hidden = state !== "ready";
    loading.hidden = state !== "loading";
    error.hidden = state !== "error";
  };
  const report = () => {
    status.textContent = STEPS.find(([step]) => open.has(step))?.[1] ?? "Ready";
    bar.value = STEPS.length - open.size;
  };
  setState("ready");
  void drawRing(part(el, ".at-start__ring"));

  return {
    el,
    show: () => setState("ready"),
    hide: () => void (el.hidden = true),
    showLoading() {
      for (const [step] of STEPS) open.add(step);
      report();
      setState("loading");
    },
    stepDone(step) {
      open.delete(step);
      report();
    },
    showError(kind) {
      const [title, help] = FAILURES[kind];
      part(error, "h2").textContent = title;
      part(error, "p").textContent = help;
      setState("error");
      retry.focus();
    },
  };
}

/** The tala ring, inline so its playhead can turn. Only an ornament: without it the screen still works. */
async function drawRing(host: HTMLElement): Promise<void> {
  try {
    const res = await fetch("/stage-art/tala-ring-teentaal.svg");
    if (!res.ok) return;
    const svg = new DOMParser().parseFromString(await res.text(), "image/svg+xml").documentElement;
    if (svg.localName === "svg") host.prepend(document.importNode(svg, true));
  } catch {
    // Offline. Start reports that when it matters.
  }
}
