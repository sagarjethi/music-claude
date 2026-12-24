/**
 * Where everything stands on the /play stage, for any screen shape.
 *
 * The stage takes the shape of the space it is given, so a laptop gets a landscape painting and a phone a
 * tall one. There are two compositions:
 *   tall (aspect below 1): ring on top, player in the middle, drums below. At 9:16 it is the reel, 1080x1920.
 *                          Wider areas keep the same heights and let the side pieces move outward.
 *   wide (aspect 1 and up): a large player in the centre with the drums in front, tanpura and shehnai on the
 *                          left, tala ring and manjira on the right. The playable pieces keep their distance
 *                          from the centre on very wide screens, so they always stay within arm's reach.
 * All numbers are stage units. pxW x pxH is the canvas size those units are drawn at.
 */
export interface Rect { x: number; y: number; w: number; h: number }
export interface Placement { x: number; y: number; s: number }

export interface StageSpec {
  w: number;
  h: number;
  /** Canvas pixels per stage unit. */
  scale: number;
  pxW: number;
  pxH: number;
  wide: boolean;
  niche: Rect;
  ring: { x: number; y: number; r: number };
  tabla: Placement;
  dhol: Placement;
  tanpura: Placement;
  shehnai: Rect;
  manjira: { x: number; y: number; r: number };
  /** Baseline of the big centred messages (count-in, Perfect/Good/Miss). */
  messageY: number;
  /** The camera picture: at least this large, centred, with its lower edge at `bottom`. */
  camera: { minW: number; minH: number; bottom: number };
  /** Diyas on open water: x, y, size. */
  diyas: readonly (readonly [number, number, number])[];
}

/** Drawing budget: a 1080x1920 frame, which the effects layer was tuned on. */
export const MAX_PIXELS = 1080 * 1920;
export const MIN_ASPECT = 9 / 16;
const MAX_ASPECT = 2.7;

const TABLA_ART = { w: 900, h: 500 }, DHOL_ART = { w: 820, h: 540 };
const SHEHNAI = { w: 290, h: 118 };
const even = (n: number) => Math.max(2, 2 * Math.floor(n / 2));

export function stageSpec(areaW: number, areaH: number): StageSpec {
  const raw = areaW > 0 && areaH > 0 ? areaW / areaH : MIN_ASPECT;
  const aspect = Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, raw));
  return aspect < 1 ? tall(aspect) : wide(aspect);
}

function sized(w: number, h: number) {
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));
  return { w, h, scale, pxW: even(w * scale), pxH: even(h * scale) };
}

function tall(aspect: number): StageSpec {
  const h = 1920, w = Math.round(h * aspect);
  const cx = w / 2;
  /** How far the side pieces may move out from their reel positions. */
  const out = Math.min(cx - 540, 200);
  return {
    ...sized(w, h), wide: false,
    niche: { x: cx - 320, y: 470, w: 640, h: 760 },
    ring: { x: cx, y: 250, r: 160 },
    tabla: { x: cx - 504, y: 1080, s: 1.12 },
    dhol: { x: cx - 492, y: 1030, s: 1.2 },
    tanpura: { x: cx - 536 - out, y: 470, s: 0.8 },
    shehnai: { x: cx + 200 + out, y: 470, ...SHEHNAI },
    manjira: { x: cx + 390 + out, y: 905, r: 120 },
    messageY: 975,
    camera: { minW: 1350, minH: 1012, bottom: 1660 },
    diyas: [[-390, 1568, 54], [394, 1530, 48], [72, 1840, 92], [-470, 1872, 84], [266, 1650, 64], [-290, 1700, 70], [464, 1770, 78]].map(([x, y, s]) => [cx + x!, y!, s!] as const),
  };
}

function wide(aspect: number): StageSpec {
  const w = Math.round(Math.max(1600, 1080 * aspect)), h = Math.round(w / aspect);
  const cx = w / 2;
  // Squarer screens have height to spare: the player and the drums grow into it.
  const grow = 1 + Math.min(0.28, ((h - 1080) / 1080) * 0.6);
  const nicheW = 680 * grow, nicheY = 96;
  const drum = (art: { w: number; h: number }, s: number): Placement => ({ x: cx - (art.w * s) / 2, y: h - art.h * s + 6, s });
  const nicheL = cx - nicheW / 2, nicheR = cx + nicheW / 2;
  const tanpuraS = 0.72 * grow;
  const ringR = 150;
  return {
    ...sized(w, h), wide: true,
    niche: { x: nicheL, y: nicheY, w: nicheW, h: h - nicheY - 260 * grow },
    ring: { x: Math.min(w - ringR - 100, nicheR + 440), y: 250, r: ringR },
    tabla: drum(TABLA_ART, 1.02 * grow),
    dhol: drum(DHOL_ART, 1.02 * grow),
    tanpura: { x: Math.max(24, nicheL - 540), y: h - 900 * tanpuraS - 40, s: tanpuraS },
    shehnai: { x: Math.max(20, nicheL - SHEHNAI.w - 34), y: 252, ...SHEHNAI },
    manjira: { x: Math.min(w - 130, nicheR + 170), y: 610 + (h - 1080) * 0.4, r: 118 },
    messageY: h * 0.5,
    camera: { minW: 0, minH: h - 50, bottom: h },
    diyas: ([[-0.43, 0.9, 74], [-0.31, 0.7, 48], [0.33, 0.93, 84], [0.44, 0.72, 52], [-0.36, 0.97, 70], [0.4, 0.84, 62], [0.29, 0.66, 44]] as const).map(([x, y, s]) => [cx + x * w, y * h, s] as const),
  };
}

/** The mirrored camera picture on the stage: large enough for both hands to reach the instruments. */
export function placeCamera(spec: StageSpec, videoW: number, videoH: number): Rect & { s: number } {
  const s = Math.max(spec.camera.minW / videoW, spec.camera.minH / videoH);
  const w = videoW * s, h = videoH * s;
  return { s, w, h, x: (spec.w - w) / 2, y: spec.camera.bottom - h };
}
