import type { Anchor, Template, Zone } from "../templates/types";
import type { BodyFrame, Vec2 } from "../tracking/bodyFrame";

/** Per instrument id: head centre in normalized frame space, frame units per local unit, and opacity. */
export type Layout = Record<string, { center: Vec2; scale: number; alpha: number }>;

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
 * Places each instrument at its body anchor, sized by shoulder width. An instrument whose anchor (or the
 * shoulders) is missing keeps its previous place and fades by 0.1 per frame; with no previous place it is left out.
 */
export function computeLayout(f: BodyFrame, t: Template, prev: Layout | null): Layout {
  const layout: Layout = {};
  const sw = f.shoulders ? Math.hypot(f.shoulders.r.x - f.shoulders.l.x, f.shoulders.r.y - f.shoulders.l.y) : 0;
  for (const inst of t.instruments) {
    const a = sw > 0 ? anchorPoint(f, inst.anchor) : undefined;
    if (a) {
      layout[inst.id] = {
        center: { x: a.x + inst.offset.x * sw, y: a.y + inst.offset.y * sw },
        scale: inst.scale * sw,
        alpha: 1,
      };
      continue;
    }
    const last = prev?.[inst.id];
    if (last) layout[inst.id] = { center: { ...last.center }, scale: last.scale, alpha: Math.max(0, last.alpha - 0.1) };
  }
  return layout;
}

/** Hit zones are padded by this factor for hit testing only, so a near miss by the tracker still counts. */
const HIT_PAD = 1.12;

const inEllipse = (x: number, y: number, rx: number, ry: number) => (x / rx) ** 2 + (y / ry) ** 2 <= 1;

function inZone(x: number, y: number, z: Zone, pad: number): boolean {
  const { cx, cy, rx, ry, hole } = z.shape;
  const dx = x - cx;
  const dy = y - cy;
  return inEllipse(dx, dy, rx * pad, ry * pad) && !(hole && inEllipse(dx, dy, hole.rx, hole.ry));
}

/** Smallest zones first, so an inner zone (the syahi) wins over the ring or head it sits in. */
const innermostFirst = (zones: Zone[]) => [...zones].sort((a, b) => a.shape.rx * a.shape.ry - b.shape.rx * b.shape.ry);

/**
 * The playable instrument zone under `p`. Exact zone shapes are tried first; only if none matches are the
 * outer edges padded, so padding catches near misses without moving the borders between zones.
 */
export function hitTest(p: Vec2, layout: Layout, t: Template): { instrument: string; zone: Zone } | null {
  for (const pad of [1, HIT_PAD]) {
    for (const inst of t.instruments) {
      const e = layout[inst.id];
      if (!inst.playable || !e || e.alpha <= 0 || e.scale <= 0) continue;
      const x = (p.x - e.center.x) / e.scale;
      const y = (p.y - e.center.y) / e.scale;
      const zone = innermostFirst(inst.zones).find((z) => inZone(x, y, z, pad));
      if (zone) return { instrument: inst.id, zone };
    }
  }
  return null;
}
