import type { NoteEvent } from "../engine/noteEvents";
import type { GridPos } from "../engine/tala";
import type { Layout, StageView } from "../layout/stageLayout";
import type { BodyFrame } from "../tracking/bodyFrame";
import type { QualityStep } from "./quality";
import type { Stage } from "./stage";

/** Colours every layer shares, as sRGB hex. A theme overrides them with its tradition's palette. */
export interface Palette {
  ground: number;
  ink: number;
  /** Primary light: outlines, rings, hand marks, glows. */
  light: number;
  lightHigh: number;
  lightDeep: number;
  text: number;
  /** The offset copy behind poster lettering, and the second trail colour. */
  accent: number;
}

/** Render order bands, back to front, following the layer stack in the visual spec (section 2). */
export const Z = {
  ground: 0,
  farArt: 100,
  backArt: 200,
  player: 300,
  frontArt: 400,
  instruments: 500,
  effects: 600,
  hud: 700,
  border: 800,
} as const;

/** The stage in pixels. Layout maths uses these, never the canvas size, which a quality rung may not match. */
export const STAGE_W = 1080;
export const STAGE_H = 1920;

/** Objects on this three.js layer feed the bloom; everything else (HUD, border, instruments) never blooms. */
export const BLOOM_LAYER = 1;

/** A tracked point in stage pixels. `ok` is false while the tracker has lost it. */
export interface Pt {
  x: number;
  y: number;
  ok: boolean;
}

/** Everything a layer needs to draw one frame. One object, reused every frame. */
export interface FrameState {
  /** Audio-clock seconds. */
  now: number;
  /** Seconds since the previous frame, clamped. */
  dt: number;
  pos: GridPos;
  /** Beats in the tala cycle. */
  beats: number;
  /** Seconds per beat. */
  beatDur: number;
  /** Seconds since the current beat began. */
  beatAge: number;
  /** 0..1 through the cycle, continuous, for the playhead. */
  cyclePhase: number;
  intensity: 0 | 1 | 2 | 3;
  frame: BodyFrame;
  layout: Layout;
  /** How normalized camera coordinates map to stage pixels. The stage owns it; the layout must use the same one. */
  view: StageView;
  present: boolean;
  head: Pt;
  shoulderL: Pt;
  shoulderR: Pt;
  wristL: Pt;
  wristR: Pt;
  /** Shoulder width relative to the reference player of the visual spec (188 stage pixels). */
  bodyScale: number;
  /** Head-driven parallax offset of the nearest layer, in stage pixels. */
  parallaxX: number;
  parallaxY: number;
  quality: QualityStep;
  reducedMotion: boolean;
}

/** A template's art-form behaviour: its living backdrop, generative motifs and body ornament. */
export interface ThemeHooks {
  onBeat(pos: GridPos): void;
  onSam(cycle: number): void;
  onNote(e: NoteEvent): void;
  onIntensity(level: 0 | 1 | 2 | 3): void;
  update(dt: number, frame: BodyFrame): void;
  dispose(): void;
}

export interface Theme {
  id: string;
  palette: Palette;
  /** Loads the theme's art and adds its objects to the stage's scene. */
  build(stage: Stage): Promise<ThemeHooks>;
}
