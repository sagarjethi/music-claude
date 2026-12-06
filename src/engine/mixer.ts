export type Layer = "rhythm" | "drone" | "melody" | "player";

const LAYERS: readonly Layer[] = ["rhythm", "drone", "melody", "player"];
const REVERB_SEND = 0.25;

/**
 * Master signal path:
 *   layer buses -> sum -> (dry + reverb send) -> limiter -> safety clip -> master -> destination and recordTap
 * The limiter is a DynamicsCompressor at threshold -6 dB, ratio 20, attack 3 ms.
 * Its 3 ms attack lets the first milliseconds of a hard transient through, so a
 * waveshaper after it is the identity below 0.7 and bends smoothly to a ceiling
 * of 0.98: the output never clips, whatever the players stack up.
 */
export class Mixer {
  readonly master: AudioNode;
  readonly recordTap: MediaStreamAudioDestinationNode | null;

  private readonly ctx: BaseAudioContext;
  private readonly buses = new Map<Layer, GainNode>();
  private readonly send: GainNode;
  private readonly limiter: DynamicsCompressorNode;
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

    const clip = new WaveShaperNode(ctx, { curve: safetyCurve(), oversample: "4x" });
    const master = ctx.createGain();
    this.limiter.connect(clip).connect(master);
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

const KNEE = 0.7;
const CEILING = 0.98;

/** Identity up to KNEE, then a tanh shoulder that approaches CEILING. */
function safetyCurve(): Float32Array<ArrayBuffer> {
  const n = 4097;
  const curve = new Float32Array(n);
  const room = CEILING - KNEE;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= KNEE ? a : KNEE + room * Math.tanh((a - KNEE) / room);
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}
