export type Layer = "rhythm" | "drone" | "melody" | "player";

const LAYERS: readonly Layer[] = ["rhythm", "drone", "melody", "player"];
const REVERB_SEND = 0.25;

/**
 * Master signal path:
 *   layer buses -> sum -> (dry + reverb send) -> limiter -> trim -> safety clip -> master -> destination and recordTap
 * The limiter is a DynamicsCompressor at threshold -6 dB, ratio 20, attack 3 ms.
 * Chromium's compressor adds about +3.4 dB of automatic makeup gain; the trim
 * takes it back out, so material below the threshold leaves at the level it
 * came in. The 3 ms attack lets the first milliseconds of a stacked transient
 * through, so the safety clip after the trim is the identity up to 0.7 and
 * bends smoothly towards a 0.98 ceiling for inputs up to 2.0 (and stays at the
 * ceiling beyond): the output never clips.
 */
export class Mixer {
  readonly master: AudioNode;
  readonly recordTap: MediaStreamAudioDestinationNode | null;

  private readonly ctx: BaseAudioContext;
  private readonly buses = new Map<Layer, GainNode>();
  private readonly send: GainNode;
  /** Exposed read-only for inspection; do not reconnect it. */
  readonly limiter: DynamicsCompressorNode;
  private convolver: ConvolverNode | null = null;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    const sum = ctx.createGain();
    for (const layer of LAYERS) {
      const bus = ctx.createGain();
      bus.connect(sum);
      this.buses.set(layer, bus);
    }

    this.limiter = new DynamicsCompressorNode(ctx, {
      threshold: -6,
      ratio: 20,
      attack: 0.003,
      release: 0.25,
      knee: 0,
    });
    sum.connect(this.limiter);

    this.send = ctx.createGain();
    this.send.gain.value = 0;
    sum.connect(this.send);

    const trim = new GainNode(ctx, { gain: Math.pow(10, MAKEUP_TRIM_DB / 20) });
    // A WaveShaper only shapes inputs in [-1, 1]; scale down into it and back up
    // so the curve covers inputs in [-2, 2].
    const clipIn = new GainNode(ctx, { gain: 1 / CLIP_RANGE });
    const clip = new WaveShaperNode(ctx, { curve: safetyCurve(), oversample: "4x" });
    const clipOut = new GainNode(ctx, { gain: CLIP_RANGE });
    const master = ctx.createGain();
    this.limiter.connect(trim).connect(clipIn).connect(clip).connect(clipOut).connect(master);
    master.connect(ctx.destination);
    this.master = master;

    if (typeof AudioContext !== "undefined" && ctx instanceof AudioContext) {
      this.recordTap = ctx.createMediaStreamDestination();
      master.connect(this.recordTap);
    } else {
      this.recordTap = null;
    }
  }

  bus(layer: Layer): GainNode {
    const bus = this.buses.get(layer);
    if (!bus) throw new Error(`unknown mixer layer: ${String(layer)}`);
    return bus;
  }

  /** Sets the room impulse response, or removes the reverb with null. */
  setReverb(ir: AudioBuffer | null): void {
    if (this.convolver) {
      this.send.disconnect(this.convolver);
      this.convolver.disconnect();
      this.convolver = null;
    }
    if (!ir) {
      this.send.gain.value = 0;
      return;
    }
    this.convolver = new ConvolverNode(this.ctx, { buffer: ir });
    this.send.connect(this.convolver).connect(this.limiter);
    this.send.gain.value = REVERB_SEND;
  }
}

/** Cancels the automatic makeup gain of Chromium's DynamicsCompressor at these settings. */
const MAKEUP_TRIM_DB = -3.4;
const CLIP_RANGE = 2;
const KNEE = 0.7;
const CEILING = 0.98;

/**
 * Curve over the scaled input u in [-1, 1], i.e. x = u * CLIP_RANGE: identity
 * up to KNEE, then a tanh shoulder approaching CEILING; divided by CLIP_RANGE
 * because the output gain multiplies it back.
 */
function safetyCurve(): Float32Array<ArrayBuffer> {
  const n = 8193;
  const curve = new Float32Array(n);
  const room = CEILING - KNEE;
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * CLIP_RANGE;
    const a = Math.abs(x);
    const y = a <= KNEE ? a : KNEE + room * Math.tanh((a - KNEE) / room);
    curve[i] = (Math.sign(x) * y) / CLIP_RANGE;
  }
  return curve;
}
