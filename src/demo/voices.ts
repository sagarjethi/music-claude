/** Demo-only voices for the extra instruments: dhol, manjira and shehnai. */
import { noiseBuffer } from "../instruments/synth/noise";

function env(ctx: BaseAudioContext, t: number, peak: number, decay: number, attack = 0.002): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
}

function noise(ctx: BaseAudioContext, t: number, dur: number): AudioBufferSourceNode {
  const n = ctx.createBufferSource();
  n.buffer = noiseBuffer(ctx);
  n.start(t);
  n.stop(t + dur);
  return n;
}

/** Dhol: deep pitch-dropping bass head (dagga) and a bright slap on the treble head (tilli). */
export function playDhol(ctx: BaseAudioContext, out: AudioNode, t: number, head: "bass" | "treble", vel: number): void {
  if (head === "bass") {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.35);
    const e = env(ctx, t, 0.9 * vel, 0.75);
    o.connect(e).connect(out);
    o.start(t); o.stop(t + 0.9);
    const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 380 });
    noise(ctx, t, 0.1).connect(lp).connect(env(ctx, t, 0.6 * vel, 0.07)).connect(out);
  } else {
    const bp = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 2600, Q: 0.9 });
    noise(ctx, t, 0.15).connect(bp).connect(env(ctx, t, 0.9 * vel, 0.09)).connect(out);
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(560, t);
    o.frequency.exponentialRampToValueAtTime(470, t + 0.12);
    o.connect(env(ctx, t, 0.35 * vel, 0.16)).connect(out);
    o.start(t); o.stop(t + 0.25);
  }
}

const MANJIRA_PARTIALS = [2093, 2741, 3517, 4390, 5274, 6627];

/** Manjira: small brass hand cymbals, a long shimmering "ching". */
export function playManjira(ctx: BaseAudioContext, out: AudioNode, t: number, vel: number): void {
  for (const f of MANJIRA_PARTIALS) {
    const o = ctx.createOscillator();
    o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.004);
    o.connect(env(ctx, t, 0.07 * vel, 1.2 + Math.random() * 0.8)).connect(out);
    o.start(t); o.stop(t + 2.2);
  }
  const hp = new BiquadFilterNode(ctx, { type: "highpass", frequency: 6000 });
  noise(ctx, t, 0.08).connect(hp).connect(env(ctx, t, 0.3 * vel, 0.05)).connect(out);
}

/** Bhupali scale degrees (Sa Re Ga Pa Dha) as ratios of Sa. */
export const BHUPALI = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2];
const PHRASES = [[0, 1, 2, 3], [5, 4, 3, 2], [2, 3, 4, 5], [3, 2, 1, 0]];
let phrase = 0;

/** The next four-note Bhupali phrase, as scale degrees into BHUPALI. Phrases rotate so repeats sound composed, not looped. */
export function nextPhrase(): number[] {
  return PHRASES[phrase++ % PHRASES.length]!;
}

/** Shehnai: a reedy double-reed tone with vibrato, playing a short Bhupali phrase. */
export function playShehnaiPhrase(ctx: BaseAudioContext, out: AudioNode, t: number, saHz: number, step: number): void {
  const notes = nextPhrase();
  notes.forEach((deg, i) => {
    const start = t + i * step;
    const f = saHz * (BHUPALI[deg] ?? 1);
    const bp = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 1500, Q: 1.6 });
    const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 3800 });
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(0.22, start + 0.04);
    g.gain.setValueAtTime(0.2, start + step * 0.85);
    g.gain.exponentialRampToValueAtTime(0.0001, start + step * 1.25);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.5;
    const vibAmt = ctx.createGain();
    vibAmt.gain.value = f * 0.006;
    vib.connect(vibAmt);
    for (const [type, detune] of [["sawtooth", -6], ["square", 5]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = detune;
      vibAmt.connect(o.frequency);
      o.connect(bp);
      o.start(start); o.stop(start + step * 1.3);
    }
    vib.start(start); vib.stop(start + step * 1.3);
    bp.connect(lp).connect(g).connect(out);
  });
}
