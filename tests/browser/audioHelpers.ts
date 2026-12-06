/** Largest absolute sample value in [fromSec, toSec). */
export function peak(data: Float32Array, fromSec: number, toSec: number, sampleRate = 44100): number {
  const from = Math.max(0, Math.floor(fromSec * sampleRate));
  const to = Math.min(data.length, Math.floor(toSec * sampleRate));
  let max = 0;
  for (let i = from; i < to; i++) {
    const v = Math.abs(data[i] ?? 0);
    if (v > max) max = v;
  }
  return max;
}

/** Pitch estimate in Hz from upward zero crossings in [fromSec, toSec). */
export function zeroCrossingHz(data: Float32Array, fromSec: number, toSec: number, sampleRate = 44100): number {
  const from = Math.max(1, Math.floor(fromSec * sampleRate));
  const to = Math.min(data.length, Math.floor(toSec * sampleRate));
  let first = -1;
  let last = -1;
  let count = 0;
  for (let i = from; i < to; i++) {
    if ((data[i - 1] ?? 0) < 0 && (data[i] ?? 0) >= 0) {
      if (first < 0) first = i;
      else count++;
      last = i;
    }
  }
  return count > 0 ? (count * sampleRate) / (last - first) : 0;
}

/**
 * Pitch estimate in Hz by autocorrelation over [fromSec, toSec), searching
 * minHz..maxHz. Takes the shortest lag within 5% of the best correlation, so a
 * rich harmonic tone is not mistaken for its lower octave.
 */
export function autocorrelationHz(
  data: Float32Array,
  fromSec: number,
  toSec: number,
  minHz: number,
  maxHz: number,
  sampleRate = 44100,
): number {
  const from = Math.floor(fromSec * sampleRate);
  const to = Math.min(data.length, Math.floor(toSec * sampleRate));
  const minLag = Math.floor(sampleRate / maxHz);
  const maxLag = Math.ceil(sampleRate / minHz);
  const scores: number[] = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    let ea = 0;
    let eb = 0;
    for (let i = from; i + lag < to; i++) {
      const a = data[i] ?? 0;
      const b = data[i + lag] ?? 0;
      num += a * b;
      ea += a * a;
      eb += b * b;
    }
    scores.push(ea > 0 && eb > 0 ? num / Math.sqrt(ea * eb) : 0);
  }
  const best = Math.max(...scores);
  // First local maximum near the best score.
  for (let k = 1; k < scores.length - 1; k++) {
    const s = scores[k] ?? 0;
    if (s >= 0.95 * best && s >= (scores[k - 1] ?? 0) && s >= (scores[k + 1] ?? 0)) return sampleRate / (minLag + k);
  }
  return sampleRate / (minLag + scores.indexOf(best));
}
