import type { BodyFrame, Vec2 } from "../tracking/bodyFrame";
import { DEFAULT_GESTURE_CONFIG, type GestureConfig } from "./config";
import type { Hand, Intent } from "./intents";
import { OneEuroFilter } from "./oneEuro";

const HANDS: Hand[] = ["l", "r"];
type Pair = { l: Vec2; r: Vec2 };
type Level = 0 | 1 | 2 | 3;

const mean = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

/** One-euro filter for a 2D point; resets when the point goes missing so a reappearance never reads as motion. */
class PointFilter {
  private readonly fx: OneEuroFilter;
  private readonly fy: OneEuroFilter;
  private readonly scale: number;

  constructor(cfg: GestureConfig) {
    const p = { minCutoff: cfg.filterMinCutoff, beta: cfg.filterBeta, dCutoff: cfg.filterDCutoff };
    this.fx = new OneEuroFilter(p);
    this.fy = new OneEuroFilter(p);
    this.scale = cfg.filterUnitsPerScreen;
  }

  update(p: Vec2 | undefined, tSec: number): Vec2 | undefined {
    if (!p) {
      this.fx.reset();
      this.fy.reset();
      return undefined;
    }
    return { x: this.fx.filter(p.x * this.scale, tSec) / this.scale, y: this.fy.filter(p.y * this.scale, tSec) / this.scale };
  }
}

class PairFilter {
  private readonly l: PointFilter;
  private readonly r: PointFilter;
  constructor(cfg: GestureConfig) {
    this.l = new PointFilter(cfg);
    this.r = new PointFilter(cfg);
  }
  update(p: Pair | undefined, tSec: number): Pair | undefined {
    const l = this.l.update(p?.l, tSec);
    const r = this.r.update(p?.r, tSec);
    return l && r ? { l, r } : undefined;
  }
}

/** Filtered view of one frame. */
interface Smoothed {
  t: number;
  wrists: { l?: Vec2; r?: Vec2 };
  shoulders?: Pair;
  hips?: Pair;
  head?: { nose: Vec2; ears: Pair };
}

interface StrikeState {
  /** Last up to 5 raw wrist y samples. */
  raw: number[];
  /** Recent 5-sample medians of raw y, kept for strikeDriftWindowMs, to find where a descent began. */
  tops: Array<{ t: number; y: number }>;
  /** Previous frame: filtered wrist, raw y and hand openness. */
  prev?: { at: Vec2; rawY: number; open: number; t: number };
  /** Raw y where the current downward run began (the raw wrist's last local high point). */
  rawTopY: number;
  /** Largest single raw frame-to-frame rise since rawTopY. */
  jump: number;
  /** Where the armed motion began; undefined while not armed. */
  startY?: number;
  /** When it began, and the slow downward drift the hand already had then (screen heights/s). */
  startT: number;
  drift: number;
  /** Lowest raw wrist position (largest y) reached since arming. */
  bottomY: number;
  /** Peak downward filtered speed of the current motion. */
  peak: number;
  /** A strike waiting for confirmation on a later frame; snapFrom (its start) is set when its descent was one jump. */
  pending?: { intent: Extract<Intent, { type: "strike" }>; snapFrom?: number };
  lastStrikeT: number;
}

/** Start time of a condition that must hold for a while, and whether it already fired. */
interface Hold {
  since?: number;
  fired: boolean;
}

/** Zigzag tracker on head pitch (nose below the ear line); `dir` is the direction of the current swing. */
interface NodState {
  dir: "down" | "up";
  ext: number;
  /** Last time the head was near the running minimum, i.e. when the current downward swing started. */
  departT: number;
  /** Start of the current downward swing, once its minimum is confirmed. */
  swingStartT?: number;
}

/** Turns a stream of BodyFrames into discrete musical intents. Feed every frame in time order. */
export class GestureEngine {
  private readonly cfg: GestureConfig;
  private readonly filters;
  private lastT = -Infinity;

  private readonly strikes: Record<Hand, StrikeState>;
  /** Last filtered wrist positions, held briefly through dropouts for intensity. */
  private readonly lastWrist: { l?: { p: Vec2; t: number }; r?: { p: Vec2; t: number } } = {};
  private level?: Level;
  private spread = false;
  private lastPresentT?: number;
  private absent = false;
  private stopped = false;
  private readonly fist: Hold = { fired: false };
  private readonly resume: Hold = { fired: false };
  private readonly pinch: Hold = { fired: false };
  private tilt: Hold & { dir?: -1 | 1 } = { fired: false };
  private nod?: NodState;

  constructor(cfg: Partial<GestureConfig> = {}) {
    this.cfg = { ...DEFAULT_GESTURE_CONFIG, ...cfg };
    this.strikes = { l: this.newStrikeState(), r: this.newStrikeState() };
    this.filters = {
      wristL: new PointFilter(this.cfg),
      wristR: new PointFilter(this.cfg),
      shoulders: new PairFilter(this.cfg),
      hips: new PairFilter(this.cfg),
      nose: new PointFilter(this.cfg),
      ears: new PairFilter(this.cfg),
    };
  }

  update(f: BodyFrame): Intent[] {
    if (f.t <= this.lastT) return [];
    this.lastT = f.t;
    const out: Intent[] = [];
    this.detectPresence(f, out);
    const s = this.smooth(f);
    for (const hand of HANDS) this.detectStrike(hand, s, f, out);
    this.detectIntensity(s, out);
    this.detectSpread(s, out);
    this.detectStopResume(f, out);
    this.detectTihai(f, out);
    this.detectNod(s, out);
    this.detectTilt(s, out);
    return out;
  }

  private smooth(f: BodyFrame): Smoothed {
    const tSec = f.t / 1000;
    const fl = this.filters;
    const nose = fl.nose.update(f.head?.nose, tSec);
    const ears = fl.ears.update(f.head ? { l: f.head.leftEar, r: f.head.rightEar } : undefined, tSec);
    const s: Smoothed = { t: f.t, wrists: {} };
    const l = fl.wristL.update(f.wrists.l, tSec);
    const r = fl.wristR.update(f.wrists.r, tSec);
    if (l) s.wrists.l = l;
    if (r) s.wrists.r = r;
    const shoulders = fl.shoulders.update(f.shoulders, tSec);
    if (shoulders) s.shoulders = shoulders;
    const hips = fl.hips.update(f.hips, tSec);
    if (hips) s.hips = hips;
    if (nose && ears) s.head = { nose, ears };
    return s;
  }

  private detectPresence(f: BodyFrame, out: Intent[]): void {
    if (f.present) {
      this.lastPresentT = f.t;
      if (this.absent) {
        this.absent = false;
        out.push({ type: "presence", present: true, t: f.t });
      }
      return;
    }
    this.lastPresentT ??= f.t;
    if (!this.absent && f.t - this.lastPresentT >= this.cfg.absenceMs) {
      this.absent = true;
      out.push({ type: "presence", present: false, t: f.t });
      if (this.spread) {
        this.spread = false;
        out.push({ type: "spread", on: false, t: f.t });
      }
    }
  }

  private newStrikeState(): StrikeState {
    return { raw: [], tops: [], rawTopY: 0, jump: 0, startT: 0, drift: 0, bottomY: 0, peak: 0, lastStrikeT: -Infinity };
  }

  /**
   * A downward speed spike on the filtered wrist, ended when the speed falls below strikeEndRatio of its peak, at
   * the end frame's time and position. Outliers are rejected with checks that hold at any frame rate:
   * - Start: where the descent began is the highest 5-sample median of raw y within strikeStartWindowMs before
   *   arming, so an upward glitch of one or two frames cannot become the start (its return would read as a strike),
   *   and a slow lowering's own drift stays out. Within strikeRhythmMs of this hand's last strike the raw local high
   *   is used instead: mid-rhythm a one-frame top is real motion (at 20 fps a 5/s rhythm has 4 samples per stroke
   *   and a median would erase it).
   * - Travel: the raw wrist on the end frame must be strikeMinTravel below the start; a one-frame downward spike has
   *   already returned by the end frame (the frame after the filtered peak). Downward drift the hand already had over
   *   strikeDriftWindowMs before the start is subtracted, so a slow lowering plus jitter is not a strike.
   * - Confirmation: if one raw frame-to-frame jump carried at least strikeJumpRatio of the descent (a teleport), the
   *   next frame with a wrist must still be more than strikeSnapBackTolerance below the start; a two-frame outlier
   *   fails this. Real motion spreads its descent over frames, so a fast rebound between rhythmic strikes is not
   *   checked, and a strike caught in one jump at a low frame rate stays down. If the wrist goes missing first
   *   (motion blur), the strike is emitted once strikeConfirmMs has passed. A wrist lost while the motion is still
   *   armed ends it at the last frame that had the wrist.
   */
  private detectStrike(hand: Hand, sm: Smoothed, f: BodyFrame, out: Intent[]): void {
    const s = this.strikes[hand];
    const wrist = sm.wrists[hand];
    const raw = f.wrists[hand];
    this.confirmStrike(s, raw?.y, f.t, out);
    if (!wrist || !raw) {
      // Lost mid-strike (motion blur at the bottom): the last frame with the wrist is the end frame.
      if (s.prev && s.startY !== undefined) this.endStrike(s, hand, s.prev);
      s.raw = [];
      s.tops = [];
      s.prev = undefined;
      s.startY = undefined;
      s.peak = 0;
      return;
    }
    s.raw.push(raw.y);
    if (s.raw.length > 5) s.raw.shift();
    s.tops.push({ t: f.t, y: median(s.raw) });
    while (s.tops[0] && f.t - s.tops[0].t > this.cfg.strikeDriftWindowMs) s.tops.shift();
    const prev = s.prev;
    s.prev = { at: wrist, rawY: raw.y, open: f.hands[hand]?.open ?? 0, t: f.t };
    // Descent shape: restarts where the raw wrist last moved up, keeps accumulating while armed.
    const step = prev ? raw.y - prev.rawY : 0;
    if (step > 0) s.jump = Math.max(s.jump, step);
    else if (s.startY === undefined) {
      s.rawTopY = raw.y;
      s.jump = 0;
    }
    if (!prev) return;

    const down = (wrist.y - prev.at.y) / ((f.t - prev.t) / 1000);
    if (s.startY === undefined) {
      if (down < this.cfg.strikeMinSpeed) return;
      this.armStrike(s, f.t);
      s.bottomY = raw.y;
      s.peak = down;
      return;
    }
    s.bottomY = Math.max(s.bottomY, raw.y);
    if (down > s.peak) {
      s.peak = down;
      return;
    }
    if (down >= s.peak * this.cfg.strikeEndRatio) return;
    this.endStrike(s, hand, s.prev);
  }

  /** Records where the motion that just armed began. */
  private armStrike(s: StrikeState, t: number): void {
    if (t - s.lastStrikeT <= this.cfg.strikeRhythmMs) {
      // Mid-rhythm the rebound top is real motion even when it lasts one frame, which a median would clip.
      s.startY = s.rawTopY;
      s.startT = t;
      s.drift = 0;
      return;
    }
    const recent = s.tops.filter((p) => t - p.t <= this.cfg.strikeStartWindowMs);
    const top = recent.reduce((a, b) => (b.y < a.y ? b : a));
    s.startY = top.y;
    s.startT = top.t;
    const first = s.tops[0]!;
    s.drift = top.t > first.t ? Math.max(0, (top.y - first.y) / ((top.t - first.t) / 1000)) : 0;
  }

  /** Ends the armed motion at `end`, turning it into a pending strike if it travelled far enough. */
  private endStrike(s: StrikeState, hand: Hand, end: NonNullable<StrikeState["prev"]>): void {
    const startY = s.startY ?? 0;
    const peak = s.peak;
    s.startY = undefined;
    s.peak = 0;
    const travel = end.rawY - startY - (s.drift * (end.t - s.startT)) / 1000;
    if (travel < this.cfg.strikeMinTravel) return;
    if (end.t - s.lastStrikeT < this.cfg.strikeCooldownMs) return;
    // A one-jump descent must still be down on the next frame.
    const oneJump = s.jump >= this.cfg.strikeJumpRatio * (s.bottomY - startY);
    s.pending = {
      ...(oneJump ? { snapFrom: startY } : {}),
      intent: {
        type: "strike",
        hand,
        at: { x: end.at.x, y: end.at.y },
        open: end.open > this.cfg.strikeOpenMin,
        strength: Math.min(1, Math.max(0, peak / this.cfg.strikeFullSpeed)),
        t: end.t,
      },
    };
  }

  /** Resolves a pending strike against a later frame's raw wrist y (undefined while the wrist is missing). */
  private confirmStrike(s: StrikeState, y: number | undefined, t: number, out: Intent[]): void {
    const p = s.pending;
    if (!p) return;
    if (y === undefined) {
      if (t - p.intent.t < this.cfg.strikeConfirmMs) return;
    } else if (p.snapFrom !== undefined && y - p.snapFrom <= this.cfg.strikeSnapBackTolerance) {
      s.pending = undefined;
      return;
    }
    s.pending = undefined;
    s.lastStrikeT = p.intent.t;
    out.push(p.intent);
  }

  /**
   * Mean wrist height: 0 below hips, 1 up to mid-torso, 2 up to shoulders, 3 above shoulders. The first level is
   * emitted once as soon as it can be computed (the initial state); after that only changes are emitted. A dropped
   * wrist keeps its last filtered position for wristGraceMs so tracking dropouts do not move the level.
   */
  private detectIntensity(s: Smoothed, out: Intent[]): void {
    const ws: Vec2[] = [];
    for (const hand of HANDS) {
      const w = s.wrists[hand];
      if (w) this.lastWrist[hand] = { p: w, t: s.t };
      const last = this.lastWrist[hand];
      if (last && s.t - last.t <= this.cfg.wristGraceMs) ws.push(last.p);
    }
    if (!s.shoulders || !s.hips || ws.length === 0) return;
    const y = ws.reduce((sum, w) => sum + w.y, 0) / ws.length;
    const shoulderY = mean(s.shoulders.l, s.shoulders.r).y;
    const hipY = mean(s.hips.l, s.hips.r).y;
    const midY = (shoulderY + hipY) / 2;
    // Screen y grows downward, so a higher hand has a smaller y.
    const levelAt = (v: number): Level => (v > hipY ? 0 : v > midY ? 1 : v > shoulderY ? 2 : 3);

    let next = levelAt(y);
    if (this.level !== undefined) {
      // Only cross a boundary once the wrists are past it by the hysteresis margin.
      const h = this.cfg.intensityHysteresis;
      if (next > this.level) next = Math.max(this.level, levelAt(y + h)) as Level;
      else if (next < this.level) next = Math.min(this.level, levelAt(y - h)) as Level;
    }
    if (next === this.level) return;
    this.level = next;
    out.push({ type: "intensity", level: next, t: s.t });
  }

  private detectSpread(s: Smoothed, out: Intent[]): void {
    const { l, r } = s.wrists;
    if (!l || !r || !s.shoulders) return;
    const ratio = dist(l, r) / dist(s.shoulders.l, s.shoulders.r);
    const on = this.spread ? ratio >= this.cfg.spreadOffRatio : ratio > this.cfg.spreadRatio;
    if (on === this.spread) return;
    this.spread = on;
    out.push({ type: "spread", on, t: s.t });
  }

  /** Both fists held stops; after a stop, both hands open and held resumes. */
  private detectStopResume(f: BodyFrame, out: Intent[]): void {
    const { l, r } = f.hands;
    const fists = !!l && !!r && l.open < this.cfg.fistOpenMax && r.open < this.cfg.fistOpenMax;
    const open = !!l && !!r && l.open > this.cfg.resumeOpenMin && r.open > this.cfg.resumeOpenMin;
    if (!this.stopped) {
      if (held(this.fist, fists, f.t, this.cfg.fistHoldMs)) {
        this.stopped = true;
        out.push({ type: "stop", t: f.t });
      }
    } else if (held(this.resume, open, f.t, this.cfg.resumeHoldMs)) {
      this.stopped = false;
      out.push({ type: "resume", t: f.t });
    }
  }

  /**
   * A pinch on either hand, held. Both hands share one hold: it starts when either hand pinches and re-arms only
   * once neither does, so switching hands mid-pinch is one tihai. A fist is not a pinch even when thumb and
   * index touch.
   */
  private detectTihai(f: BodyFrame, out: Intent[]): void {
    const pinching = HANDS.some((h) => {
      const hand = f.hands[h];
      return !!hand && hand.pinch < this.cfg.pinchMax && hand.open >= this.cfg.fistOpenMax;
    });
    if (held(this.pinch, pinching, f.t, this.cfg.pinchHoldMs)) out.push({ type: "tihai", t: f.t });
  }

  /**
   * A nod is the head dipping and coming back up, each swing at least the minimum amplitude, with the time from
   * the start of the dip to the return inside the allowed period.
   */
  private detectNod(s: Smoothed, out: Intent[]): void {
    if (!s.head) {
      this.nod = undefined;
      return;
    }
    const pitch = s.head.nose.y - mean(s.head.ears.l, s.head.ears.r).y;
    const amp = this.cfg.nodMinAmplitude;
    const n = (this.nod ??= { dir: "up", ext: pitch, departT: s.t });

    if (n.dir === "up") {
      // Rising (head coming up): track the minimum and when the head last sat near it.
      if (pitch < n.ext) n.ext = pitch;
      if (pitch <= n.ext + amp / 2) n.departT = s.t;
      if (pitch - n.ext >= amp) {
        n.swingStartT = n.departT;
        n.dir = "down";
        n.ext = pitch;
      }
      return;
    }
    if (pitch > n.ext) n.ext = pitch;
    if (n.ext - pitch < amp) return;
    const period = n.swingStartT === undefined ? Infinity : s.t - n.swingStartT;
    if (period >= this.cfg.nodMinPeriodMs && period <= this.cfg.nodMaxPeriodMs) out.push({ type: "nod", t: s.t });
    n.dir = "up";
    n.ext = pitch;
    n.departT = s.t;
    n.swingStartT = undefined;
  }

  /** Ear line rolled past the threshold and held; dir 1 is toward the user's right (screen right). */
  private detectTilt(s: Smoothed, out: Intent[]): void {
    let dir: -1 | 1 | undefined;
    if (s.head) {
      const { l, r } = s.head.ears;
      if (dist(l, r) >= this.cfg.tiltMinEarDistance) {
        // abs(dx): crossed ears (a mislabeled or turned head) must not read as a 180 degree roll.
        const deg = (Math.atan2(r.y - l.y, Math.abs(r.x - l.x)) * 180) / Math.PI;
        if (Math.abs(deg) > this.cfg.tiltMinDeg) dir = deg > 0 ? 1 : -1;
      }
    }
    if (dir !== this.tilt.dir) this.tilt = { fired: false, dir };
    if (dir !== undefined && held(this.tilt, true, s.t, this.cfg.tiltHoldMs)) out.push({ type: "tilt", dir, t: s.t });
  }
}

/** Median of the values (the upper middle one for an even count, i.e. the lower screen position). */
function median(v: number[]): number {
  const sorted = [...v].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Advances a hold; true exactly once when `active` has lasted `ms`. Releasing re-arms it. */
function held(h: Hold, active: boolean, t: number, ms: number): boolean {
  if (!active) {
    h.since = undefined;
    h.fired = false;
    return false;
  }
  h.since ??= t;
  if (h.fired || t - h.since < ms) return false;
  h.fired = true;
  return true;
}
