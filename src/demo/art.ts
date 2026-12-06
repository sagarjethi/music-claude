/** Loads an instrument SVG as a drawable image plus its hit zones (paths with ids `zone-*`) in SVG coordinates. */

export interface ArtZone {
  id: string;
  path: Path2D;
  rule: CanvasFillRule;
}

export interface Art {
  img: HTMLImageElement;
  w: number;
  h: number;
  zones: ArtZone[];
}

const probe = new OffscreenCanvas(1, 1).getContext("2d")!;

/** Sum of the `translate(x y)` transforms on the element and its ancestors. */
function translateOf(el: Element): { x: number; y: number } {
  let x = 0, y = 0;
  for (let n: Element | null = el; n; n = n.parentElement) {
    const m = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\s*\)/.exec(n.getAttribute("transform") ?? "");
    if (m) { x += Number(m[1]); y += Number(m[2]); }
  }
  return { x, y };
}

export async function loadArt(url: string): Promise<Art> {
  const text = await (await fetch(url)).text();
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const svg = doc.documentElement;
  const [, , w = 0, h = 0] = (svg.getAttribute("viewBox") ?? "").split(/[ ,]+/).map(Number);
  const zones: ArtZone[] = [];
  doc.querySelectorAll("path[id^='zone-']").forEach((el) => {
    const t = translateOf(el);
    const path = new Path2D();
    path.addPath(new Path2D(el.getAttribute("d") ?? ""), new DOMMatrix().translate(t.x, t.y));
    zones.push({ id: el.id, path, rule: el.getAttribute("fill-rule") === "evenodd" ? "evenodd" : "nonzero" });
  });
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
  await img.decode();
  return { img, w, h, zones };
}

/** The zone under an SVG-space point, innermost first (zones later in the file are drawn on top). */
export function zoneAt(art: Art, x: number, y: number): ArtZone | null {
  for (let i = art.zones.length - 1; i >= 0; i--) {
    const z = art.zones[i]!;
    if (probe.isPointInPath(z.path, x, y, z.rule)) return z;
  }
  return null;
}
