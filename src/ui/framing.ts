import type { Fit } from "../layout/stageLayout";
import { fromMarkup, part, standBack } from "./dom";

/** The player of the visual spec, in stage pixels, drawn as thick strokes. */
const FIGURE = `
  <circle cx="540" cy="655" r="32" stroke-width="64"/>
  <path stroke-width="40" d="M540 700V760"/>
  <path stroke-width="66" d="M500 1090L488 1300L480 1530M580 1090L592 1300L600 1530"/>
  <path stroke-width="50" d="M446 800L385 950L370 1100M634 800L695 950L710 1100"/>
  <path stroke-width="44" fill="var(--figure)" d="M446 800H634L598 1090H482Z"/>`;
const FIGURE_TOP = 580;
const FIGURE_BOTTOM = 1570;
/** A player who has not fitted for this long gets the outline back. */
const LOST_MS = 1000;

/**
 * Shows where to stand until the player fits the stage: an outline that fills with gold from the feet up as head,
 * shoulders and drums find their place. Then it says what to do, until the first strike sounds. `t` is in ms.
 */
export function createFraming(): { el: HTMLElement; see(t: number, fit: Fit): void; played(): void } {
  const el = fromMarkup(`
    <div class="at-framing" data-state="stand">
      <svg viewBox="0 0 1080 1920" aria-hidden="true">
        <clipPath id="at-framing-clip"><rect width="1080"/></clipPath>
        <g class="at-figure at-figure--empty">${FIGURE}</g>
        <g clip-path="url(#at-framing-clip)"><g class="at-figure at-figure--full">${FIGURE}</g></g>
      </svg>
      <p role="status"></p>
    </div>`);
  const line = part(el, "p");
  const fill = part<SVGRectElement>(el, "clipPath rect");
  let fittedAt = -Infinity;
  let hasPlayed = false;
  let shown = "";

  const show = (state: "stand" | "strike" | "done", text: string) => {
    if (state === shown) return;
    shown = state;
    el.dataset.state = state;
    line.textContent = text;
  };
  const setFill = (share: number) => {
    const height = (FIGURE_BOTTOM - FIGURE_TOP) * share;
    fill.setAttribute("y", String(FIGURE_BOTTOM - height));
    fill.setAttribute("height", String(height));
  };
  setFill(0);
  show("stand", standBack());

  return {
    el,
    see(t, fit) {
      const right = [fit.head, fit.shoulders, fit.instruments].filter(Boolean).length;
      if (right === 3) fittedAt = t;
      if (t - fittedAt > LOST_MS) {
        setFill(right / 3);
        show("stand", standBack());
      } else if (hasPlayed) show("done", "");
      else show("strike", "Strike the drums with your hands");
    },
    played() {
      hasPlayed = true;
    },
  };
}
