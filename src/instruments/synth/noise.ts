const cache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** One second of white noise per context, shared by every voice. */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buf = cache.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let seed = 0x2545f491;
    for (let i = 0; i < d.length; i++) {
      // xorshift32: deterministic so offline renders are reproducible
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      d[i] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
    }
    cache.set(ctx, buf);
  }
  return buf;
}
