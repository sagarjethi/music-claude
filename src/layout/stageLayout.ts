import type { Anchor, InstrumentPlacement, Template, Zone } from "../templates/types";
import type { BodyFrame, Vec2 } from "../tracking/bodyFrame";

/** The output stage in square pixels and the camera's width / height it is filled from. */
export interface StageView {
  width: number;
  height: number;
  videoAspect: number;
}

/** The 9:16 recording, filled from a 16:9 webcam. */
export const DEFAULT_STAGE: StageView = { width: 1080, height: 1920, videoAspect: 16 / 9 };

/** Per instrument id: head centre in stage pixels, stage pixels per instrument-local unit, and opacity 0-1. */
export type Layout = Record<string, { center: Vec2; scale: number; alpha: number }>;

/** Alpha lost per frame while an instrument's anchor is missing. */
const FADE_STEP = 0.1;
/** Instruments fainter than this cannot be hit. */
const MIN_HITTABLE_ALPHA = 0.5;
/** Hit zones are padded by this factor for hit testing only, so a near miss by the tracker still counts. */
const HIT_PAD = 1.12;

/**
 * Maps normalized mirrored video coordinates to stage pixels. The video is cover-fit: scaled until it covers
 * the stage, centred, and cropped, so pixels stay square.
 */
export function toStage(p: Vec2, view: StageView): Vec2 {
  const k = Math.max(view.width / view.videoAspect, view.height);
  const w = view.videoAspect * k;
  return { x: (view.width - w) / 2 + p.x * w, y: (view.height - k) / 2 + p.y * k };
}

const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function anchorPoint(f: BodyFrame, anchor: Anchor): Vec2 | undefined {
  const { hips, shoulders } = f;
  if (!hips) return undefined;
  switch (anchor) {
    case "leftHip":
      return hips.l;
    case "rightHip":
      return hips.r;
    case "hipCenter":
      return mid(hips.l, hips.r);
    case "leftSide":
      return shoulders ? mid(shoulders.l, hips.l) : undefined;
    case "rightSide":
      return shoulders ? mid(shoulders.r, hips.r) : undefined;
  }
}

/**
 * Places each instrument at its body anchor in stage pixels, sized by the shoulder width in pixels. An
 * instrument whose anchor (or the shoulders) is missing keeps its previous place and fades by 0.1 per frame,
 * reaching exactly 0 after 10 frames; with no previous place it is left out.
 */
export function computeLayout(f: BodyFrame, t: Template, prev: Layout | null, view: StageView = DEFAULT_STAGE): Layout {
  const layout: Layout = {};
  let sw = 0;
  if (f.shoulders) {
    const l = toStage(f.shoulders.l, view);
    const r = toStage(f.shoulders.r, view);
    sw = Math.hypot(r.x - l.x, r.y - l.y);
  }
  for (const inst of t.instruments) {
    const anchor = sw > 0 ? anchorPoint(f, inst.anchor) : undefined;
    if (anchor) {
      const a = toStage(anchor, view);
      layout[inst.id] = {
        center: { x: a.x + inst.offset.x * sw, y: a.y + inst.offset.y * sw },
        scale: inst.scale * sw,
        alpha: 1,
      };
      continue;
    }
    const last = prev?.[inst.id];
    if (last) {
      // Snap to tenths so repeated subtraction lands on exactly 0 instead of drifting.
      const alpha = Math.max(0, Math.round((last.alpha - FADE_STEP) * 10) / 10);
      layout[inst.id] = { center: { ...last.center }, scale: last.scale, alpha };
    }
  }
  return layout;
}

const inEllipse = (x: number, y: number, rx: number, ry: number) => (x / rx) ** 2 + (y / ry) ** 2 <= 1;

function inZone(x: number, y: number, z: Zone, pad: number): boolean {
  const { cx, cy, rx, ry, hole } = z.shape;
  const dx = x - cx;
  const dy = y - cy;
  return inEllipse(dx, dy, rx * pad, ry * pad) && !(hole && inEllipse(dx, dy, hole.rx, hole.ry));
}

/** Zones smallest first, so an inner zone (the syahi) wins over the ring or head it sits in. Sorted once per placement. */
const sortedZones = new WeakMap<InstrumentPlacement, Zone[]>();
function innermostFirst(inst: InstrumentPlacement): Zone[] {
  let zones = sortedZones.get(inst);
  if (!zones) {
    zones = [...inst.zones].sort((a, b) => a.shape.rx * a.shape.ry - b.shape.rx * b.shape.ry);
    sortedZones.set(inst, zones);
  }
  return zones;
}

/**
 * The playable instrument zone under `p`, a point in stage pixels (map wrists with toStage first). Only
 * instruments at alpha 0.5 or more can be hit. Exact zone shapes are tried first; only if none matches are the
 * outer edges padded, so padding catches near misses without moving the borders between zones.
 */
export function hitTest(p: Vec2, layout: Layout, t: Template): { instrument: string; zone: Zone } | null {
  for (const pad of [1, HIT_PAD]) {
    for (const inst of t.instruments) {
      const e = layout[inst.id];
      if (!inst.playable || !e || e.alpha < MIN_HITTABLE_ALPHA || e.scale <= 0) continue;
      const x = (p.x - e.center.x) / e.scale;
      const y = (p.y - e.center.y) / e.scale;
      const zone = innermostFirst(inst).find((z) => inZone(x, y, z, pad));
      if (zone) return { instrument: inst.id, zone };
    }
  }
  return null;
}
