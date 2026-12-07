import type { Template } from "../templates/types";
import type { BodyFrame, Vec2 } from "../tracking/bodyFrame";
import { HIP_DROP, HIP_SPREAD, bodyOnStage, mid, playingShoulders, toStage, type Layout, type StageView } from "./stageLayout";

/**
 * Below this size, in stage pixels, the player is too far away for ordinary strikes. The detector's thresholds are
 * shares of the picture's height, so a strike of 20 cm and 2.5 m/s shrinks below them with distance. At 30 fps 90
 * percent or more of them sound on either drum from this size on, for laptops of 70 and 78 degrees and a phone, with
 * the hand 5 to 30 cm in front of the body (simulated, tests/unit/reach.test.ts). That is about 2.0 m from a 70 degree
 * laptop and 1.25 m from an upright phone. Derive it again whenever the strike thresholds in gestures/config.ts change.
 */
export const MIN_SIZE = 437;

/** Where a player stands, in the stage pixels a viewer sees. */
export interface Standing {
  /** Shoulder width as it would look facing the camera. */
  size: number;
  /** How far the shoulders stick out of the stage, and how far they would in the middle of it. Negative is room left. */
  overhang: number;
  overhangCentred: number;
  /** Distance of the body from the middle of the stage. */
  offset: number;
  /** Room between the top of the stage and the nose, or between shoulders and drums, whichever is less; below 0 is none. */
  room: number;
  /**
   * How much wider the hips look for the length of the trunk than they are. A camera far below the player sees them
   * so, because the hips are nearer to it: 1.5 and more for a phone on the floor. A high camera, a lean forward or a
   * turned body shortens or narrows both or neither, and stays under 1.25. 1 when the hips are not seen.
   */
  fromBelow: number;
}

/** Shoulder joints from the ears: they are 0.36 m apart and 0.18 m below ears 0.15 m apart. */
const SHOULDERS_PER_EARS = 0.36 / 0.15;

/** Shoulders the tracker does not give count as at least this far out of the stage: without them there are no drums. */
const SHOULDERS_LOST = 60;

/** Measures a player. Null when neither shoulders nor head are seen. */
export function standingOf(f: BodyFrame, layout: Layout, t: Template, view: StageView): Standing | null {
  const at = (p: Vec2) => toStage(p, view);
  const out = (l: number, r: number) => Math.max(-l, r - view.width);
  const body = bodyOnStage(f, view);
  if (!body) {
    if (!f.head) return null;
    // The tracker gives no shoulders when one is out of the picture. The head still tells where they are.
    const ears = [at(f.head.leftEar), at(f.head.rightEar)] as const;
    const size = SHOULDERS_PER_EARS * Math.hypot(ears[1].x - ears[0].x, ears[1].y - ears[0].y);
    const x = at(f.head.nose).x;
    return {
      size,
      overhang: Math.max(SHOULDERS_LOST, out(x - size / 2, x + size / 2)),
      overhangCentred: (size - view.width) / 2,
      offset: Math.abs(x - view.width / 2),
      room: at(f.head.nose).y,
      fromBelow: 1,
    };
  }
  const { shoulders, hips, width, size } = body;
  const [left, right] = [Math.min(shoulders.l.x, shoulders.r.x), Math.max(shoulders.l.x, shoulders.r.x)];
  const drop = mid(hips.l, hips.r).y - mid(shoulders.l, shoulders.r).y;
  const hipWidth = Math.hypot(hips.r.x - hips.l.x, hips.r.y - hips.l.y);
  const overDrums = t.instruments
    .filter((inst) => inst.playable)
    .flatMap((inst) => {
      const e = layout[inst.id];
      return e ? playingShoulders(body, inst).map((s) => e.center.y - inst.rim.ry * e.scale - s.y) : [-Infinity];
    });
  return {
    size,
    overhang: out(left, right),
    overhangCentred: (right - left - view.width) / 2,
    offset: Math.abs((left + right - view.width) / 2),
    room: Math.min(f.head ? at(f.head.nose).y : -Infinity, ...overDrums),
    fromBelow: f.hips && drop > 0 && width > 0 ? (hipWidth / HIP_SPREAD) * (HIP_DROP / drop) : 1,
  };
}

/** `raise` the camera, come `closer`, move to the `middle`, or step `back`. */
export type Advice = "raise" | "closer" | "middle" | "back";

/** A yes or no from a number, with a gap between the two so a number near the edge does not flip it. */
class Switch {
  private on = false;
  constructor(
    private readonly onAt: number,
    private readonly offAt: number,
  ) {}
  read(value: number): boolean {
    const up = this.onAt > this.offAt;
    if (this.on ? (up ? value < this.offAt : value > this.offAt) : up ? value > this.onAt : value < this.onAt) this.on = !this.on;
    return this.on;
  }
}

/** Time constant of the smoothing: tracking noise goes, a step back or forth is followed within a second. */
const SMOOTH_MS = 700;
/** How long something new must be true before it is said: after being right, when right again, between two pieces of advice. */
const LOST_MS = 1000;
const FOUND_MS = 300;
const CHANGE_MS = 500;

/**
 * Says how to stand better, or null when nothing is wrong. One rule each, the first that applies: a camera far below
 * the player has to be raised, a player who is too small comes closer, one whose shoulders leave the stage moves to
 * the middle if they would fit there and steps back if not, and so does one whose head or drums have no room. It is
 * slow on purpose, so that someone who stands still is not told one thing and then another.
 */
export class StandingGuide {
  /** What to say now. A player nobody has seen yet is asked to step back. */
  advice: Advice | null = "back";
  /** How much is right, 0 to 1. */
  share = 0;

  // On at the first number, off at the second. The gaps are wider than 2 cm of sway in front of the camera.
  private readonly low = new Switch(1.5, 1.4);
  private readonly far = new Switch(MIN_SIZE, MIN_SIZE + 25);
  private readonly outside = new Switch(30, -50);
  private readonly aside = new Switch(80, 55);
  private readonly tooWide = new Switch(0, -25);
  private readonly cramped = new Switch(0, 25);
  private smooth: Standing | null = null;
  private lastT = 0;
  private next: { advice: Advice | null; since: number } = { advice: "back", since: -Infinity };

  /** Takes in one frame's measure. `t` is in ms. */
  update(t: number, now: Standing | null): void {
    const found = now ? this.judge(t, now) : "back";
    if (!now) this.smooth = null;
    if (!now) this.share = 0;
    if (found !== this.next.advice) this.next = { advice: found, since: t };
    const wait = this.advice === null ? LOST_MS : found === null ? FOUND_MS : CHANGE_MS;
    if (t - this.next.since >= wait) this.advice = found;
  }

  private judge(t: number, now: Standing): Advice | null {
    const k = this.smooth ? 1 - Math.exp(-(t - this.lastT) / SMOOTH_MS) : 1;
    const old = this.smooth ?? now;
    const blend = (key: keyof Standing): number => (Number.isFinite(old[key]) && Number.isFinite(now[key]) ? old[key] + (now[key] - old[key]) * k : now[key]);
    const s: Standing = {
      size: blend("size"),
      overhang: blend("overhang"),
      overhangCentred: blend("overhangCentred"),
      offset: blend("offset"),
      room: blend("room"),
      fromBelow: blend("fromBelow"),
    };
    this.smooth = s;
    this.lastT = t;
    const low = this.low.read(s.fromBelow);
    const far = this.far.read(s.size);
    const outside = this.outside.read(s.overhang);
    const cramped = this.cramped.read(s.room);
    const aside = this.aside.read(s.offset);
    const tooWide = this.tooWide.read(s.overhangCentred);
    this.share = [low, far, outside, cramped].filter((wrong) => !wrong).length / 4;
    if (low) return "raise";
    if (far) return "closer";
    if (outside && aside && !tooWide) return "middle";
    return outside || cramped ? "back" : null;
  }
}
