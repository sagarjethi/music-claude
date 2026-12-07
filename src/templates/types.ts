import type { TalaId } from "../engine/tala";
import type { Bol } from "../instruments/bols";
import type { Stroke } from "../instruments/voice";
import type { Vec2 } from "../tracking/bodyFrame";

/**
 * One hit zone of an instrument, an ellipse in instrument-local units: the origin is the point pinned to the
 * body anchor (the SVG group's data-origin) and the drum head is 1.0 wide. `hole` is an ellipse with the same
 * centre cut out of the zone, as with the SVG's even-odd rings.
 */
export interface Zone {
  /** The SVG path id, e.g. "zone-dayan-rim". */
  id: string;
  stroke: Stroke;
  shape: { cx: number; cy: number; rx: number; ry: number; hole?: { rx: number; ry: number } };
}

export type Anchor = "leftHip" | "rightHip" | "hipCenter" | "leftSide" | "rightSide";

export interface InstrumentPlacement {
  id: string;
  /** SVG file and group, e.g. "tabla-pair#dayan". */
  art: string;
  anchor: Anchor;
  /** Head centre offset from the anchor, in shoulder widths (x right, y down). */
  offset: Vec2;
  /** Size of one instrument-local unit (the head width) in shoulder widths. */
  scale: number;
  /** Art pixels (SVG user units) per instrument-local unit, so the renderer draws the art at layout scale / artUnit. */
  artUnit: number;
  /** Half the width and height of the head as drawn, gold edge included, in instrument-local units. The zones lie inside it. */
  rim: { rx: number; ry: number };
  zones: Zone[];
  voice: string;
  playable: boolean;
}

export interface ChartNote {
  beatTime: number;
  instrument: string;
  zoneId: string;
  bol: Bol;
}

export interface Chart {
  id: string;
  name: string;
  difficulty: 1 | 2 | 3;
  cycles: number;
  notes: ChartNote[];
}

export interface Template {
  id: string;
  name: string;
  artForm: string;
  tala: TalaId;
  bpm: number;
  keyHz: number;
  instruments: InstrumentPlacement[];
  /** Voice ids for the accompaniment layers. */
  layers: { rhythm: string; drone: string; melody: string[] };
  /**
   * Accompaniment by level (0 sparse .. 3 dense): one cycle of vibhags, one bol per beat.
   * "Tirakita" occupies one beat slot; the sequencer expands it to TIRAKITA (te, te, ke, te) across that
   * beat's four sixteenths.
   */
  patterns: Record<0 | 1 | 2 | 3, Bol[][]>;
  charts: Chart[];
  /** Key into the renderer theme. */
  visual: string;
}
