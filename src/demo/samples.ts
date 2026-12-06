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

/** Plays a buffer at `time`; `rate` above 1 raises the pitch. Returns false if the bank lacks `key`. */
export function playSample(ctx: BaseAudioContext, out: AudioNode, bank: SampleBank, key: string, time: number, gain: number, rate = 1, maxDur?: number): boolean {
  const buffer = bank.get(key);
  if (!buffer) return false;
  const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate });
  const amp = new GainNode(ctx, { gain });
  src.connect(amp).connect(out);
  const t = Math.max(time, ctx.currentTime);
  src.start(t);
  if (maxDur !== undefined) {
    amp.gain.setValueAtTime(gain, t + maxDur * 0.8);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + maxDur);
    src.stop(t + maxDur + 0.05);
  }
  return true;
}
