export type Stroke = "na" | "tin" | "tun" | "te" | "ge" | "ke" | "dhol_dagga" | "dhol_tilli" | "dhol_both";

export interface Voice {
  readonly id: string;
  play(ctx: BaseAudioContext, out: AudioNode, time: number, stroke: Stroke | string, velocity: number): void;
  load?(ctx: BaseAudioContext): Promise<void>;
}

/** Strike velocity 0..1 to amplitude; loudness grows faster than linear with strike speed. */
export function velocityGain(velocity: number): number {
  return Math.pow(Math.min(1, Math.max(0, velocity)), 1.3);
}
