import type { Bol } from "../instruments/bols";
import type { Template, Zone } from "./types";

// Zone geometry transcribed from docs/design/svg/tabla-pair.svg, in each drum group's local px, then divided by
// the drum's head width (its outermost zone's diameter) so the head is 1.0 wide. Origins are the groups'
// data-origin points: dayan (190, 110), baya (220, 124).
const DAYAN_W = 2 * 133;
const BAYA_W = 2 * 140;
/** Half the 12 px gold keyline, which is drawn around the garland ring (#baya-gajra, #dayan-gajra) of each head. */
const EDGE = 6;

const DAYAN_ZONES: Zone[] = [
  {
    id: "zone-dayan-rim",
    stroke: "na",
    shape: { cx: 0, cy: 0, rx: 133 / DAYAN_W, ry: 75 / DAYAN_W, hole: { rx: 98 / DAYAN_W, ry: 54 / DAYAN_W } },
  },
  {
    id: "zone-dayan-center",
    stroke: "tin",
    shape: { cx: 0, cy: 0, rx: 98 / DAYAN_W, ry: 54 / DAYAN_W, hole: { rx: 54 / DAYAN_W, ry: 30 / DAYAN_W } },
  },
  { id: "zone-dayan-syahi", stroke: "te", shape: { cx: 0, cy: 0, rx: 54 / DAYAN_W, ry: 30 / DAYAN_W } },
];

// The baya's syahi is off-centre (248, 112), so zone-baya-open has no concentric hole; hit testing checks the
// syahi first, which has the same effect as the SVG's even-odd cut-out.
const BAYA_ZONES: Zone[] = [
  { id: "zone-baya-open", stroke: "ge", shape: { cx: 0, cy: 0, rx: 140 / BAYA_W, ry: 77 / BAYA_W } },
  {
    id: "zone-baya-syahi",
    stroke: "ke",
    shape: { cx: (248 - 220) / BAYA_W, cy: (112 - 124) / BAYA_W, rx: 64 / BAYA_W, ry: 35 / BAYA_W },
  },
];

// Placement derived from docs/design/visual-design.md (section 5, Placement) and its mockup, for the reference
// player in stage pixels: shoulders (446, 800)-(634, 800), so a shoulder width of 188; hips (482, 1090) and
// (598, 1090). The mockup draws the tabla pair art at translate(117 1000) scale(0.92), which puts the heads at
// (341, 1151) and (767, 1153) as the Placement table says. Offsets are head centre minus hip, and scales are the
// head width in pixels, both in shoulder widths.
const REF_SHOULDER_W = 634 - 446;
const REF_HIP_Y = 1090;
const REF_HIP_L_X = 482;
const REF_HIP_R_X = 598;
const ART_X = 117;
const ART_Y = 1000;
const ART_SCALE = 0.92;
/** Head centre of a drum in reference stage pixels, from its group translate plus data-origin. */
const refHead = (tx: number, ty: number, ox: number, oy: number) => ({
  x: ART_X + ART_SCALE * (tx + ox),
  y: ART_Y + ART_SCALE * (ty + oy),
});
const BAYA_HEAD = refHead(24, 40, 220, 124);
const DAYAN_HEAD = refHead(516, 56, 190, 110);

const THEKA: Bol[][] = [
  ["Dha", "Dhin", "Dhin", "Dha"],
  ["Dha", "Dhin", "Dhin", "Dha"],
  ["Dha", "Tin", "Tin", "Ta"],
  ["Ta", "Dhin", "Dhin", "Dha"],
];

/** Only the first beat of each vibhag (beats 1, 5, 9, 13). */
const SPARSE: Bol[][] = THEKA.map((v) => v.map((bol, i) => (i === 0 ? bol : "-")));

/** Theka with a Tirakita fill leading back to Sam on the last vibhag. */
const LEVEL2: Bol[][] = [...THEKA.slice(0, 3), ["Ta", "Dhin", "Tirakita", "Dha"]];
/** Two Tirakita fills on the last vibhag. */
const LEVEL3: Bol[][] = [...THEKA.slice(0, 3), ["Tirakita", "Dhin", "Tirakita", "Dha"]];

export const BAITHAK: Template = {
  id: "baithak",
  name: "Classical Baithak",
  artForm: "Pichwai",
  tala: "teentaal",
  bpm: 90,
  keyHz: 277.18,
  instruments: [
    {
      id: "baya",
      art: "tabla-pair#baya",
      anchor: "leftHip",
      offset: { x: (BAYA_HEAD.x - REF_HIP_L_X) / REF_SHOULDER_W, y: (BAYA_HEAD.y - REF_HIP_Y) / REF_SHOULDER_W },
      scale: (ART_SCALE * BAYA_W) / REF_SHOULDER_W,
      artUnit: BAYA_W,
      rim: { rx: (180 + EDGE) / BAYA_W, ry: (104 + EDGE) / BAYA_W },
      zones: BAYA_ZONES,
      voice: "tabla",
      playable: true,
    },
    {
      id: "dayan",
      art: "tabla-pair#dayan",
      anchor: "rightHip",
      offset: { x: (DAYAN_HEAD.x - REF_HIP_R_X) / REF_SHOULDER_W, y: (DAYAN_HEAD.y - REF_HIP_Y) / REF_SHOULDER_W },
      scale: (ART_SCALE * DAYAN_W) / REF_SHOULDER_W,
      artUnit: DAYAN_W,
      rim: { rx: (148 + EDGE) / DAYAN_W, ry: (88 + EDGE) / DAYAN_W },
      zones: DAYAN_ZONES,
      voice: "tabla",
      playable: true,
    },
  ],
  // Known gap: no melody layer until a sitar voice exists (Tasks 12-13).
  layers: { rhythm: "tabla", drone: "tanpura", melody: [] },
  patterns: { 0: SPARSE, 1: THEKA, 2: LEVEL2, 3: LEVEL3 },
  charts: [],
  visual: "baithak",
};
