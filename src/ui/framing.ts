import { MIN_SHOULDERS, type Fit } from "../layout/stageLayout";
import { fromMarkup, part, standBack } from "./dom";

/**
 * A player inside the range where strikes register, in stage pixels, drawn as thick strokes: shoulders 540 apart, as
 * at 1.6 m from a laptop or 1 m from a phone, with the hands over the drums. The legs run out of the picture.
 */
const FIGURE = `
  <ellipse cx="540" cy="455" rx="62" ry="85" stroke-width="130"/>
  <path stroke-width="100" d="M540 580V700"/>
  <path stroke-width="150" d="M455 1420L440 1960M625 1420L640 1960"/>
  <path stroke-width="92" d="M285 760L150 1010L262 1235M795 760L930 1010L818 1235"/>
  <path stroke-width="100" fill="#fff" d="M290 755H790L690 1120L680 1400H400L390 1120Z"/>`;
const FIGURE_TOP = 305;
/** The inner edge of the painted border. */
const FIGURE_BOTTOM = 1886;
/** A player who has not been in the right place for this long gets the guide back. */
const LOST_MS = 1000;
/** New advice replaces the old only after this long, so two that are equally true do not alternate. */
const SETTLE_MS = 500;
/** Too far turns to near enough this much past MIN_SHOULDERS, in stage pixels. */
const FAR_MARGIN = 15;

type Advice = "middle" | "back" | "closer";
const LINES: Record<Advice, () => string> = {
  middle: () => "Move to the middle",
  back: standBack,
  closer: () => "Come a little closer",
};

/**
 * Shows where to stand until the player is in the right place: an outline that fills with gold from the feet up as
 * head, shoulders, drums and distance come right, and a line that says which way to move. Then it says what to do, until
 * the first strike sounds. It is only advice: whatever it says, strikes that register play. `t` is in ms.
 */
export function createFraming(): { el: HTMLElement; see(t: number, fit: Fit): void; played(): void } {
  const el = fromMarkup(`
    <div class="at-framing" data-state="stand">
      <svg viewBox="0 0 1080 1920" aria-hidden="true">
        <clipPath id="at-framing-inside"><rect width="1080" height="${FIGURE_BOTTOM}"/></clipPath>
        <clipPath id="at-framing-fill"><rect width="1080"/></clipPath>
        <filter id="at-framing-edge" filterUnits="userSpaceOnUse" x="0" y="0" width="1080" height="1920">
          <feMorphology in="SourceAlpha" operator="dilate" radius="5" result="wide"/>
          <feFlood class="at-figure-gold"/>
          <feComposite in2="wide" operator="in"/>
          <feComposite in2="SourceAlpha" operator="out"/>
        </filter>
        <g clip-path="url(#at-framing-fill)"><g class="at-figure at-figure--fill">${FIGURE}</g></g>
        <g clip-path="url(#at-framing-inside)"><g class="at-figure" filter="url(#at-framing-edge)">${FIGURE}</g></g>
      </svg>
      <p role="status"></p>
    </div>`);
  const line = part(el, "p");
  const fill = part<SVGRectElement>(el, "#at-framing-fill rect");
  let rightAt = -Infinity;
  let hasPlayed = false;
  let far = false;
  /** What the guide says now, and what it would say next and since when. */
  let advice: Advice | null = "back";
  let next: { advice: Advice; since: number } = { advice: "back", since: -Infinity };

  const show = (state: "stand" | "advise" | "strike" | "done", text: string) => {
    el.dataset.state = state;
    if (line.textContent !== text) line.textContent = text;
  };
  let filled = -1;
  const setFill = (share: number) => {
    // Unchanged on nearly every frame, and the browser repaints the whole figure for a change.
    if (share === filled) return;
    filled = share;
    const height = (FIGURE_BOTTOM - FIGURE_TOP) * share;
    fill.setAttribute("y", String(FIGURE_BOTTOM - height));
    fill.setAttribute("height", String(height));
  };
  setFill(0);
  show("stand", standBack());

  return {
    el,
    see(t, fit) {
      const parts = [fit.head, fit.shoulders, fit.instruments].filter(Boolean).length;
      far = fit.shoulderWidth < MIN_SHOULDERS + (far ? FAR_MARGIN : 0);
      if (parts === 3 && !far) {
        rightAt = t;
        advice = null;
      } else {
        const now = fit.offCentre ? "middle" : parts < 3 ? "back" : "closer";
        if (now !== next.advice) next = { advice: now, since: t };
        if (advice === null ? t - rightAt > LOST_MS : t - next.since >= SETTLE_MS) advice = next.advice;
      }
      if (advice) {
        setFill((parts + (far ? 0 : 1)) / 4);
        // Whoever plays from far away knows the stage by now; the outline would only be in the way.
        show(advice === "closer" && hasPlayed ? "advise" : "stand", LINES[advice]());
      } else if (hasPlayed) show("done", "");
      else show("strike", "Strike the drums with your hands");
    },
    played() {
      hasPlayed = true;
    },
  };
}
