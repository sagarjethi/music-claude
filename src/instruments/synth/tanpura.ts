/**
 * Synthesized tanpura drone.
 *
 * Four plucked strings, Pa, Sa, Sa, low Sa, plucked one after another every
 * PLUCK_INTERVAL seconds. Each pluck is a Karplus-Strong string computed in
 * JavaScript, so the drone is sample-accurate and needs no timers: the plucks
 * are rendered once into a buffer whose tail region loops seamlessly, then a
 * waveshaper adds the buzzing upper harmonics of the jawari bridge.
 */

export interface TanpuraVoice {
  start(ctx: BaseAudioContext, out: AudioNode, time: number): void;
  stop(time: number): void;
}

const PLUCK_INTERVAL = 1.2;
const STRINGS = 4;
/** Two full cycles with different excitations, so the loop does not sound mechanical. */
const LOOP_PLUCKS = STRINGS * 2;
const PLUCK_SECONDS = 6;
const T60 = 5;
const PEAK = 0.5;

interface TanpuraString {
  ratio: number;
  pan: number;
  level: number;
}

// Ratios to the key: Pa below middle Sa, middle Sa twice, low Sa (kharaj).
const TUNING: readonly TanpuraString[] = [
  { ratio: 3 / 8, pan: -0.3, level: 0.9 },
  { ratio: 1 / 2, pan: 0.15, level: 0.85 },
  { ratio: 1 / 2, pan: -0.1, level: 0.85 },
  { ratio: 1 / 4, pan: 0.3, level: 1 },
];

function rng(seed: number): () => number {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0xffffffff) * 2 - 1;
  };
}

/** One plucked string: Karplus-Strong with a soft finger excitation. */
function pluck(sampleRate: number, freq: number, seed: number): Float32Array {
  const n = Math.floor(PLUCK_SECONDS * sampleRate);
  const out = new Float32Array(n);
  // The two-point loop filter adds about half a sample of delay.
  const period = Math.max(2, Math.round(sampleRate / freq - 0.5));
  // Loss per trip so the fundamental falls 60 dB in T60 seconds.
  const rho = Math.pow(0.001, 1 / (freq * T60));
  // Weight below 0.5 keeps the upper harmonics alive longer, as the jawari does.
  const stretch = 0.3;
  const random = rng(seed);

  // Finger pad pluck: low-passed noise, plucked about a seventh of the way along.
  const excite = new Float32Array(period);
  let lp = 0;
  for (let i = 0; i < period; i++) {
    lp += 0.35 * (random() - lp);
    excite[i] = lp;
  }
  const pos = Math.max(1, Math.round(period / 7));
  for (let i = 0; i < period; i++) {
    out[i] = (excite[i] ?? 0) - (excite[i - pos] ?? 0);
  }
  for (let i = period; i < n; i++) {
    const a = out[i - period] ?? 0;
    const b = out[i - period - 1] ?? 0;
    out[i] = rho * ((1 - stretch) * a + stretch * b);
  }
  // Soft onset and fade so neither end clicks.
  const attack = Math.floor(0.004 * sampleRate);
  for (let i = 0; i < attack; i++) out[i] = (out[i] ?? 0) * (i / attack);
  const fade = Math.floor(0.5 * sampleRate);
  for (let i = 0; i < fade; i++) {
    const k = n - fade + i;
    out[k] = (out[k] ?? 0) * (1 - i / fade);
  }
  return out;
}

const loops = new Map<string, AudioBuffer>();

/**
 * Stereo buffer of length intro + loop. Plucks recur every PLUCK_INTERVAL
 * forever; because no pluck rings longer than the intro, everything after the
 * intro repeats exactly with period LOOP_PLUCKS * PLUCK_INTERVAL.
 */
function droneBuffer(ctx: BaseAudioContext, keyHz: number): { buffer: AudioBuffer; loopStart: number; loopEnd: number } {
  const sr = ctx.sampleRate;
  const intro = PLUCK_SECONDS;
  const loop = LOOP_PLUCKS * PLUCK_INTERVAL;
  const key = `${sr}:${keyHz}`;
  let buffer = loops.get(key);
  if (!buffer) {
    const length = Math.ceil((intro + loop) * sr);
    const left = new Float32Array(length);
    const right = new Float32Array(length);
    const plucks = Array.from({ length: LOOP_PLUCKS }, (_, k) => {
      const s = TUNING[k % STRINGS] as TanpuraString;
      return pluck(sr, keyHz * s.ratio, 0x9e3779b9 + k * 7919);
    });
    for (let k = 0; k * PLUCK_INTERVAL < intro + loop; k++) {
      const s = TUNING[k % STRINGS] as TanpuraString;
      const wave = plucks[k % LOOP_PLUCKS] as Float32Array;
      const startAt = Math.round(k * PLUCK_INTERVAL * sr);
      // Equal-power pan.
      const angle = ((s.pan + 1) * Math.PI) / 4;
      const gl = Math.cos(angle) * s.level;
      const gr = Math.sin(angle) * s.level;
      for (let i = 0; i < wave.length && startAt + i < length; i++) {
        const v = wave[i] ?? 0;
        left[startAt + i] = (left[startAt + i] ?? 0) + v * gl;
        right[startAt + i] = (right[startAt + i] ?? 0) + v * gr;
      }
    }
    let max = 0;
    for (let i = 0; i < length; i++) max = Math.max(max, Math.abs(left[i] ?? 0), Math.abs(right[i] ?? 0));
    const norm = max > 0 ? PEAK / max : 1;
    buffer = ctx.createBuffer(2, length, sr);
    const l = buffer.getChannelData(0);
    const r = buffer.getChannelData(1);
    for (let i = 0; i < length; i++) {
      l[i] = (left[i] ?? 0) * norm;
      r[i] = (right[i] ?? 0) * norm;
    }
    loops.set(key, buffer);
  }
  return { buffer, loopStart: intro, loopEnd: intro + loop };
}

/** Asymmetric soft saturation: the jawari bridge grazing the string adds odd and even harmonics. */
function jawariCurve(): Float32Array<ArrayBuffer> {
  const n = 2049;
  const curve = new Float32Array(n);
  const drive = 4;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x + 0.6 * x * x) / Math.tanh(drive);
  }
  return curve;
}

export function createTanpuraVoice(keyHz: number): TanpuraVoice {
  let running: { ctx: BaseAudioContext; src: AudioBufferSourceNode; level: GainNode } | null = null;

  function stop(time: number): void {
    if (!running) return;
    const { ctx, src, level } = running;
    const t = Math.max(time, ctx.currentTime);
    level.gain.cancelScheduledValues(t);
    level.gain.setValueAtTime(level.gain.value, t);
    level.gain.setTargetAtTime(0, t, 0.25);
    src.stop(t + 2);
    running = null;
  }

  return {
    start(ctx, out, time) {
      stop(time);
      const t = Math.max(time, ctx.currentTime);
      const { buffer, loopStart, loopEnd } = droneBuffer(ctx, keyHz);
      const src = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopStart, loopEnd });

      // Dry string plus a high-passed buzz branch for the jawari shimmer.
      const level = new GainNode(ctx, { gain: 1 });
      const drive = new GainNode(ctx, { gain: 0.9 });
      const shaper = new WaveShaperNode(ctx, { curve: jawariCurve(), oversample: "2x" });
      const buzzBand = new BiquadFilterNode(ctx, { type: "highpass", frequency: 900, Q: 0.7 });
      const buzz = new GainNode(ctx, { gain: 0.3 });
      const soften = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 7000, Q: 0.5 });
      src.connect(level);
      src.connect(drive).connect(shaper).connect(buzzBand).connect(buzz).connect(level);
      level.connect(soften).connect(out);

      src.start(t);
      running = { ctx, src, level };
    },
    stop,
  };
}
