/**
 * Every gesture threshold. Positions are normalized mirrored screen units (0-1), speeds are screen units
 * per second and durations are milliseconds (BodyFrame.t is in ms).
 */
export interface GestureConfig {
  /** One-euro filter applied to every tracked point before detection. */
  filterMinCutoff: number;
  filterBeta: number;
  filterDCutoff: number;
  /**
   * Reference pixels per screen unit the filter works in: points are multiplied by this before filtering and
   * divided after, so minCutoff/beta/dCutoff are in reference-pixel units while every detection threshold stays
   * in normalized screen units. One-euro's beta is tuned for pixel speeds; applied directly to 0-1 coordinates,
   * beta 0.02 barely raises the 1 Hz cutoff and a real strike (raw peak ~3.5/s) is smoothed to ~1.1/s, below
   * the strike threshold, with ~150 ms of lag. At 1000 the same strike peaks at ~2.75/s. Controller ruling.
   */
  filterUnitsPerScreen: number;

  /**
   * Minimum filtered downward wrist speed (screen heights/s) that arms a strike. 1.4 rather than the original 1.6:
   * at 15-20 fps the samples can miss the peak (a 0.15-in-100 ms strike reads 1.5/s at 20 fps), and the
   * median-anchored travel check and the confirmation reject outliers instead. Controller ruling.
   */
  strikeMinSpeed: number;
  /**
   * Downward travel (screen heights) from where the descent began (the highest 5-sample median of raw y within
   * strikeStartWindowMs before arming) to the raw wrist on the end frame. 0.08 rather than 0.06:
   * +/-0.03 tracking jitter alone spans 0.06, and every genuine strike tested travels 0.15 or more. The short window
   * keeps a slow lowering's own drift out of the travel.
   */
  strikeMinTravel: number;
  strikeStartWindowMs: number;
  /** Travel excludes the downward drift the 5-sample median already had over this long before the descent began. */
  strikeDriftWindowMs: number;
  /**
   * A descent where one raw frame-to-frame jump carries at least strikeJumpRatio of it is confirmed on the next frame
   * with a wrist, and dropped if the raw wrist is back within strikeSnapBackTolerance of where it began.
   */
  strikeJumpRatio: number;
  strikeSnapBackTolerance: number;
  /** A strike whose wrist is missing after its end frame is emitted once this long has passed. */
  strikeConfirmMs: number;
  /** Within this long after a strike, the next descent starts at the raw local high rather than the median one. */
  strikeRhythmMs: number;
  /** The strike fires when downward speed falls below this fraction of its peak. */
  strikeEndRatio: number;
  /** Peak speed that maps to strength 1. */
  strikeFullSpeed: number;
  /** Hand openness above which a strike is an open-hand strike. */
  strikeOpenMin: number;
  strikeCooldownMs: number;

  /** Distance a wrist must pass an intensity boundary by before the level changes. */
  intensityHysteresis: number;

  /** Wrist distance over shoulder width that turns spread on. */
  spreadRatio: number;
  /** Wrist distance over shoulder width below which spread turns off again. */
  spreadOffRatio: number;

  /** How long intensity keeps using a dropped wrist's last filtered position before using the other wrist alone. */
  wristGraceMs: number;

  /** Pinch (thumb-index / palm) below this, held, triggers a tihai. */
  pinchMax: number;
  pinchHoldMs: number;

  /** Hand openness below this is a fist. */
  fistOpenMax: number;
  fistHoldMs: number;
  /** Hand openness above this, both hands, held, resumes after a stop. */
  resumeOpenMin: number;
  resumeHoldMs: number;

  /** No person for this long reports presence false. */
  absenceMs: number;

  nodMinAmplitude: number;
  nodMinPeriodMs: number;
  nodMaxPeriodMs: number;

  tiltMinDeg: number;
  /** Ears closer than this (head turned side-on or lost) give no usable roll angle. */
  tiltMinEarDistance: number;
  tiltHoldMs: number;
}

export const DEFAULT_GESTURE_CONFIG: GestureConfig = {
  filterMinCutoff: 1.0,
  filterBeta: 0.02,
  filterDCutoff: 1.0,
  filterUnitsPerScreen: 1000,

  strikeMinSpeed: 1.4,
  strikeMinTravel: 0.08,
  strikeStartWindowMs: 60,
  strikeDriftWindowMs: 300,
  strikeConfirmMs: 60,
  strikeJumpRatio: 0.7,
  strikeSnapBackTolerance: 0.02,
  strikeRhythmMs: 500,
  strikeEndRatio: 0.3,
  strikeFullSpeed: 4,
  strikeOpenMin: 0.5,
  strikeCooldownMs: 120,

  intensityHysteresis: 0.05,

  spreadRatio: 2.2,
  spreadOffRatio: 2.0,

  wristGraceMs: 500,

  pinchMax: 0.25,
  pinchHoldMs: 300,

  fistOpenMax: 0.3,
  fistHoldMs: 1000,
  resumeOpenMin: 0.7,
  resumeHoldMs: 300,

  absenceMs: 2000,

  nodMinAmplitude: 0.015,
  nodMinPeriodMs: 250,
  nodMaxPeriodMs: 900,

  tiltMinDeg: 12,
  tiltMinEarDistance: 0.02,
  tiltHoldMs: 400,
};
