import { Color, LinearSRGBColorSpace, MeshBasicMaterial, type Mesh } from "three";
import { Text, preloadFont } from "troika-three-text";
import { APP_NAME } from "../brand";
import { FLAT, assetUrl } from "./assets";
import { BOL_CHARS, TALA_CHARS, shape } from "./devanagari";

/** The part of troika's Text the stage uses; troika's own typings do not say it is a Mesh. */
export interface SdfText extends Mesh {
  text: string;
  font: string;
  fontSize: number;
  anchorX: "left" | "center" | "right";
  anchorY: "bottom-baseline" | "middle";
  color: Color;
  fillOpacity: number;
  outlineWidth: number;
  outlineColor: Color;
  outlineOpacity: number;
  sdfGlyphSize: number;
  /** Set once the current string is laid out. `visibleBounds` is the ink box: min x, min y, max x, max y. */
  textRenderInfo: { visibleBounds: [number, number, number, number] } | null;
  sync(done?: () => void): void;
  dispose(): void;
}

export type FontRole = "display" | "ui" | "uiHeavy";

const FONT_FILES: Record<FontRole, string> = {
  display: "fonts/RozhaOne-Regular.ttf",
  ui: "fonts/AnekDevanagari-Bold.ttf",
  uiHeavy: "fonts/AnekDevanagari-ExtraBold.ttf",
};
export const fontUrl = (role: FontRole): string => assetUrl(FONT_FILES[role]);

/** SDF cell size. 128 keeps 124-unit bol glyphs and their outlines crisp. */
const SDF_GLYPH_SIZE = 128;

/** A colour whose components reach the screen unchanged (the stage composites in display space). */
export const rawColor = (hex: number): Color => new Color().setHex(hex, LinearSRGBColorSpace);

export interface TextStyle {
  role: FontRole;
  size: number;
  color: number;
  align?: "left" | "center" | "right";
  /** Ink outline width in stage units. An outline is a second draw call, so leave it off where the ground is known. */
  outline?: number;
  outlineColor?: number;
  renderOrder: number;
}

/**
 * One SDF text mesh. The stage's y axis points down and troika's up, so the mesh is flipped in y; set its
 * size with `setTextScale`, never with `scale` directly.
 */
export function makeText(text: string, s: TextStyle): SdfText {
  const t = new Text() as unknown as SdfText;
  t.material = new MeshBasicMaterial({ ...FLAT });
  t.font = fontUrl(s.role);
  t.sdfGlyphSize = SDF_GLYPH_SIZE;
  t.fontSize = s.size;
  t.anchorX = s.align ?? "center";
  t.anchorY = "bottom-baseline";
  t.color = rawColor(s.color);
  t.outlineWidth = s.outline ?? 0;
  t.outlineColor = rawColor(s.outlineColor ?? 0x140b2e);
  t.renderOrder = s.renderOrder;
  t.frustumCulled = false;
  t.scale.set(1, -1, 1);
  write(t, text);
  return t;
}

export const setTextScale = (t: SdfText, k: number): void => void t.scale.set(k, -k, 1);

const dotOf = (t: SdfText): SdfText | undefined => t.userData.dot as SdfText | undefined;

export const setTextAlpha = (t: SdfText, a: number): void => {
  t.fillOpacity = a;
  t.outlineOpacity = a;
  t.visible = a > 0.003;
  const dot = dotOf(t);
  if (dot) {
    dot.fillOpacity = a;
    dot.outlineOpacity = a;
  }
};

export function disposeText(t: SdfText): void {
  const dot = dotOf(t);
  if (dot) disposeText(dot);
  t.removeFromParent();
  // troika hands back its derived materials here: one, or an outline and fill pair.
  for (const m of [t.material].flat()) m.dispose();
  t.dispose();
}

/** Where the split-off anusvara sits: its centre this far past the ink's right edge and above the baseline, in em. */
const DOT_PAST_EDGE = 0.02;
const DOT_ABOVE_BASELINE = 0.675;

/** troika only calls a sync callback for the sync that a change triggered, so each layout gets its own promise. */
const synced = (t: SdfText): Promise<void> => new Promise((done) => t.sync(done));

/**
 * Sets the string (see `shape` for what is done to Devanagari), starts laying it out, and remembers the
 * promise for anyone who asks later.
 */
function write(t: SdfText, text: string): Promise<void> {
  const { run, anusvara } = shape(text);
  t.userData.logical = text;
  t.text = run;
  let dot = dotOf(t);
  if (anusvara && !dot) {
    // The dot is its own mesh, a child of the text, so it moves, scales and fades with it.
    dot = new Text() as unknown as SdfText;
    dot.material = new MeshBasicMaterial({ ...FLAT });
    dot.font = t.font;
    dot.sdfGlyphSize = t.sdfGlyphSize;
    dot.fontSize = t.fontSize;
    dot.anchorX = "left";
    dot.anchorY = "bottom-baseline";
    dot.color = t.color;
    dot.outlineWidth = t.outlineWidth;
    dot.outlineColor = t.outlineColor;
    dot.text = ` ${"\u0902"}`;
    dot.renderOrder = t.renderOrder;
    dot.frustumCulled = false;
    t.add(dot);
    t.userData.dot = dot;
    t.userData.dotReady = synced(dot);
  }
  if (dot) dot.visible = false;
  const ready = synced(t).then(async () => {
    if (!dot || !anusvara) return;
    await (t.userData.dotReady as Promise<void>);
    const ink = t.textRenderInfo?.visibleBounds;
    const own = dot.textRenderInfo?.visibleBounds;
    // A later write may have replaced this one while it was being laid out.
    if (!ink || !own || t.userData.logical !== text) return;
    const em = t.fontSize;
    dot.position.set(ink[2] + DOT_PAST_EDGE * em - (own[0] + own[2]) / 2, DOT_ABOVE_BASELINE * em - (own[1] + own[3]) / 2, 0);
    dot.visible = true;
  });
  t.userData.ready = ready;
  return ready;
}

/** Swaps the string and resolves once the new glyphs are laid out, so stale text is never shown. */
export function setText(t: SdfText, text: string): Promise<void> {
  return t.userData.logical === text ? textReady(t) : write(t, text);
}

/** The string the mesh shows, in logical (typed) order. */
export const textOf = (t: SdfText): string => t.userData.logical as string;

/** Resolves when the mesh's current string is laid out. */
export const textReady = (t: SdfText): Promise<void> => t.userData.ready as Promise<void>;

/** CSS family names under which the stage's fonts are registered for canvas text. */
export const CANVAS_FONT: Record<FontRole, string> = { display: "AirTaal Rozha One", ui: "AirTaal Anek Bold", uiHeavy: "AirTaal Anek ExtraBold" };

/** Registers the self-hosted fonts with the document, once, so canvas text is shaped by the browser with them. */
let canvasFonts: Promise<void> | undefined;
function loadCanvasFonts(): Promise<void> {
  canvasFonts ??= Promise.all(
    (Object.keys(CANVAS_FONT) as FontRole[]).map(async (role) => {
      const face = new FontFace(CANVAS_FONT[role], `url(${fontUrl(role)})`);
      document.fonts.add(await face.load());
    }),
  ).then(
    () => undefined,
    (e: unknown) => {
      // Not cached, so the next stage can try again after a network failure.
      canvasFonts = undefined;
      throw e;
    },
  );
  return canvasFonts;
}

/**
 * Builds the glyph atlases up front for everything the stage can show, so the first stroke never waits on
 * glyph generation.
 */
export function preloadFonts(): Promise<void> {
  const latin = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:%!-";
  const load = (role: FontRole, characters: string) =>
    new Promise<void>((done) => preloadFont({ font: fontUrl(role), characters, sdfGlyphSize: SDF_GLYPH_SIZE }, () => done()));
  return Promise.all([
    load("display", BOL_CHARS + TALA_CHARS + APP_NAME),
    load("ui", latin),
    load("uiHeavy", latin),
    loadCanvasFonts(),
  ]).then(() => undefined);
}
