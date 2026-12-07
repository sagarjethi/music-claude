import { StandingGuide, type Advice, type Standing } from "../layout/standing";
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
const LINES: Record<Advice, () => string> = {
  raise: () => (matchMedia("(pointer: coarse)").matches ? "Raise your phone" : "Raise the camera"),
  closer: () => "Come a little closer",
  middle: () => "Move to the middle",
  back: standBack,
};

/**
 * Shows where to stand until the player is in the right place: an outline that fills with gold from the feet up as
 * more comes right, and a line that says what to change. Then it says what to do, until the first strike sounds. It is
 * only advice: whatever it says, strikes that register play. `t` is in ms.
 */
export function createFraming(): { el: HTMLElement; see(t: number, standing: Standing | null): void; played(): void } {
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
  const guide = new StandingGuide();
  let hasPlayed = false;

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
    see(t, standing) {
      guide.update(t, standing);
      const { advice } = guide;
      if (advice) {
        setFill(guide.share);
        // The outline shows where to stand. It is no help with the camera, and in the way of someone who already plays.
        show(advice === "raise" || (advice === "closer" && hasPlayed) ? "advise" : "stand", LINES[advice]());
      } else if (hasPlayed) show("done", "");
      else show("strike", "Strike the drums with your hands");
    },
    played() {
      hasPlayed = true;
    },
  };
}
