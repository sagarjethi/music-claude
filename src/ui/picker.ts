import type { Template } from "../templates";
import { fromMarkup, part } from "./dom";

/** What the start screen adds to a template: its name in Devanagari and its tradition's motif, as a CSS background. */
const CARDS: Record<string, { devanagari: string; motif: string }> = {
  // The open lotus, cut out of the sheet that holds all its stages.
  baithak: { devanagari: "बैठक", motif: "url(/stage-art/lotus.svg) 80.3% 70.1% / 436.9% auto no-repeat" },
};

/** Jam is the only mode so far. Play-along keeps its place from the design and says it is not there yet. */
export function createModePicker(): HTMLElement {
  return fromMarkup(`
    <fieldset class="at-modes">
      <legend class="at-sr">Mode</legend>
      <label class="at-mode"><input type="radio" name="at-mode" value="jam" checked><span>Jam</span></label>
      <label class="at-mode"><input type="radio" name="at-mode" value="playalong" disabled><span>Play-along <small>Coming soon</small></span></label>
    </fieldset>`);
}

/** One card per template that exists. */
export function createTemplatePicker(templates: readonly Template[], selected: Template): { el: HTMLElement; value: () => Template } {
  const el = fromMarkup(`<fieldset class="at-templates"><legend class="at-sr">Scene</legend></fieldset>`);
  for (const t of templates) {
    const card = fromMarkup(`
      <label class="at-template">
        <input type="radio" name="at-template">
        <span class="at-template__arch"><i></i></span>
        <span class="at-template__name"><span lang="hi"></span><span></span></span>
      </label>`);
    const input = part<HTMLInputElement>(card, "input");
    input.value = t.id;
    input.checked = t === selected;
    const look = CARDS[t.id];
    if (look) part(card, "i").style.background = look.motif;
    part(card, "[lang]").textContent = look?.devanagari ?? "";
    part(card, "[lang] + span").textContent = t.name;
    el.append(card);
  }
  return {
    el,
    value: () => templates.find((t) => t.id === el.querySelector<HTMLInputElement>("input:checked")?.value) ?? selected,
  };
}
