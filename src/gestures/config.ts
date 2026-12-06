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
   * Reference pixels per screen unit the filter works in. One-euro's beta is tuned for pixel speeds; applied
   * to 0-1 coordinates, beta 0.02 barely raises the cutoff and a real strike is smoothed below the strike
   * threshold with ~150 ms of lag.
   */
  filterUnitsPerScreen: number;

  /** Minimum peak downward wrist speed (screen heights/s) for a strike. */
  strikeMinSpeed: number;
  /** The strike fires when downward speed falls below this fraction of its peak. */
  strikeEndRatio: number;
  /** Peak speed that maps to strength 1. */
  strikeFullSpeed: number;
  /** Hand openness above which a strike is an open-hand strike. */
  strikeOpenMin: number;
  strikeCooldownMs: number;

  /** Distance a wrist must pass an intensity boundary by before the level changes. */
  intensityHysteresis: number;

  /** Wrist distance over shoulder width that counts as arms spread. */
  spreadRatio: number;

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
  tiltHoldMs: number;
}

export const DEFAULT_GESTURE_CONFIG: GestureConfig = {
  filterMinCutoff: 1.0,
  filterBeta: 0.02,
  filterDCutoff: 1.0,
  filterUnitsPerScreen: 1000,

  strikeMinSpeed: 1.6,
  strikeEndRatio: 0.3,
  strikeFullSpeed: 4,
  strikeOpenMin: 0.5,
  strikeCooldownMs: 120,

  intensityHysteresis: 0.05,

  spreadRatio: 2.2,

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
  tiltHoldMs: 400,
};
