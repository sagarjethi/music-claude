/** The first match inside `root`, which the caller's own markup guarantees. */
export function part<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing ${selector}`);
  return el;
}

/** An element from static markup. Never pass text that comes from outside the code. */
export function fromMarkup(markup: string): HTMLElement {
  const t = document.createElement("template");
  t.innerHTML = markup.trim();
  return t.content.firstElementChild as HTMLElement;
}

/** The line that tells people where to stand, for the device they hold or sit at. */
export const standBack = (): string =>
  matchMedia("(pointer: coarse)").matches ? "Prop your phone up and step back" : "Step back until you fit";
