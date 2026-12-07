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

/** One raw (unfiltered) wrist observation. */
interface WristSample {
  t: number;
  at: Vec2;
  open: number;
}

/** A fast downward run of the wrist, as indexes into the sample history. */
interface Descent {
  /** The sample before the first fast step. */
  from: number;
  /** The last sample of the run, once it has ended; evidence for its bottom may still be arriving. */
  end?: number;
  /** Fastest frame-to-frame downward speed. */
  peak: number;
  /** Downward speed the wrist already had before the run (screen heights/s, never negative). */
  drift: number;
}

/**
 * Strike detection for one hand, on the raw wrist. (Smoothing first would erase a fast rhythm: at 20 fps a stroke of
 * a 5 per second rhythm is 4 samples.)
 *
 * A strike is a descent, a run of frames that starts with a frame-to-frame step of strikeMinSpeed or more and ends
 * when the speed falls below strikeEndRatio of its peak, whose top and bottom are both backed by enough frames.
 * Tracking outliers last a frame or two whatever the frame rate, so evidence is counted in frames while every motion
 * threshold is in screen units and seconds:
 * - Top: `need` consecutive frames at least strikeMinTravel above the end frame. An upward outlier of fewer frames
 *   cannot be the top. Older frames must be higher still by whatever the wrist was already drifting down, so a slow
 *   lowering plus jitter has no top.
 * - Bottom: `need` frames, from the descent on, more than half of strikeMinTravel below the lowest of those top
 *   frames. A downward outlier of fewer frames comes back first and is dropped. One frame fewer is enough for a
 *   descent of more than one step: the wrist was seen on its way down, it did not jump.
 *
 * `need` is 3, so outliers of up to two frames never strike. It drops to 2 once a rhythm is established, meaning the
 * two descents before this one had 2-frame evidence and each followed within strikeRhythmMs: at 20-24 fps the top and
 * bottom of a fast rhythm last two frames, which seen alone is a two-frame outlier. The rhythm is read off the
 * descents, not off the emitted strikes, so it is picked up again after a miss or a tracking dropout.
 *
 * The strike carries the time and raw position of the descent's end frame. It is emitted on the next frame, or up to
 * two frames later when the descent was a single jump.
 */
class HandStrikes {
  /** Recent samples: strikeDriftWindowMs of them while idle, everything since then while a descent is open. */
  private hist: WristSample[] = [];
  private descent?: Descent;
  /** End times of the last two descents that had 2-frame evidence, older first. */
  private pulses: [number, number] = [-Infinity, -Infinity];
  private lastStrikeT = -Infinity;

  constructor(
    private readonly hand: Hand,
    private readonly cfg: GestureConfig,
  ) {}

  update(t: number, at: Vec2 | undefined, open: number, out: Intent[]): void {
    const { hist, cfg } = this;
    const prev = hist.at(-1);
    if (!at) {
      // A short gap is a dropped frame. After strikeConfirmMs the hand is lost (motion blur at the bottom of a
      // strike): a descent ends at the last frame that had the wrist and is judged on its top alone, and the history
      // is cleared so that a wrist reappearing elsewhere is never read as motion.
      if (!prev || t - prev.t < cfg.strikeConfirmMs) return;
      if (this.descent) {
        this.descent.end ??= hist.length - 1;
        this.resolve(this.descent, true, out);
      }
      this.hist = [];
      this.descent = undefined;
      return;
    }
    hist.push({ t, at, open });
    if (!prev) return;
    const speed = (at.y - prev.at.y) / ((t - prev.t) / 1000);
    const d = this.descent;
    if (!d) {
      if (speed >= cfg.strikeMinSpeed) this.descent = this.begin(speed);
    } else if (d.end === undefined) {
      if (speed >= d.peak * cfg.strikeEndRatio) d.peak = Math.max(d.peak, speed);
      else d.end = hist.length - 2;
    }
    if (d?.end !== undefined) this.resolve(d, false, out);
    if (!this.descent) while (hist[0] && t - hist[0].t > cfg.strikeDriftWindowMs) hist.shift();
  }

  /** Opens a descent on a fast step from the previous sample. */
  private begin(peak: number): Descent {
    const from = this.hist.length - 2;
    const first = this.hist[0]!;
    const start = this.hist[from]!;
    const drift = from > 0 ? Math.max(0, (start.at.y - first.at.y) / ((start.t - first.t) / 1000)) : 0;
    return { from, peak, drift };
  }

  /** Emits or drops an ended descent once its evidence is in; `lost` means no more frames are coming. */
  private resolve(d: Descent, lost: boolean, out: Intent[]): void {
    const end = this.hist[d.end!]!;
    const [before, last] = this.pulses;
    const rhythm = end.t - last <= this.cfg.strikeRhythmMs && last - before <= this.cfg.strikeRhythmMs;
    const strict = this.evidence(d, 3, lost);
    const loose = strict || this.evidence(d, 2, lost);
    const strike = strict || (loose && rhythm);
    if (!strike && (strict === undefined || loose === undefined)) return;
    this.descent = undefined;
    if (loose) this.pulses = [last, end.t];
    if (!strike || end.t - this.lastStrikeT < this.cfg.strikeCooldownMs) return;
    this.lastStrikeT = end.t;
    out.push({
      type: "strike",
      hand: this.hand,
      at: { x: end.at.x, y: end.at.y },
      open: end.open > this.cfg.strikeOpenMin,
      strength: Math.min(1, d.peak / this.cfg.strikeFullSpeed),
      t: end.t,
    });
  }

  /** Whether `need` frames back both the top and the bottom of an ended descent; undefined while frames may still come. */
  private evidence(d: Descent, need: 2 | 3, lost: boolean): boolean | undefined {
    const { hist } = this;
    const endIndex = d.end!;
    const end = hist[endIndex]!;
    const travel = this.cfg.strikeMinTravel;
    const isHigh = (s: WristSample) => end.at.y - s.at.y >= travel + (d.drift * (end.t - s.t)) / 1000;
    // The top is the nearest run of high frames; the lower part of the descent is skipped to reach it.
    let i = endIndex - 1;
    while (i >= d.from && !isHigh(hist[i]!)) i--;
    let top = -Infinity;
    for (let n = 0; n < need; n++, i--) {
      const s = hist[i];
      if (!s || !isHigh(s)) return false;
      top = Math.max(top, s.at.y);
    }
    if (lost) return true;
    const isDown = (s: WristSample) => s.at.y - top > travel / 2;
    let down = 0;
    for (let k = d.from + 1; k < hist.length; k++) if (isDown(hist[k]!)) down++;
    const stepped = endIndex - d.from > 1;
    if (down >= (stepped ? need - 1 : need)) return true;
    // Back up at the top before enough frames were down: an outlier, or a bounce too short to tell from one.
    return hist.length - 1 > endIndex && !isDown(hist.at(-1)!) ? false : undefined;
  }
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

  private readonly strikes: Record<Hand, HandStrikes>;
  /** Last filtered wrist positions, held briefly through dropouts for intensity. */
  private readonly lastWrist: { l?: { p: Vec2; t: number }; r?: { p: Vec2; t: number } } = {};
  private level?: Level;
  private spread = false;
  private lastPresentT = -Infinity;
  /** Nobody is there until the first frame with a person, which therefore reports presence. */
  private absent = true;
  private stopped = false;
  private readonly fist: Hold = { fired: false };
  private readonly resume: Hold = { fired: false };
  private readonly pinch: Hold = { fired: false };
  private tilt: Hold & { dir?: -1 | 1 } = { fired: false };
  private nod?: NodState;

  constructor(cfg: Partial<GestureConfig> = {}) {
    this.cfg = { ...DEFAULT_GESTURE_CONFIG, ...cfg };
    this.strikes = { l: new HandStrikes("l", this.cfg), r: new HandStrikes("r", this.cfg) };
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
    for (const hand of HANDS) this.strikes[hand].update(f.t, f.wrists[hand], f.hands[hand]?.open ?? 0, out);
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
    if (!this.absent && f.t - this.lastPresentT >= this.cfg.absenceMs) {
      this.absent = true;
      out.push({ type: "presence", present: false, t: f.t });
      if (this.spread) {
        this.spread = false;
        out.push({ type: "spread", on: false, t: f.t });
      }
    }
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
