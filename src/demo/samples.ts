/** Real instrument recordings from public/samples/. Anything that fails to load is simply absent, so callers fall back to synthesis. */

export type SampleBank = Map<string, AudioBuffer>;

export async function loadSamples(ctx: BaseAudioContext, files: Record<string, string>): Promise<SampleBank> {
  const bank: SampleBank = new Map();
  await Promise.all(
    Object.entries(files).map(async ([key, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        bank.set(key, await ctx.decodeAudioData(await res.arrayBuffer()));
      } catch {
        // Missing or undecodable: the synthesized voice covers it.
      }
    }),
  );
  return bank;
}

/** Who asked for a note: the player's own hand, or a backing part (theka, auto melody). */
export type Source = "player" | "backing";

export interface PlayOptions {
  rate?: number;
  maxDur?: number;
  /**
   * Choke group, e.g. "dayan", "baya", "melody". Like a hand on a real drum, a new note damps the note
   * still ringing in its group, so strokes never pile up into a wash.
   */
  group?: string;
  source?: Source;
  /** Pitch bend: playback rate glides from `rate` to `rateTo` over `glideS` seconds (the baya's palm-pressed "ghe"). */
  rateTo?: number;
  glideS?: number;
  /** Lowpass cutoff in Hz (see strikeTone). Omit for the recording as it is. */
  cutoff?: number;
}

interface Note { src: AudioBufferSourceNode; amp: GainNode; t: number; end: number; source: Source }

const CHOKE_S = 0.025;
/** A backing stroke this close after a player stroke on the same drum is dropped: the player owns that moment. */
const PLAYER_OWNS_S = 0.12;

export class SamplePlayer {
  private readonly groups = new Map<string, Note[]>();

  constructor(private readonly ctx: BaseAudioContext, private readonly bank: SampleBank) {}

  has(key: string): boolean {
    return this.bank.has(key);
  }

  /** Plays `key` at `time`. Returns false if the bank lacks it (the caller then synthesizes). */
  play(out: AudioNode, key: string, time: number, gain: number, opts: PlayOptions = {}): boolean {
    const buffer = this.bank.get(key);
    if (!buffer) return false;
    const t = Math.max(time, this.ctx.currentTime);
    const source = opts.source ?? "player";
    const rate = opts.rate ?? 1;
    const end = t + Math.min(opts.maxDur ?? Infinity, buffer.duration / rate);

    if (opts.group) {
      const notes = (this.groups.get(opts.group) ?? []).filter((n) => n.end > this.ctx.currentTime);
      if (source === "backing" && notes.some((n) => n.source === "player" && t - n.t < PLAYER_OWNS_S && t >= n.t - PLAYER_OWNS_S)) {
        this.groups.set(opts.group, notes);
        return true;
      }
      for (const n of notes) {
        if (n.t >= t - 0.001) {
          // Scheduled for later than this note: a player stroke cancels pending backing; otherwise it is choked at its own start.
          if (source === "player" && n.source === "backing") this.cancel(n);
          else this.choke(n, n.t);
        } else {
          this.choke(n, t);
        }
      }
      this.groups.set(opts.group, notes.filter((n) => n.end > t));
    }

    const src = new AudioBufferSourceNode(this.ctx, { buffer, playbackRate: rate });
    const amp = new GainNode(this.ctx, { gain });
    if (opts.cutoff !== undefined && opts.cutoff < 16_000) {
      src.connect(new BiquadFilterNode(this.ctx, { type: "lowpass", frequency: opts.cutoff, Q: 0.5 })).connect(amp).connect(out);
    } else src.connect(amp).connect(out);
    if (opts.rateTo !== undefined) {
      src.playbackRate.setValueAtTime(rate, t);
      src.playbackRate.exponentialRampToValueAtTime(opts.rateTo, t + (opts.glideS ?? 0.3));
    }
    src.start(t);
    if (opts.maxDur !== undefined) {
      amp.gain.setValueAtTime(gain, t + opts.maxDur * 0.8);
      amp.gain.exponentialRampToValueAtTime(0.0001, t + opts.maxDur);
      src.stop(t + opts.maxDur + 0.05);
    }
    if (opts.group) this.groups.get(opts.group)!.push({ src, amp, t, end, source });
    return true;
  }

  /** Silences every note of `group` that starts at or after `from` (used when a new phrase replaces an old one). */
  cancelFrom(group: string, from: number): void {
    for (const n of this.groups.get(group) ?? []) if (n.t >= from - 0.001) this.cancel(n);
  }

  private choke(n: Note, at: number): void {
    n.amp.gain.cancelScheduledValues(at);
    n.amp.gain.setTargetAtTime(0, at, CHOKE_S / 3);
    try { n.src.stop(at + CHOKE_S * 4); } catch { /* already stopped */ }
    n.end = Math.min(n.end, at + CHOKE_S * 4);
  }

  private cancel(n: Note): void {
    n.amp.gain.cancelScheduledValues(0);
    n.amp.gain.value = 0;
    try { n.src.stop(); } catch { /* already stopped */ }
    n.end = 0;
  }
}
