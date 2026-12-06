import type { Stroke } from "./voice";

export type Bol = "Dha" | "Dhin" | "Na" | "Tin" | "Ta" | "Tun" | "Ge" | "Ke" | "Ka" | "Tirakita" | "-";

/** The strokes of the Tirakita phrase, one per sixteenth. */
export const TIRAKITA: Stroke[] = ["te", "te", "ke", "te"];

// Simultaneous strokes per bol. Tirakita is a phrase in time, not a chord of
// strokes, so it has no entry; patterns expand it with TIRAKITA.
const STROKES: Record<Exclude<Bol, "Tirakita">, readonly Stroke[]> = {
  Dha: ["na", "ge"],
  Dhin: ["tin", "ge"],
  Na: ["na"],
  Ta: ["na"],
  Tin: ["tin"],
  Tun: ["tun"],
  Ge: ["ge"],
  Ke: ["ke"],
  Ka: ["ke"],
  "-": [],
};

/** The strokes sounded together for one bol. Throws RangeError for Tirakita, which is a phrase. */
export function bolToStrokes(bol: Bol): Stroke[] {
  if (bol === "Tirakita") throw new RangeError("Tirakita is a phrase; expand it to te,te,ke,te sixteenths");
  return [...STROKES[bol]];
}
