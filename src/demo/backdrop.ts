/**
 * Paints the Baithak backdrop for any stage shape.
 *
 * The artwork is a 1080x1920 panel. Stretching it would distort the lotuses and cropping it would cut the
 * border, so its layers are laid out again: the pond, trees and stars repeat sideways (every other tile is
 * mirrored, so the seams match), the lotuses nearest the viewer keep to the bottom edge, the garland is
 * centred along the top, and the woven border is redrawn around the new shape.
 */
import type { StageSpec } from "./stageSpec";

const ART_W = 1080, ART_H = 1920;
/** Height of the tree line in the artwork. */
const HORIZON = 500;
/** The garland's four swags span x 30 to 1050. */
const SWAG_X = 30, SWAG_W = 1020;
const BORDER = 34;

let source: Promise<string> | null = null;

export async function paintBackdrop(url: string, spec: StageSpec): Promise<HTMLCanvasElement> {
  source ??= fetch(url).then((r) => r.text());
  const { w, h, pxW, pxH, wide } = spec;
  const doc = new DOMParser().parseFromString(await source, "image/svg+xml");
  const svg = doc.documentElement;
  const isReel = w === ART_W && h === ART_H;
  if (!isReel) {
    const defs = svg.querySelector("defs")!;
    const scene = svg.querySelector("#backdrop-baithak")!;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    for (const id of ["bk-stars", "bk-trees", "bk-layer-far", "bk-layer-mid", "bk-layer-near", "bk-frieze"]) {
      const layer = svg.querySelector(`#${id}`);
      if (layer) defs.append(layer);
    }
    // The moon glow follows the tala ring, which hangs where the moon would be.
    const glow = svg.querySelector("#bk-moonglow");
    glow?.setAttribute("cx", String(spec.ring.x));
    glow?.setAttribute("cy", String(spec.ring.y));
    const horizon = wide ? Math.round(h * 0.33) : HORIZON;
    const tiles = (id: string, dy: number, period = ART_W, from = 0) => {
      const n = Math.ceil((w / period - 1) / 2);
      let out = "";
      for (let i = -Math.max(0, n); i <= Math.max(0, n); i++) {
        const x = (w - period) / 2 + i * period - from;
        const flip = Math.abs(i) % 2 === 1;
        out += `<use href="#${id}" transform="translate(${flip ? x + period + 2 * from : x} ${dy})${flip ? " scale(-1 1)" : ""}"/>`;
      }
      return out;
    };
    scene.innerHTML = `
      <rect width="${w}" height="${h}" fill="url(#bk-sky)"/>
      <rect y="${horizon + 90}" width="${w}" height="${h - horizon - 90}" fill="url(#bk-ripples)"/>
      <rect width="${w}" height="${h}" fill="url(#bk-moonglow)"/>
      ${tiles("bk-stars", horizon - HORIZON)}
      ${tiles("bk-trees", horizon - HORIZON)}
      ${tiles("bk-layer-far", horizon - HORIZON)}
      ${tiles("bk-layer-mid", wide ? horizon - HORIZON - 120 : 0)}
      ${tiles("bk-layer-near", h - ART_H)}
      ${tiles("bk-frieze", 0, SWAG_W, SWAG_X)}
      <path fill-rule="evenodd" d="M0,0H${w}V${h}H0ZM${BORDER},${BORDER}V${h - BORDER}H${w - BORDER}V${BORDER}Z" fill="url(#bk-border)"/>
      <rect x="${BORDER}" y="${BORDER}" width="${w - 2 * BORDER}" height="${h - 2 * BORDER}" fill="none" stroke="#F2B544" stroke-width="3"/>
      <rect x="1.5" y="1.5" width="${w - 3}" height="${h - 3}" fill="none" stroke="#F2B544" stroke-width="3"/>`;
  }
  svg.setAttribute("width", String(pxW));
  svg.setAttribute("height", String(pxH));
  const blobUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = blobUrl;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = pxW; canvas.height = pxH;
    canvas.getContext("2d")!.drawImage(img, 0, 0, pxW, pxH);
    return canvas;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
