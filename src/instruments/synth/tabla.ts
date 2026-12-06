import { velocityGain, type Voice } from "../voice";
import { noiseBuffer } from "./noise";

/**
 * Synthesized tabla.
 *
 * Dayan (right drum): the syahi loads the membrane so its first modes sit near
 * ratios 1, 2, 3, 4, 5 of the tuned key. Each stroke excites those partials with
 * its own balance and decay, plus a short strike transient. Higher partials die
 * faster than lower ones, and the pitch settles from slightly sharp as the
 * membrane relaxes after the strike.
 *
 * Baya (left drum): ge is a low sine whose pitch rises as the heel of the hand
 * presses the skin; ke is a closed, damped thump.
 */

const RATIOS = [1, 2, 3, 4, 5] as const;
// Decay times are T60: the time to fall 60 dB.
const SILENT = 0.001;
// Output gain staging: a full-velocity Dha (na + ge together) peaks near 0.4,
// below the mixer limiter's -6 dB threshold, so single strokes pass untouched
// and only stacked strokes are limited.
const HEADROOM = 0.45;

interface DayanStroke {
  /** Relative amplitude of partials 1..5. */
  partials: readonly number[];
  /** Time in seconds for the lowest partial to fall to silence. */
  decay: number;
  /** Overall level of the pitched ring. */
  ring: number;
  /** Strike transient: bandpass centre, Q, length in seconds, level. */
  click: { freq: number; q: number; len: number; level: number };
}

const DAYAN: Record<string, DayanStroke> = {
  // Rim stroke with the ring finger resting on the syahi: the fundamental is
  // damped, harmonics 2 to 4 carry a bright, metallic ring.
  na: {
    partials: [0.3, 1, 0.75, 0.5, 0.3],
    decay: 0.6,
    ring: 0.55,
    click: { freq: 3200, q: 1.2, len: 0.012, level: 0.35 },
  },
  // Index finger on the maidan with the syahi free: rounder, longer ring with a
  // strong fundamental.
  tin: {
    partials: [0.8, 1, 0.45, 0.25, 0.12],
    decay: 0.9,
    ring: 0.55,
    click: { freq: 2400, q: 1, len: 0.01, level: 0.22 },
  },
  // Index finger on the syahi, everything open: mostly fundamental, boomy.
  tun: {
    partials: [1, 0.3, 0.12, 0.06, 0.03],
    decay: 1.0,
    ring: 0.6,
    click: { freq: 1500, q: 0.8, len: 0.012, level: 0.18 },
  },
  // Flat fingers slapped onto the syahi and held: almost no ring, all noise.
  te: {
    partials: [1, 0.6, 0.35, 0.2, 0.1],
    decay: 0.08,
    ring: 0.25,
    click: { freq: 1800, q: 0.7, len: 0.06, level: 0.9 },
  },
};

/** A gain that rises in 2 ms to `level` then falls exponentially to silence over `decay`. */
function envelope(ctx: BaseAudioContext, out: AudioNode, t: number, level: number, decay: number, attack = 0.002): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(Math.max(level * HEADROOM, SILENT), t + attack);
  gain.gain.exponentialRampToValueAtTime(SILENT, t + attack + decay);
  gain.gain.setValueAtTime(0, t + attack + decay);
  gain.connect(out);
  return gain;
}

function noiseBurst(
  ctx: BaseAudioContext,
  out: AudioNode,
  t: number,
  type: BiquadFilterType,
  freq: number,
  q: number,
  len: number,
  level: number,
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const env = envelope(ctx, out, t, level, len, 0.001);
  src.connect(filter).connect(env);
  // Start each burst at a different point in the noise so repeated strokes are
  // not identical, but derive it from the strike time so renders are reproducible.
  src.start(t, noiseOffset(t, freq), len + 0.01);
}

/** A deterministic offset in [0, 0.5) s into the shared noise buffer. */
function noiseOffset(t: number, freq: number): number {
  const x = Math.sin(t * 12.9898 + freq * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 0.5;
}

function partial(
  ctx: BaseAudioContext,
  out: AudioNode,
  t: number,
  freq: number,
  level: number,
  decay: number,
  bend: number,
): void {
  const osc = ctx.createOscillator();
  osc.type = "sine";
  // The struck membrane starts slightly sharp and settles in about 40 ms.
  osc.frequency.setValueAtTime(freq * (1 + bend), t);
  osc.frequency.exponentialRampToValueAtTime(freq, t + 0.04);
  const env = envelope(ctx, out, t, level, decay);
  osc.connect(env);
  osc.start(t);
  osc.stop(t + decay + 0.05);
}

function playDayan(ctx: BaseAudioContext, out: AudioNode, t: number, keyHz: number, s: DayanStroke, vel: number): void {
  const total = s.partials.reduce((a, b) => a + b, 0);
  // Harder strikes are louder and brighter, and bend further.
  const bright = 0.6 + 0.4 * vel;
  const bend = 0.008 + 0.012 * vel;
  RATIOS.forEach((ratio, i) => {
    const amp = s.partials[i] ?? 0;
    const tilt = Math.pow(bright, i);
    const level = (s.ring * vel * amp * tilt) / total;
    // Partial k decays faster than partial 1.
    const decay = s.decay / (1 + 0.35 * i);
    partial(ctx, out, t, keyHz * ratio, level, decay, bend);
  });
  // A faint truly inharmonic membrane mode the syahi does not tame.
  partial(ctx, out, t, keyHz * 2.73, (0.04 * vel * s.ring) / 0.55, Math.min(s.decay, 0.15), bend);
  noiseBurst(ctx, out, t, "bandpass", s.click.freq, s.click.q, s.click.len, s.click.level * vel);
}

function playGe(ctx: BaseAudioContext, out: AudioNode, t: number, vel: number): void {
  const base = 90;
  const glide = 0.3;
  const decay = 0.8;
  // Fundamental plus two harmonics so the pitch glide reads on small speakers
  // that cannot reproduce 90 Hz.
  const harmonics: readonly [number, number][] = [
    [1, 0.5],
    [2, 0.17],
    [3, 0.07],
  ];
  for (const [n, amp] of harmonics) {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(base * n, t);
    osc.frequency.exponentialRampToValueAtTime(base * n * 1.15, t + glide);
    const env = envelope(ctx, out, t, amp * vel, decay / n, 0.004);
    osc.connect(env);
    osc.start(t);
    osc.stop(t + decay + 0.05);
  }
  // Soft palm thump at the strike.
  noiseBurst(ctx, out, t, "lowpass", 500, 0.7, 0.03, 0.25 * vel);
}

function playKe(ctx: BaseAudioContext, out: AudioNode, t: number, vel: number): void {
  const len = 0.06;
  noiseBurst(ctx, out, t, "lowpass", 700, 1, len, 0.7 * vel);
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(140, t);
  osc.frequency.exponentialRampToValueAtTime(80, t + len);
  const env = envelope(ctx, out, t, 0.45 * vel, len, 0.001);
  osc.connect(env);
  osc.start(t);
  osc.stop(t + len + 0.05);
}

export function createTablaVoice(keyHz: number): Voice {
  return {
    id: "tabla",
    play(ctx, out, time, stroke, velocity) {
      const v = velocityGain(velocity);
      if (v === 0) return;
      const t = Math.max(time, ctx.currentTime);
      const dayan = DAYAN[stroke];
      if (dayan) playDayan(ctx, out, t, keyHz, dayan, v);
      else if (stroke === "ge") playGe(ctx, out, t, v);
      else if (stroke === "ke") playKe(ctx, out, t, v);
    },
  };
}
