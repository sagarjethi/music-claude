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

/** The inverse of toStage. */
export function fromStage(p: Vec2, view: StageView): Vec2 {
  const k = Math.max(view.width / view.videoAspect, view.height);
  const w = view.videoAspect * k;
  return { x: (p.x - (view.width - w) / 2) / w, y: (p.y - (view.height - k) / 2) / k };
}

/**
 * Where playable heads may be: the part of the stage no platform covers (visual spec, section 5). The drum bodies
 * below may hang out of it.
 */
const PLAY_AREA = { left: 60, right: 930, top: 250, bottom: 1500 };
/** Clear stage between two neighbouring heads. */
const HEAD_GAP = 24;
/** Shoulder width of the visual spec's reference player, in stage pixels. Up to it everything sits as painted. */
const REF_SHOULDERS = 188;
/** Instruments stop growing at this shoulder width, so that a pair fits the play area with room to move. */
const MAX_SHOULDERS = 230;

/**
 * Adult proportions between joint centres, in shoulder widths (0.36 m): the hip line lies 0.49 m below the shoulder
 * line, the hips are 0.22 m apart, and the wrist is 0.56 m from the shoulder on a straight arm.
 */
const HIP_DROP = 0.49 / 0.36;
const HIP_SPREAD = 0.22 / 0.36;
const ARM = 0.56 / 0.36;
/**
 * A close player's drums come within this much of the arm, about waist height, so they are played with bent elbows.
 * A hand held forward looks higher to a camera below it, so drums further down are out of reach over a low phone.
 */
const CLOSE_REACH = 0.7;
/** The inner zones begin this far above a head's centre, in head widths. A wrist that gets there can play them. */
const INNER_EDGE = 0.2;

const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

interface Body {
  shoulders: { l: Vec2; r: Vec2 };
  hips: { l: Vec2; r: Vec2 };
  /** Shoulder width. */
  width: number;
  /** Shoulder to wrist with a straight arm. */
  arm: number;
}

/** Hips for shoulders whose hips the camera does not show, from adult proportions. All in stage pixels. */
function hipsBelow(shoulders: { l: Vec2; r: Vec2 }): { l: Vec2; r: Vec2 } {
  const { l, r } = shoulders;
  const c = mid(l, r);
  const width = Math.hypot(r.x - l.x, r.y - l.y);
  const y = c.y + HIP_DROP * width;
  const half = ((r.x - l.x) / 2) * HIP_SPREAD;
  return { l: { x: c.x - half, y }, r: { x: c.x + half, y } };
}

/** The body in stage pixels, with estimated hips when the frame has none; null without shoulders. */
function bodyOnStage(f: BodyFrame, view: StageView): Body | null {
  if (!f.shoulders) return null;
  const shoulders = { l: toStage(f.shoulders.l, view), r: toStage(f.shoulders.r, view) };
  const width = Math.hypot(shoulders.r.x - shoulders.l.x, shoulders.r.y - shoulders.l.y);
  if (!(width > 0)) return null;
  const hips = f.hips ? { l: toStage(f.hips.l, view), r: toStage(f.hips.r, view) } : hipsBelow(shoulders);
  // Shoulders turned away from the camera look narrower, but the trunk keeps its length.
  const drop = mid(hips.l, hips.r).y - mid(shoulders.l, shoulders.r).y;
  return { shoulders, hips, width, arm: ARM * Math.max(width, drop / HIP_DROP) };
}

function anchorPoint({ hips, shoulders }: Body, anchor: Anchor): Vec2 {
  switch (anchor) {
    case "leftHip":
      return hips.l;
    case "rightHip":
      return hips.r;
    case "hipCenter":
      return mid(hips.l, hips.r);
    case "leftSide":
      return mid(shoulders.l, hips.l);
    case "rightSide":
      return mid(shoulders.r, hips.r);
  }
}

/** The shoulder of the arm that plays an instrument, or both for one in the middle. */
const playingShoulders = (body: Body, inst: InstrumentPlacement): Vec2[] =>
  inst.anchor === "leftHip" || inst.anchor === "leftSide"
    ? [body.shoulders.l]
    : inst.anchor === "rightHip" || inst.anchor === "rightSide"
      ? [body.shoulders.r]
      : [body.shoulders.l, body.shoulders.r];

/** How far the wrist has to go from its shoulder to the inner zones of a head at `center`. */
function reachTo(body: Body, inst: InstrumentPlacement, center: Vec2, scale: number): number {
  return Math.max(...playingShoulders(body, inst).map((s) => Math.hypot(center.x - s.x, center.y - INNER_EDGE * scale - s.y)));
}

/** Raises `center` toward the shoulders until the arm gets to the head, closer still for a player near the camera. */
function withinReach(body: Body, inst: InstrumentPlacement, center: Vec2, scale: number): Vec2 {
  const near = Math.min(1, Math.max(0, (body.width - REF_SHOULDERS) / (MAX_SHOULDERS - REF_SHOULDERS)));
  const reach = body.arm * (1 + (CLOSE_REACH - 1) * near);
  const far = reachTo(body, inst, center, scale);
  if (far <= reach) return center;
  const s = playingShoulders(body, inst).reduce((a, b) => mid(a, b));
  const k = reach / far;
  const edge = INNER_EDGE * scale;
  return { x: s.x + (center.x - s.x) * k, y: s.y + (center.y - edge - s.y) * k + edge };
}

/** Moves playable heads into the play area, side by side in template order. They always fit: MAX_SHOULDERS sees to it. */
function fitPlayArea(layout: Layout, playable: InstrumentPlacement[]): void {
  const heads = playable.map((inst) => {
    const e = layout[inst.id]!;
    return { c: e.center, rx: inst.rim.rx * e.scale, ry: inst.rim.ry * e.scale };
  });
  let left = PLAY_AREA.left;
  for (const h of heads) {
    h.c.x = Math.max(h.c.x, left + h.rx);
    h.c.y = Math.min(Math.max(h.c.y, PLAY_AREA.top + h.ry), PLAY_AREA.bottom - h.ry);
    left = h.c.x + h.rx + HEAD_GAP;
  }
  let right = PLAY_AREA.right;
  for (const h of heads.reverse()) {
    h.c.x = Math.min(h.c.x, right - h.rx);
    right = h.c.x - h.rx - HEAD_GAP;
  }
}

/**
 * Places each instrument by the body in stage pixels, sized by the shoulder width. Hips out of the picture are
 * estimated from the shoulders. Playable instruments stay within the arm's reach and their heads inside the play
 * area, apart from each other, however near the player is. Without shoulders an instrument keeps its previous place
 * and fades by 0.1 per frame, reaching exactly 0 after 10 frames; with no previous place it is left out.
 */
export function computeLayout(f: BodyFrame, t: Template, prev: Layout | null, view: StageView = DEFAULT_STAGE): Layout {
  const layout: Layout = {};
  const body = bodyOnStage(f, view);
  if (!body) {
    for (const { id } of t.instruments) {
      const last = prev?.[id];
      if (!last) continue;
      // Snap to tenths so repeated subtraction lands on exactly 0 instead of drifting.
      const alpha = Math.max(0, Math.round((last.alpha - FADE_STEP) * 10) / 10);
      layout[id] = { center: { ...last.center }, scale: last.scale, alpha };
    }
    return layout;
  }
  const unit = Math.min(body.width, MAX_SHOULDERS);
  for (const inst of t.instruments) {
    const a = anchorPoint(body, inst.anchor);
    const scale = inst.scale * unit;
    const center = { x: a.x + inst.offset.x * unit, y: a.y + inst.offset.y * unit };
    layout[inst.id] = { center: inst.playable ? withinReach(body, inst, center, scale) : center, scale, alpha: 1 };
  }
  fitPlayArea(layout, t.instruments.filter((i) => i.playable));
  return layout;
}

/** Over how long the anchor moves between seen and estimated hips, so the drums glide instead of jumping. */
const HIP_BLEND_MS = 300;

/**
 * Gives every frame with shoulders a hip line that never jumps: the tracked hips, the estimate when they are missing,
 * and a blend for 300 ms after one takes over from the other. Feed it every frame in time order, then lay out the
 * frame it returns.
 */
export class HipLine {
  private seen: boolean | null = null;
  private switchedAt = -Infinity;
  /** The last hips given out and the ones the running blend started from, as offsets from the estimate in shoulder widths. */
  private last: { l: Vec2; r: Vec2 } = { l: { x: 0, y: 0 }, r: { x: 0, y: 0 } };
  private from = this.last;

  update(f: BodyFrame, view: StageView): BodyFrame {
    const body = bodyOnStage(f, view);
    if (!body) {
      this.seen = null;
      return f;
    }
    const seen = !!f.hips;
    if (this.seen === null) this.switchedAt = -Infinity;
    else if (seen !== this.seen) {
      this.from = this.last;
      this.switchedAt = f.t;
    }
    this.seen = seen;
    const k = Math.min(1, (f.t - this.switchedAt) / HIP_BLEND_MS);
    const estimate = hipsBelow(body.shoulders);
    const blend = (side: "l" | "r"): Vec2 => {
      const to = body.hips[side];
      const est = estimate[side];
      const from = this.from[side];
      return {
        x: from.x * (1 - k) + ((to.x - est.x) / body.width) * k,
        y: from.y * (1 - k) + ((to.y - est.y) / body.width) * k,
      };
    };
    this.last = { l: blend("l"), r: blend("r") };
    const place = (side: "l" | "r"): Vec2 =>
      fromStage({ x: estimate[side].x + this.last[side].x * body.width, y: estimate[side].y + this.last[side].y * body.width }, view);
    return { ...f, hips: { l: place("l"), r: place("r") } };
  }
}

/**
 * Below this shoulder width, in stage pixels, the player is too far away for ordinary strikes. The detector's
 * thresholds are shares of the picture's height, so a strike of 20 cm and 2.5 m/s shrinks below them with distance. At
 * 30 fps 98 percent or more of them sound on either drum from this width on, and fewer than 90 percent on the dayan a
 * few pixels below it, for laptops of 70 and 78 degrees and a phone (simulated, tests/unit/reach.test.ts). That is
 * about 2.0 m from a 70 degree laptop and 1.25 m from an upright phone. Derive it again whenever the strike thresholds in gestures/config.ts change.
 */
export const MIN_SHOULDERS = 437;

/** Part of the arm's length a hand in front of the body covers in the picture while it plays. */
const PLAYING_REACH = 0.9;
/** How much of every head the hand has to get to. In a normal place it is nearly all, over a phone on the floor a third or less. */
const MIN_HEAD_SHARE = 0.5;
/** Head points tried along each half axis. */
const HEAD_STEPS = 5;
/** A player less than this far from the middle, in stage pixels, is not told to move there. */
const OFF_CENTRE = 80;
/** Shoulder joints from the ears: they are 0.36 m apart and 0.18 m below ears 0.15 m apart. */
const SHOULDERS_PER_EARS = 0.36 / 0.15;
const DROP_PER_EARS = 0.18 / 0.15;

/** What of a player is where it has to be to play. */
export interface Fit {
  head: boolean;
  shoulders: boolean;
  /** Every playable instrument is there, below the shoulders, with a real share of its head within reach. */
  instruments: boolean;
  /** Something of that is wrong, and standing in the middle of the picture would put all of it right. */
  offCentre: boolean;
  /** In stage pixels, 0 when the shoulders are not seen. See MIN_SHOULDERS. */
  shoulderWidth: number;
}

/**
 * The share of an instrument's head that the hand gets to. The arm is as long as the body says, and shorter up and
 * down by as much as the trunk looks shorter than it is, which a camera far below or above the player does.
 */
function headShare(body: Body, inst: InstrumentPlacement, e: Layout[string]): number {
  const across = PLAYING_REACH * body.arm;
  const trunk = (mid(body.hips.l, body.hips.r).y - mid(body.shoulders.l, body.shoulders.r).y) / (HIP_DROP * body.width);
  const down = across * Math.min(1, Math.max(0.01, trunk));
  const head = innermostFirst(inst).at(-1)!.shape;
  let reached = 0;
  let total = 0;
  for (let i = -HEAD_STEPS; i <= HEAD_STEPS; i++) {
    for (let j = -HEAD_STEPS; j <= HEAD_STEPS; j++) {
      if (Math.hypot(i, j) > HEAD_STEPS) continue;
      total++;
      const x = e.center.x + (head.cx + (head.rx * i) / HEAD_STEPS) * e.scale;
      const y = e.center.y + (head.cy + (head.ry * j) / HEAD_STEPS) * e.scale;
      if (playingShoulders(body, inst).some((s) => inEllipse(x - s.x, y - s.y, across, down))) reached++;
    }
  }
  return reached / total;
}

type Parts = Pick<Fit, "head" | "shoulders" | "instruments">;

function partsOf(f: BodyFrame, layout: Layout, t: Template, view: StageView): Parts {
  const onStage = (p: Vec2 | undefined): boolean => {
    if (!p) return false;
    const { x, y } = toStage(p, view);
    return x >= 0 && x <= view.width && y >= 0 && y <= view.height;
  };
  const body = bodyOnStage(f, view);
  return {
    head: onStage(f.head?.nose),
    shoulders: onStage(f.shoulders?.l) && onStage(f.shoulders?.r),
    instruments:
      !!body &&
      t.instruments.every((inst) => {
        if (!inst.playable) return true;
        const e = layout[inst.id];
        if (!e || e.alpha < MIN_HITTABLE_ALPHA) return false;
        const below = playingShoulders(body, inst).every((s) => e.center.y - inst.rim.ry * e.scale > s.y);
        return below && headShare(body, inst, e) >= MIN_HEAD_SHARE;
      }),
  };
}

const allOf = (p: Parts): boolean => p.head && p.shoulders && p.instruments;

/**
 * The frame with the player moved to the middle of the picture; null when they are there or cannot be seen. The
 * tracker gives no shoulders when one is out of the picture; then they are guessed from the head.
 */
function inTheMiddle(f: BodyFrame, view: StageView): BodyFrame | null {
  if (!f.head) return null;
  let shoulders = f.shoulders;
  if (!shoulders) {
    const nose = toStage(f.head.nose, view);
    const l = toStage(f.head.leftEar, view);
    const r = toStage(f.head.rightEar, view);
    const ears = Math.hypot(r.x - l.x, r.y - l.y);
    const half = (ears * SHOULDERS_PER_EARS) / 2;
    const y = mid(l, r).y + ears * DROP_PER_EARS;
    shoulders = { l: fromStage({ x: nose.x - half, y }, view), r: fromStage({ x: nose.x + half, y }, view) };
  }
  const middle = mid(shoulders.l, shoulders.r);
  if (Math.abs(toStage(middle, view).x - view.width / 2) < OFF_CENTRE) return null;
  const move = (p: Vec2): Vec2 => ({ x: p.x + 0.5 - middle.x, y: p.y });
  const movePair = (p: { l: Vec2; r: Vec2 }) => ({ l: move(p.l), r: move(p.r) });
  return {
    ...f,
    head: { nose: move(f.head.nose), leftEar: move(f.head.leftEar), rightEar: move(f.head.rightEar) },
    shoulders: movePair(shoulders),
    ...(f.hips ? { hips: movePair(f.hips) } : {}),
  };
}

/** Judges whether the player fits the stage, in the stage pixels a viewer sees, not in camera coordinates. */
export function fitOf(f: BodyFrame, layout: Layout, t: Template, view: StageView): Fit {
  const parts = partsOf(f, layout, t, view);
  const moved = allOf(parts) ? null : inTheMiddle(f, view);
  return {
    ...parts,
    offCentre: !!moved && allOf(partsOf(moved, computeLayout(moved, t, null, view), t, view)),
    shoulderWidth: bodyOnStage(f, view)?.width ?? 0,
  };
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
