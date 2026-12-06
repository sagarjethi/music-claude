import type { Bol } from "../instruments/bols";
import type { Template, Zone } from "./types";

// Zone geometry transcribed from docs/design/svg/tabla-pair.svg, in each drum group's local px, then divided by
// the drum's head width (its outermost zone's diameter) so the head is 1.0 wide. Origins are the groups'
// data-origin points: dayan (190, 110), baya (220, 124).
const DAYAN_W = 2 * 133;
const BAYA_W = 2 * 140;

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

/** Dayan head width in shoulder widths; the baya keeps the art's size ratio to it. */
const DAYAN_SCALE = 0.8;

const THEKA: Bol[][] = [
  ["Dha", "Dhin", "Dhin", "Dha"],
  ["Dha", "Dhin", "Dhin", "Dha"],
  ["Dha", "Tin", "Tin", "Ta"],
  ["Ta", "Dhin", "Dhin", "Dha"],
];

/** Only the first beat of each vibhag (beats 1, 5, 9, 13). */
const SPARSE: Bol[][] = THEKA.map((v) => v.map((bol, i) => (i === 0 ? bol : "-")));

/** Theka with a Tirakita fill leading back to Sam on the last vibhag. */
const FILL_1: Bol[][] = [...THEKA.slice(0, 3), ["Ta", "Dhin", "Tirakita", "Dha"]];
const FILL_2: Bol[][] = [...THEKA.slice(0, 3), ["Tirakita", "Dhin", "Tirakita", "Dha"]];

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
      offset: { x: -0.35, y: 0.25 },
      scale: DAYAN_SCALE * (BAYA_W / DAYAN_W),
      zones: BAYA_ZONES,
      voice: "tabla",
      playable: true,
    },
    {
      id: "dayan",
      art: "tabla-pair#dayan",
      anchor: "rightHip",
      offset: { x: 0.35, y: 0.25 },
      scale: DAYAN_SCALE,
      zones: DAYAN_ZONES,
      voice: "tabla",
      playable: true,
    },
  ],
  layers: { rhythm: "tabla", drone: "tanpura", melody: [] },
  patterns: { 0: SPARSE, 1: THEKA, 2: FILL_1, 3: FILL_2 },
  charts: [],
  visual: "baithak",
};
