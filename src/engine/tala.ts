export type TalaId = "teentaal" | "keherwa" | "dadra";

export interface Tala {
  id: TalaId;
  beats: number;
  vibhags: number[];
  sam: 0;
  khali: number[];
}

export const TALAS: Record<TalaId, Tala> = {
  teentaal: { id: "teentaal", beats: 16, vibhags: [4, 4, 4, 4], sam: 0, khali: [8] },
  keherwa: { id: "keherwa", beats: 8, vibhags: [4, 4], sam: 0, khali: [4] },
  dadra: { id: "dadra", beats: 6, vibhags: [3, 3], sam: 0, khali: [3] },
};

export interface GridPos {
  cycle: number;
  beat: number;
  /** 0-3 within the beat */
  sixteenth: number;
}

const SIXTEENTHS_PER_BEAT = 4;
/** Absorbs float error so a time exactly on a grid line counts as that line. */
const EPS = 1e-9;

/** Duration of one sixteenth in seconds. Every grid function goes through this, so it is the single bpm guard. */
export function sixteenthDur(bpm: number): number {
  if (!Number.isFinite(bpm) || bpm <= 0) throw new RangeError("bpm must be a finite number > 0");
  return 60 / bpm / SIXTEENTHS_PER_BEAT;
}

function indexAt(t: number, startTime: number, bpm: number): number {
  return Math.max(0, Math.floor((t - startTime) / sixteenthDur(bpm) + EPS));
}

export function posAt(t: number, startTime: number, bpm: number, tala: Tala): GridPos {
  const idx = indexAt(t, startTime, bpm);
  const perCycle = tala.beats * SIXTEENTHS_PER_BEAT;
  const inCycle = idx % perCycle;
  return {
    cycle: Math.floor(idx / perCycle),
    beat: Math.floor(inCycle / SIXTEENTHS_PER_BEAT),
    sixteenth: inCycle % SIXTEENTHS_PER_BEAT,
  };
}

/** Time of the first grid line (in sixteenths) strictly after `t` whose index satisfies `onGrid`. */
function nextGridTime(
  t: number,
  startTime: number,
  bpm: number,
  onGrid: (idx: number) => boolean,
): number {
  const d = sixteenthDur(bpm);
  let idx = t < startTime ? 0 : indexAt(t, startTime, bpm) + 1;
  if (t < startTime && onGrid(0)) return startTime;
  while (!onGrid(idx)) idx++;
  return startTime + idx * d;
}

/** Next sixteenth boundary strictly after `t`. */
export function nextSixteenthTime(t: number, startTime: number, bpm: number): number {
  return nextGridTime(t, startTime, bpm, () => true);
}

/** Next vibhag (section) start strictly after `t`. */
export function nextVibhagTime(t: number, startTime: number, bpm: number, tala: Tala): number {
  const starts = new Set<number>();
  let beat = 0;
  for (const len of tala.vibhags) {
    starts.add(beat * SIXTEENTHS_PER_BEAT);
    beat += len;
  }
  const perCycle = tala.beats * SIXTEENTHS_PER_BEAT;
  return nextGridTime(t, startTime, bpm, idx => starts.has(idx % perCycle));
}

/** Next sam (start of cycle) strictly after `t`. */
export function nextSamTime(t: number, startTime: number, bpm: number, tala: Tala): number {
  const perCycle = tala.beats * SIXTEENTHS_PER_BEAT;
  return nextGridTime(t, startTime, bpm, idx => idx % perCycle === 0);
}
