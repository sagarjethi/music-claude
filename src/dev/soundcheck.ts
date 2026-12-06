import { Mixer } from "../engine/mixer";
import { bolToStrokes, type Bol } from "../instruments/bols";
import { createSampleVoice } from "../instruments/sampleVoice";
import { createTablaVoice } from "../instruments/synth/tabla";
import { createTanpuraVoice } from "../instruments/synth/tanpura";
import type { Stroke } from "../instruments/voice";

/**
 * Dev-only listening bench, opened with `?soundcheck`. Plays each synthesized
 * stroke next to a sample file from public/samples/tabla/<stroke>.wav when one
 * exists, so the two can be compared by ear before deciding to swap.
 */

const KEY_HZ = 277.18;
const STROKES: readonly Stroke[] = ["na", "tin", "tun", "te", "ge", "ke"];
const THEKA: readonly Bol[] = ["Dha", "Dhin", "Dhin", "Dha", "Dha", "Dhin", "Dhin", "Dha", "Dha", "Tin", "Tin", "Ta", "Ta", "Dhin", "Dhin", "Dha"];

function sampleUrl(stroke: string): string {
  return `${import.meta.env.BASE_URL}samples/tabla/${stroke}.wav`;
}

export function mountSoundcheck(root: HTMLElement): void {
  let audio: { ctx: AudioContext; mixer: Mixer } | null = null;
  function engine(): { ctx: AudioContext; mixer: Mixer } {
    if (!audio) {
      const ctx = new AudioContext();
      audio = { ctx, mixer: new Mixer(ctx) };
    }
    void audio.ctx.resume();
    return audio;
  }

  const tabla = createTablaVoice(KEY_HZ);
  const samples = createSampleVoice("tabla-samples", Object.fromEntries(STROKES.map((s) => [s, sampleUrl(s)])));
  const tanpura = createTanpuraVoice(KEY_HZ);
  let samplesLoaded: Promise<void> | null = null;

  root.replaceChildren();
  root.style.cssText = "padding:24px;display:grid;gap:16px;align-content:start;max-width:640px";

  const title = document.createElement("h1");
  title.textContent = "AirTaal soundcheck";
  title.style.cssText = "margin:0;font-size:20px";
  const note = document.createElement("p");
  note.textContent = `Tabla tuned to ${KEY_HZ} Hz (C#4). Sample column plays public/samples/tabla/<stroke>.wav if present.`;
  note.style.cssText = "margin:0;opacity:.7;font-size:14px";
  root.append(title, note);

  const table = document.createElement("div");
  table.style.cssText = "display:grid;grid-template-columns:80px 1fr 1fr;gap:8px;align-items:center";
  root.append(table);

  for (const stroke of STROKES) {
    const label = document.createElement("span");
    label.textContent = stroke;
    const synth = button(`synth ${stroke}`, () => {
      const { ctx, mixer } = engine();
      tabla.play(ctx, mixer.bus("rhythm"), ctx.currentTime, stroke, 1);
    });
    const sample = button(`sample ${stroke}`, async () => {
      const { ctx, mixer } = engine();
      // The dev server answers missing files with index.html, so check the type.
      const head = await fetch(sampleUrl(stroke), { method: "HEAD" });
      if (!head.ok || !(head.headers.get("content-type") ?? "").startsWith("audio/")) {
        sample.textContent = `sample ${stroke}: no file`;
        sample.disabled = true;
        sample.style.opacity = "0.5";
        return;
      }
      samplesLoaded ??= samples.load?.(ctx) ?? Promise.resolve();
      await samplesLoaded;
      samples.play(ctx, mixer.bus("rhythm"), ctx.currentTime, stroke, 1);
    });
    table.append(label, synth, sample);
  }

  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
  row.append(
    button("teentaal theka, 90 bpm", () => {
      const { ctx, mixer } = engine();
      const beat = 60 / 90;
      const t0 = ctx.currentTime + 0.1;
      THEKA.forEach((bol, i) => {
        for (const s of bolToStrokes(bol)) tabla.play(ctx, mixer.bus("rhythm"), t0 + i * beat, s, i % 4 === 0 ? 1 : 0.8);
      });
    }),
    button("tanpura start", () => {
      const { ctx, mixer } = engine();
      tanpura.start(ctx, mixer.bus("drone"), ctx.currentTime + 0.05);
    }),
    button("tanpura stop", () => {
      const { ctx } = engine();
      tanpura.stop(ctx.currentTime);
    }),
  );
  root.append(row);
}

function button(text: string, onClick: () => void | Promise<void>): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.style.cssText =
    "padding:10px 14px;border-radius:8px;border:1px solid #f4e9d855;background:#1c1424;color:inherit;font:inherit;cursor:pointer";
  b.addEventListener("click", () => void onClick());
  return b;
}
