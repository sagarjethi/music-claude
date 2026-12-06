import type { Stroke } from "./voice";

export type Bol = "Dha" | "Dhin" | "Na" | "Tin" | "Ta" | "Tun" | "Ge" | "Ke" | "Ka" | "Tirakita" | "-";

// Tirakita is a fast four-stroke phrase; as a single bol it sounds its lead
// stroke, a dry dayan slap. Charts spell out the sub-strokes when they need them.
const STROKES: Record<Bol, readonly Stroke[]> = {
  Dha: ["na", "ge"],
  Dhin: ["tin", "ge"],
  Na: ["na"],
  Ta: ["na"],
  Tin: ["tin"],
  Tun: ["tun"],
  Ge: ["ge"],
  Ke: ["ke"],
  Ka: ["ke"],
  Tirakita: ["te"],
  "-": [],
};

export function bolToStrokes(bol: Bol): Stroke[] {
  return [...STROKES[bol]];
}
