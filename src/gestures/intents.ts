import type { Vec2 } from "../tracking/bodyFrame";

/** The user's hand: "r" is the user's right hand (screen right in mirrored space). */
export type Hand = "l" | "r";

/** Musical intents detected from body motion. `t` is the BodyFrame timestamp in ms. */
export type Intent =
  | { type: "strike"; hand: Hand; at: Vec2; open: boolean; strength: number; t: number }
  | { type: "intensity"; level: 0 | 1 | 2 | 3; t: number }
  | { type: "spread"; on: boolean; t: number }
  | { type: "tihai"; t: number }
  | { type: "nod"; t: number }
  | { type: "tilt"; dir: -1 | 1; t: number }
  | { type: "stop"; t: number }
  | { type: "resume"; t: number }
  | { type: "presence"; present: boolean; t: number };
