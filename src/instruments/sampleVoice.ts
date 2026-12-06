import { velocityGain, type Voice } from "./voice";

/**
 * A voice that plays one decoded file per stroke. Strokes with no file, or
 * whose file failed to load, are silent; each is reported once on the console.
 */
export function createSampleVoice(id: string, files: Record<string, string>): Voice {
  const buffers = new Map<string, AudioBuffer>();
  const warned = new Set<string>();

  function warnOnce(stroke: string, why: string): void {
    if (warned.has(stroke)) return;
    warned.add(stroke);
    console.warn(`[${id}] stroke "${stroke}" is silent: ${why}`);
  }

  return {
    id,
    async load(ctx) {
      await Promise.all(
        Object.entries(files).map(async ([stroke, url]) => {
          try {
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
            buffers.set(stroke, await ctx.decodeAudioData(await res.arrayBuffer()));
          } catch (err) {
            warnOnce(stroke, `failed to load ${url} (${String(err)})`);
          }
        }),
      );
    },
    play(ctx, out, time, stroke, velocity) {
      const buffer = buffers.get(stroke);
      if (!buffer) {
        warnOnce(stroke, Object.hasOwn(files, stroke) ? "sample not loaded" : "no sample file");
        return;
      }
      const gain = velocityGain(velocity);
      if (gain === 0) return;
      const src = new AudioBufferSourceNode(ctx, { buffer });
      const amp = new GainNode(ctx, { gain });
      src.connect(amp).connect(out);
      src.start(Math.max(time, ctx.currentTime));
    },
  };
}
