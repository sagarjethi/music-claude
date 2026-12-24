import { FilesetResolver, HandLandmarker, ImageSegmenter, type ImageSegmenterResult } from "@mediapipe/tasks-vision";
import { Mixer } from "../engine/mixer";
import { TALAS, nextSamTime, nextSixteenthTime, nextVibhagTime, posAt, sixteenthDur } from "../engine/tala";
import { Looper } from "./looper";
import { REF_HAND, StrikeDetector, type HandSample } from "./strikeDetector";
import { thekaFor } from "./compositions";
import { TempoFollower } from "./tempo";
import { Accompanist, type Reaction } from "./accompanist";
import { createTablaVoice } from "../instruments/synth/tabla";
import { createTanpuraVoice, type TanpuraVoice } from "../instruments/synth/tanpura";
import { loadArt, zoneAt, type Art } from "./art";
import { BHUPALI, nextPhrase, playDhol, playManjira, playShehnaiPhrase } from "./voices";
import { loadSamples, SamplePlayer, type Source } from "./samples";
import { paintBackdrop } from "./backdrop";
import { drawMembrane, headPoint, Membrane, PLAIN_MODES, strikeTone, TABLA_MODES, type Head } from "./membrane";
import { snapHit } from "./snap";
import { placeCamera, stageSpec, type StageSpec } from "./stageSpec";
import { showRecordSheet, type Submit } from "./recordSheet";
import { velocityGain } from "../instruments/voice";
import { createUi, type Instrument, type ToggleName, type Ui } from "./ui";
import type { Fx3D, FxStage, HitKind } from "./fx3d";

const BACKDROP = "/art/backdrop-baithak.svg";
/** Starting tempo; the clock then follows the player (see TempoFollower). */
const START_BPM = 90;
/** Sa. Measured from the recorded dayan (fundamental about 262 Hz, overtones at 524 and 786 Hz), so the drone and melody match the real tabla. */
const KEY = 261.63;
const TALA = TALAS.teentaal;
const GOLD = "#F2B544", SAFFRON = "#FF8C2A", CREAM = "#FFF3D6", LOTUS = "#FF6FA0";

type Mode = "tabla" | "dhol";

/** What each hit zone plays, with its on-screen label (Latin and Devanagari). */
const ZONE_SOUND: Record<string, { label: string; deva: string; color: string }> = {
  "zone-baya-open": { label: "Ge", deva: "गे", color: SAFFRON },
  "zone-baya-syahi": { label: "Ke", deva: "के", color: "#B58CFF" },
  "zone-dayan-rim": { label: "Na", deva: "ना", color: GOLD },
  "zone-dayan-center": { label: "Tin", deva: "तिन", color: "#FFE08A" },
  "zone-dayan-syahi": { label: "Tun", deva: "तुन", color: "#9FD4FF" },
  "zone-dhol-bass": { label: "Dagga", deva: "डग्गा", color: SAFFRON },
  "zone-dhol-treble": { label: "Tilli", deva: "तिल्ली", color: GOLD },
};
const ZONE_STROKE: Record<string, string> = {
  "zone-baya-open": "ge", "zone-baya-syahi": "ke", "zone-dayan-rim": "na", "zone-dayan-center": "tin", "zone-dayan-syahi": "tun",
};
/** Label anchor points in each SVG's own coordinates. */
const ZONE_LABEL_AT: Record<string, [number, number]> = {
  "zone-baya-open": [244, 228], "zone-baya-syahi": [272, 152],
  "zone-dayan-rim": [822, 176], "zone-dayan-center": [630, 166], "zone-dayan-syahi": [706, 166],
  "zone-dhol-bass": [150, 240], "zone-dhol-treble": [670, 240],
};

/** The skins are cream and the syahi (centre patch) is black, so labels switch colour to stay readable. */
const ON_SYAHI = new Set(["zone-baya-syahi", "zone-dayan-syahi"]);
/** The drum heads in artwork coordinates, and the zones that belong to each. */
const HEADS: Record<"baya" | "dayan" | "bass" | "treble", { mode: Mode; head: Head; push: { x: number; y: number }; zones: string[] }> = {
  baya: { mode: "tabla", head: { x: 244, y: 164, rx: 140, ry: 77 }, push: { x: 0, y: -34 }, zones: ["zone-baya-open", "zone-baya-syahi"] },
  dayan: { mode: "tabla", head: { x: 706, y: 166, rx: 133, ry: 75 }, push: { x: 0, y: -28 }, zones: ["zone-dayan-rim", "zone-dayan-center", "zone-dayan-syahi"] },
  // The dhol lies on its side, so its skins move sideways.
  bass: { mode: "dhol", head: { x: 150, y: 240, rx: 66, ry: 112 }, push: { x: -30, y: 0 }, zones: ["zone-dhol-bass"] },
  treble: { mode: "dhol", head: { x: 670, y: 240, rx: 54, ry: 96 }, push: { x: 24, y: 0 }, zones: ["zone-dhol-treble"] },
};
type HeadName = keyof typeof HEADS;
const HEAD_NAMES = Object.keys(HEADS) as HeadName[];
const headOf = (zone: string): HeadName | undefined => HEAD_NAMES.find((n) => HEADS[n].zones.includes(zone));

/** Computer-keyboard strokes: left hand on the baya, right hand on the dayan. */
const STROKE_KEYS: Record<Mode, Record<string, string>> = {
  tabla: { a: "zone-baya-open", s: "zone-baya-syahi", j: "zone-dayan-center", k: "zone-dayan-syahi", l: "zone-dayan-rim" },
  dhol: { a: "zone-dhol-bass", s: "zone-dhol-bass", j: "zone-dhol-treble", k: "zone-dhol-treble", l: "zone-dhol-treble" },
};

/** Where the keys are shown: in a row on each drum's body, in artwork coordinates, in keyboard order. */
const KEY_CAPS: Record<Mode, { key: string; x: number; y: number }[]> = {
  tabla: [{ key: "a", x: 204, y: 318 }, { key: "s", x: 284, y: 318 }, { key: "j", x: 640, y: 346 }, { key: "k", x: 706, y: 346 }, { key: "l", x: 772, y: 346 }],
  dhol: [{ key: "a", x: 296, y: 240 }, { key: "j", x: 524, y: 240 }],
};

/** The open lotus in lotus.svg, which also holds the bud, the half bloom and the leaf. */
const LOTUS_CROP = { x: 560, y: 112, w: 200, h: 150 };

/** An artwork placed on the stage. */
interface Placed { art: Art; x: number; y: number; s: number }
const toLocal = (p: Placed, x: number, y: number) => ({ x: (x - p.x) / p.s, y: (y - p.y) / p.s });

interface Pop { x: number; y: number; t0: number; text: string; sub: string; color: string }

/** Dhol chaal over 8 sixteenths (two beats): [offset, head, velocity]. */
const DHOL_CHAAL: [number, "bass" | "treble", number][] = [[0, "bass", 0.8], [2, "treble", 0.5], [3, "treble", 0.42], [4, "treble", 0.55], [6, "bass", 0.7], [7, "treble", 0.45]];

type MelodyInst = "shehnai" | "sitar" | "piano";
const MELODY_DEVA: Record<MelodyInst, string> = { shehnai: "शहनाई", sitar: "सितार", piano: "पियानो" };
/** Recorded melody notes and their measured or named root pitch (see public/samples/LICENSES.md). */
const MELODY_SAMPLES: { inst: MelodyInst; key: string; url: string; root: number; gain: number }[] = [
  { inst: "shehnai", key: "shehnai:note", url: "/samples/shehnai/note.mp3", root: 658, gain: 0.55 },
  { inst: "sitar", key: "sitar:low", url: "/samples/sitar/note_low.mp3", root: 271, gain: 0.9 },
  { inst: "sitar", key: "sitar:G4", url: "/samples/sitar/G4.mp3", root: 401, gain: 0.9 },
  { inst: "piano", key: "piano:C4", url: "/samples/piano/C4.mp3", root: 261.63, gain: 0.7 },
  { inst: "piano", key: "piano:Ds4", url: "/samples/piano/Ds4.mp3", root: 311.13, gain: 0.7 },
  { inst: "piano", key: "piano:Fs4", url: "/samples/piano/Fs4.mp3", root: 369.99, gain: 0.7 },
  { inst: "piano", key: "piano:A4", url: "/samples/piano/A4.mp3", root: 440, gain: 0.7 },
  { inst: "piano", key: "piano:C5", url: "/samples/piano/C5.mp3", root: 523.25, gain: 0.7 },
];

/** Play-along chart: one target per beat following the teentaal theka (Dha = baya, Dhin/Tin = dayan centre, Ta = dayan rim). */
const B = "zone-baya-open", C = "zone-dayan-center", R = "zone-dayan-rim";
const CHART_ZONES = [B, C, C, B, B, C, C, B, B, C, C, R, R, C, C, B];
const CHART_CYCLES = 2;
const PERFECT = 0.07, GOOD = 0.14, CUE_LEAD = 1.6;
type Judgment = "perfect" | "good" | "miss";
interface ChartNote { t: number; zone: string; result: Judgment | null }
interface Result { grade: string; acc: number; best: number; perfect: number; good: number; miss: number; t0: number }
const JUDGE_STYLE: Record<Judgment, { text: string; sub: string; color: string }> = {
  perfect: { text: "Perfect", sub: "शाबाश", color: "#FFE08A" },
  good: { text: "Good", sub: "अच्छा", color: "#9FD4FF" },
  miss: { text: "Miss", sub: "चूक", color: "#FF7A8A" },
};
const fxStage = (s: StageSpec): FxStage => ({ w: s.w, h: s.h, pxW: s.pxW, pxH: s.pxH, niche: s.niche, talaRing: { x: s.ring.x, y: s.ring.y, r: s.ring.r + 46 }, diyas: s.diyas });

/** What the dock drives. run() fills these in once the stage exists. */
interface Controls {
  setInstrument(i: Instrument): void;
  toggle(name: ToggleName): boolean;
  cycleMelody(): string;
  record(): void;
}

export async function mountDemo(root: HTMLElement): Promise<void> {
  // .at-btn is still used by the record sheet. The painting, dimmed, fills what the canvas leaves free (reel view).
  root.innerHTML = `
    <style>
      .at-btn{font:600 16px/1 system-ui;padding:12px 18px;border-radius:999px;border:1.5px solid ${GOLD};background:rgba(20,11,46,.78);color:${CREAM};cursor:pointer;backdrop-filter:blur(6px)}
      .at-shell{height:100vh;height:100dvh;display:flex;flex-direction:column;background:#0B0618;overflow:hidden}
      .at-stage{flex:1;min-height:0;position:relative;background:linear-gradient(rgba(11,6,24,.78),rgba(11,6,24,.78)),url(${BACKDROP}) center 30%/cover}
      .at-stage canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block;touch-action:manipulation}
      .at-btn[aria-pressed=true]{background:${GOLD};color:#140B2E}
    </style>
    <div id="shell" class="at-shell">
      <div id="stage" class="at-stage"><canvas id="c"></canvas></div>
    </div>`;
  const canvas = root.querySelector<HTMLCanvasElement>("#c")!;
  const shell = root.querySelector<HTMLElement>("#shell")!;
  const stageEl = root.querySelector<HTMLElement>("#stage")!;
  const ctl: Controls = { setInstrument: () => {}, toggle: () => false, cycleMelody: () => "Off", record: () => {} };
  const ui: Ui = createUi(shell, {
    start: (mode) => run(canvas, stageEl, mode === "camera", ui, ctl),
    setInstrument: (i) => ctl.setInstrument(i),
    toggle: (name) => ctl.toggle(name),
    cycleMelody: () => ctl.cycleMelody(),
    record: () => ctl.record(),
  });
  ui.mountDock();
  // Tempo following and the accompanist are on from the start.
  ui.setPressed("follow", true);
  ui.setPressed("accompany", true);
  ui.showStart();
}

/** getUserMedia can wait forever when a browser blocks the prompt; give up after a while. */
function openCamera(wide: boolean): Promise<MediaStream> {
  return Promise.race([
    navigator.mediaDevices.getUserMedia({ video: { ...(wide ? { width: 1280, height: 720 } : { width: 640, height: 480 }), facingMode: "user" }, audio: false }),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("the camera did not respond. Try again, or play with touch.")), 20_000)),
  ]);
}

async function run(canvas: HTMLCanvasElement, stageEl: HTMLElement, useCamera: boolean, ui: Ui, ctl: Controls): Promise<void> {
  const g = canvas.getContext("2d")!;
  /** Reel view: the 9:16 stage on any screen. Otherwise the stage takes the shape of the space above the dock. */
  let reelView = false;
  const wantedSpec = () => (reelView ? stageSpec(9, 16) : stageSpec(stageEl.clientWidth, stageEl.clientHeight));
  let S = wantedSpec();
  // The 3D effects layer (Three.js) loads beside the samples and art; null when WebGL2 is missing.
  const fxReady: Promise<Fx3D | null> = import("./fx3d").then((m) => m.createFx3D({ quality: "high", stage: fxStage(S) })).catch(() => null);
  const ctx = new AudioContext();
  await ctx.resume();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void ctx.resume(); });
  const mixer = new Mixer(ctx);
  // Dev-only probe for end-to-end checks: output level, hands seen, strikes and drum hits.
  const debug = { hands: 0, strikes: 0, drumHits: 0, peak: 0, frames: 0, videoW: 0, zone: "" };
  if (import.meta.env.DEV) {
    const probe = new AnalyserNode(ctx, { fftSize: 2048 });
    mixer.master.connect(probe);
    const buf = new Float32Array(probe.fftSize);
    setInterval(() => { probe.getFloatTimeDomainData(buf); let p = 0; for (const v of buf) p = Math.max(p, Math.abs(v)); debug.peak = Math.max(debug.peak * 0.9, p); }, 20);
    (window as unknown as { __airtaal: unknown }).__airtaal = { ctx, debug, get state() { return ctx.state; } };
  }
  const tablaSynth = createTablaVoice(KEY);
  // Real recordings where we have them (public/samples, see LICENSES.md); synthesis covers the rest.
  const bank = await loadSamples(ctx, {
    ...Object.fromEntries(["na", "tin", "tun", "te", "ge", "ke"].map((k) => [`tabla:${k}`, `/samples/tabla/${k}.mp3`])),
    "dhol:bass": "/samples/dhol/bass.mp3", "dhol:treble": "/samples/dhol/treble.mp3",
    "manjira:ching": "/samples/manjira/ching.mp3",
    ...Object.fromEntries(MELODY_SAMPLES.map((m) => [m.key, m.url])),
  });
  /** One melody note at `hz`: the recorded note with the nearest root, pitch-shifted; synthesis if none loaded. */
  const player = new SamplePlayer(ctx, bank);
  const melodyNote = (inst: MelodyInst, hz: number, t: number, dur: number, source: Source): boolean => {
    const options = MELODY_SAMPLES.filter((m) => m.inst === inst && bank.has(m.key));
    if (!options.length) return false;
    const best = options.reduce((a, b) => (Math.abs(Math.log2(hz / b.root)) < Math.abs(Math.log2(hz / a.root)) ? b : a));
    return player.play(mixer.bus("melody"), best.key, t, best.gain, { rate: hz / best.root, maxDur: dur, group: "melody", source });
  };
  /** A four-note Raag Bhupali phrase on the chosen instrument, in tune with the tabla's Sa. */
  /** A new phrase replaces whatever is left of the previous one, so melody lines never pile up. */
  const playPhrase = (inst: MelodyInst, t: number, step: number, source: Source) => {
    player.cancelFrom("melody", t);
    const degrees = nextPhrase();
    const octave = inst === "shehnai" ? 2 : 1;
    let ok = true;
    degrees.forEach((d, i) => { ok = melodyNote(inst, KEY * octave * (BHUPALI[d] ?? 1), t + i * step, inst === "piano" ? step * 2.2 : step * 1.15, source) && ok; });
    if (!ok && inst === "shehnai") playShehnaiPhrase(ctx, mixer.bus("melody"), t, KEY, step);
  };
  /** Each drum head is a choke group: a new stroke damps the one still ringing, as a hand does. */
  const BAYA_STROKES = new Set(["ge", "ke"]);
  /**
   * The baya's fundamental (about 95 Hz) is below what laptop and phone speakers reproduce. Its own
   * harmonics (190, 285 Hz) let the ear rebuild the missing bass, so the baya runs through a bass
   * exciter: the low band is saturated and only the new overtones are mixed back in.
   */
  const bayaOut = (dest: AudioNode): AudioNode => {
    const input = ctx.createGain();
    input.connect(dest);
    const band = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 160 });
    const drive = new GainNode(ctx, { gain: 6 });
    const curve = new Float32Array(1024).map((_, i) => Math.tanh(((i / 1023) * 2 - 1) * 2.5));
    const shaper = new WaveShaperNode(ctx, { curve, oversample: "2x" });
    const keep = new BiquadFilterNode(ctx, { type: "highpass", frequency: 170, Q: 0.7 });
    const level = new GainNode(ctx, { gain: 0.32 });
    input.connect(band).connect(drive).connect(shaper).connect(keep).connect(level).connect(dest);
    return input;
  };
  /** The two drums sit slightly apart, as they do on the stage: baya to the left, dayan to the right. */
  const panned = (bus: AudioNode, pan: number): AudioNode => { const p = new StereoPannerNode(ctx, { pan }); p.connect(bus); return p; };
  const bayaBus = { player: bayaOut(panned(mixer.bus("player"), -0.22)), backing: bayaOut(panned(mixer.bus("rhythm"), -0.22)) };
  const dayanBus = { player: panned(mixer.bus("player"), 0.22), backing: panned(mixer.bus("rhythm"), 0.22) };
  // Live levels of what the player is making, for the effects that radiate from their body.
  const meter = (node: AudioNode) => {
    const an = new AnalyserNode(ctx, { fftSize: 256 });
    node.connect(an);
    const buf = new Float32Array(an.fftSize);
    return (gain: number): number => {
      an.getFloatTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i]!); if (v > peak) peak = v; }
      return Math.min(1, peak * gain);
    };
  };
  const meters = { player: meter(mixer.bus("player")), baya: meter(bayaBus.player), drone: meter(mixer.bus("drone")), melody: meter(mixer.bus("melody")) };
  const levels = { dayan: 0, baya: 0, drone: 0, melody: 0, manjira: 0 };
  /** What the player struck last: the player bus level is credited to that voice. */
  let lastPlayerVoice: "dayan" | "baya" | "manjira" = "dayan";
  /** Backing tihai: "Dha Tete Dha -" three times, the last Dha landing exactly on Sam at `samAt`. */
  const playTihaiTo = (samAt: number) => {
    const d = sixteenthDur(bpm);
    const phrase: (string[] | null)[] = [["na", "ge"], ["te"], ["te"], ["na", "ge"], null];
    const len = phrase.length, gap = 1, dhaIdx = 3;
    // The third repetition's Dha (index dhaIdx) must land on Sam.
    const t0 = samAt - (2 * (len + gap) + dhaIdx) * d;
    for (let r = 0; r < 3; r++) phrase.forEach((st, i) => {
      if (!st) return;
      const at = t0 + (r * (len + gap) + i) * d;
      if (at >= ctx.currentTime) for (const s of st) playTabla(s, at, r === 2 && i === dhaIdx ? 0.9 : 0.6, "backing");
    });
    setTimeout(() => (samFlash = performance.now()), Math.max(0, (samAt - ctx.currentTime) * 1000));
  };
  /** Backing strokes light their drum zone at the moment they sound, so the stage moves with the music. */
  const STROKE_ZONE: Record<string, string> = {
    ge: "zone-baya-open", ke: "zone-baya-syahi", na: "zone-dayan-rim", tin: "zone-dayan-center", tun: "zone-dayan-syahi", te: "zone-dayan-syahi",
    bass: "zone-dhol-bass", treble: "zone-dhol-treble",
  };
  const softHits: { zone: string; t: number; v: number; shown: boolean }[] = [];
  const showLater = (stroke: string, t: number, v: number) => {
    const zone = STROKE_ZONE[stroke];
    if (zone && softHits.length < 64) softHits.push({ zone, t, v, shown: false });
  };
  /** No two strokes land on exactly the same spot: a few cents either way, too small to hear as pitch. */
  const humanRate = () => 1 + (Math.random() - 0.5) * 0.008;
  const playTabla = (stroke: string, t: number, v: number, source: Source, reach = 0.5) => {
    if (source === "backing") showLater(stroke, t, v);
    const out = mixer.bus(source === "player" ? "player" : "rhythm");
    const isBaya = BAYA_STROKES.has(stroke);
    const dest = (isBaya ? bayaBus : dayanBus)[source];
    // Ge glides up like a palm pressing the baya skin; louder strokes press further.
    const glide = stroke === "ge" ? { rate: 0.97, rateTo: 1.06 + v * 0.08, glideS: 0.32 } : { rate: humanRate() };
    if (!player.play(dest, `tabla:${stroke}`, t, velocityGain(v) * (isBaya ? 1.35 : 1.1), { group: isBaya ? "baya" : "dayan", source, cutoff: strikeTone(v, reach), ...glide })) {
      tablaSynth.play(ctx, out, t, stroke, v);
    }
  };
  const dhol = (head: "bass" | "treble", t: number, v: number, source: Source, reach = 0.5) => {
    if (source === "backing") showLater(head, t, v);
    const out = mixer.bus(source === "player" ? "player" : "rhythm");
    if (!player.play(out, `dhol:${head}`, t, velocityGain(v), { group: `dhol-${head}`, source, cutoff: strikeTone(v, reach), rate: humanRate() })) playDhol(ctx, out, t, head, v);
  };
  const manjira = (t: number, v: number) => {
    lastManjira = Math.max(lastManjira, t);
    if (!player.play(mixer.bus("player"), "manjira:ching", t, velocityGain(v) * 0.8, { group: "manjira" })) playManjira(ctx, mixer.bus("player"), t, v);
  };

  const [firstBackdrop, tablaArt, dholArt, tanpuraArt, shehnaiArt, lotusArt, stream, fx] = await Promise.all([
    paintBackdrop(BACKDROP, S), loadArt("/art/tabla-pair.svg"), loadArt("/art/dhol.svg"),
    loadArt("/art/tanpura.svg"), loadArt("/art/shehnai.svg"), loadArt("/art/lotus.svg"),
    useCamera ? openCamera(S.wide) : Promise.resolve(null),
    fxReady,
  ]);
  const video = document.createElement("video");
  let hands: HandLandmarker | null = null;
  let segmenter: ImageSegmenter | null = null;
  if (stream) {
    video.srcObject = stream; video.muted = true; video.playsInline = true;
    await video.play();
    const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
    hands = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: "/mediapipe/hand_landmarker.task", delegate: "GPU" },
      runningMode: "VIDEO", numHands: 2,
    });
    segmenter = await ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: "/mediapipe/selfie_segmenter.tflite", delegate: "GPU" },
      runningMode: "VIDEO", outputConfidenceMasks: true, outputCategoryMask: false,
    }).catch(() => null);
  }

  // Silence until the player plays: only their own strokes make sound by default. The first hit starts
  // the clock (that hit is Sam, beat 1). Backing parts (tanpura, theka, shehnai) are opt-in buttons.
  // After IDLE_S without playing or backing, the clock resets so the next hit is Sam again.
  const IDLE_S = 10;
  let bpm = START_BPM;
  const beatLen = () => sixteenthDur(bpm) * 4;
  /** Changes tempo without a jump: the current position in the cycle is kept and only the speed changes. */
  const setTempo = (next: number) => {
    if (Math.abs(next - bpm) < 0.5) return;
    if (clockOn()) {
      const now = ctx.currentTime;
      const pos16 = (now - start) / sixteenthDur(bpm);
      bpm = next;
      start = now - pos16 * sixteenthDur(bpm);
      nextBeat = start + Math.ceil((now - start) / beatLen() + 1e-9) * beatLen();
    } else bpm = next;
  };
  let start = Infinity;
  let drone: TanpuraVoice | null = null;
  let droneStart = Infinity;
  let lastPlayed = -Infinity;
  const clockOn = () => Number.isFinite(start);
  /** Wakes the clock and drone; returns true when this call started the clock. */
  const wake = (): boolean => {
    const now = ctx.currentTime;
    lastPlayed = now;
    const fresh = !clockOn();
    if (fresh) { start = now; nextBeat = now + beatLen(); lastSamCycle = 0; samFlash = performance.now(); fx?.beat(0, true); }
    return fresh;
  };
  const setDrone = (on: boolean) => {
    if (on && !drone) { drone = createTanpuraVoice(KEY); droneStart = ctx.currentTime + 0.05; drone.start(ctx, mixer.bus("drone"), droneStart); }
    if (!on && drone) { drone.stop(ctx.currentTime + 0.1); drone = null; droneStart = Infinity; }
  };

  // Stage placement. These objects are updated in place by layOutStage, so everything that holds one stays right.
  const TABLA: Placed = { art: tablaArt, x: 0, y: 0, s: 1 };
  const DHOL: Placed = { art: dholArt, x: 0, y: 0, s: 1 };
  const TANPURA: Placed = { art: tanpuraArt, x: 0, y: 0, s: 1 };
  const SHEHNAI: Placed = { art: shehnaiArt, x: 0, y: 0, s: 1 };
  let backdrop = firstBackdrop;

  let mode: Mode = "tabla";
  let theka = false;
  let melody: MelodyInst | null = null;
  /** The shehnai art plays the selected melody instrument, or the shehnai when melody is off. */
  const tapInst = (): MelodyInst => melody ?? "shehnai";
  const main = (): Placed => (mode === "tabla" ? TABLA : DHOL);
  const flash = new Map<string, number>();
  const skins: Record<HeadName, Membrane> = {
    baya: new Membrane(TABLA_MODES), dayan: new Membrane(TABLA_MODES), bass: new Membrane(PLAIN_MODES), treble: new Membrane(PLAIN_MODES),
  };
  /** Sets the skin under `zone` moving from an artwork point. Returns how far from the centre it was struck, 0..1. */
  const shakeSkin = (zone: string, x: number, y: number, strength: number, t: number): number => {
    const name = headOf(zone);
    if (!name) return 0.5;
    const { r, a } = headPoint(HEADS[name].head, x, y);
    // Strokes on the syahi are played with the hand left on the skin, which damps it.
    skins[name].strike(t, r, a, strength, ON_SYAHI.has(zone));
    return r;
  };
  const pops: Pop[] = [];
  /** Playing density, 0..1: each stroke adds to it and it drains over about two seconds. */
  let energy = 0;
  let lastManjira = -9, lastShehnai = -9, lastSamCycle = -1, samFlash = -9;

  // Play-along state. Camera hits arrive later than the motion that made them, so they are judged earlier.
  // Gesture times are measured from the camera's capture timestamp, so only the residual tracking jitter remains.
  const latency = stream ? 0.03 : 0;
  let chart: ChartNote[] | null = null;
  let streak = 0, bestStreak = 0;
  let result: Result | null = null;
  const judge = (j: Judgment, zone: string) => {
    const at = ZONE_LABEL_AT[zone];
    if (at) fx?.judge(TABLA.x + at[0] * TABLA.s, TABLA.y + at[1] * TABLA.s - 60, j);
    streak = j === "miss" ? 0 : streak + 1;
    bestStreak = Math.max(bestStreak, streak);
    const st = JUDGE_STYLE[j];
    pops.push({ x: S.w / 2, y: S.messageY + 15, t0: performance.now(), text: streak > 2 && j !== "miss" ? `${st.text} x${streak}` : st.text, sub: st.sub, color: st.color });
  };
  const judgeHit = (zone: string, gestureT: number) => {
    if (!chart) return;
    const hitT = gestureT - latency;
    let best: ChartNote | null = null;
    for (const n of chart) {
      if (n.result || n.zone !== zone || Math.abs(n.t - hitT) > GOOD) continue;
      if (!best || Math.abs(n.t - hitT) < Math.abs(best.t - hitT)) best = n;
    }
    if (!best) return;
    best.result = Math.abs(best.t - hitT) <= PERFECT ? "perfect" : "good";
    judge(best.result, best.zone);
  };
  const finishChart = (notes: ChartNote[]) => {
    const count = (j: Judgment) => notes.filter((n) => n.result === j).length;
    const perfect = count("perfect"), good = count("good"), miss = count("miss");
    const acc = (perfect + 0.5 * good) / notes.length;
    const grade = acc >= 0.95 ? "S" : acc >= 0.85 ? "A" : acc >= 0.7 ? "B" : "C";
    result = { grade, acc, best: bestStreak, perfect, good, miss, t0: performance.now() };
    chart = null;
    ui.setPressed("playalong", false);
    // A recorded run ends on its result card.
    if (rec) { const r = rec; setTimeout(() => { if (r.state === "recording") r.stop(); }, 4000); }
  };

  // Dock controls. Each toggle returns its new state; the dock shows what it is told.
  const toggles: Record<ToggleName, () => boolean> = {
    tanpura: () => { const on = !drone; setDrone(on); if (on) wake(); return on; },
    theka: () => { theka = !theka; if (theka) wake(); return theka; },
    accompany: () => (answering = !answering),
    follow: () => { follow = !follow; if (!follow) tempo.reset(bpm); return follow; },
    loop: () => {
      if (looper.state === "off") { wake(); looper.arm(); } else looper.clear();
      refreshLoopBtn();
      return looper.state !== "off";
    },
    playalong: () => {
      if (chart) { chart = null; return false; }
      startPlayAlong();
      return true;
    },
    reel: () => {
      if (rec) { ui.toast("Stop recording first, then change the view"); return reelView; }
      reelView = !reelView;
      void refit();
      ui.toast(reelView ? "Reel view: records a tall 9:16 clip" : "Full view: records what fills your screen");
      return reelView;
    },
  };

  // Loop with overdub (positions in sixteenths, so a loop keeps its groove if the tempo moves),
  // tempo following, and an accompanist that answers the player.
  const CYCLE16 = 64;
  const looper = new Looper(CYCLE16);
  const tempo = new TempoFollower(START_BPM);
  const accompanist = new Accompanist(() => sixteenthDur(bpm));
  let follow = true, answering = true;
  let loopScheduledTo = -Infinity;
  /** Theka from the compositions library; its density follows how much the player is playing. */
  let thekaLevel: 0 | 1 | 2 | 3 = 1;
  let thekaScheduledTo = -Infinity;
  let lastTempoApply = -Infinity;
  let toastedBpm = START_BPM;
  let loopShown = "";
  const refreshLoopBtn = () => {
    const st = looper.state;
    const label = st === "off" ? "Loop" : st === "armed" ? "Armed" : st === "recording" ? "Rec" : `${looper.layerCount} layer${looper.layerCount === 1 ? "" : "s"}`;
    if (label === loopShown) return;
    const wasOff = loopShown === "" || loopShown === "Loop";
    loopShown = label;
    ui.setLabel("loop", label);
    ui.setPressed("loop", st !== "off");
    if (st === "armed") ui.toast("Loop starts recording on the next Sam", 0);
    else if (st === "recording") ui.toast("Loop recording: play one cycle", 0);
    else if (st === "playing") ui.toast(looper.layerCount > 1 ? `Loop: ${looper.layerCount} layers. Press Loop to clear` : "Loop playing. Play over it to add a layer");
    else if (!wasOff) ui.toast("Loop cleared");
  };
  const absPosAt = (t: number) => (t - start) / sixteenthDur(bpm);
  /** Plays a recorded loop event (or an accompanist note) as backing, so the player's live strokes still win. */
  const replay = (instrument: string, stroke: string, t: number, vel: number) => {
    if (instrument === "tabla") playTabla(stroke, t, vel, "backing");
    else if (instrument === "dhol") dhol(stroke === "bass" ? "bass" : "treble", t, vel, "backing");
    else if (instrument === "manjira") manjira(t, vel);
    else if (instrument === "melody") playPhrase(melody ?? "sitar", t, beatLen() / 2, "backing");
  };
  /** Every player note goes through here: loop recording, tempo following and the accompanist all listen. */
  const onPlayerNote = (instrument: string, stroke: string, t: number, gestureT: number, vel: number, strokes: string[]) => {
    if (!clockOn()) return;
    // A late hit sounds at once, but the loop keeps it on the sixteenth it was meant for.
    looper.record(Math.max(0, Math.round(absPosAt(gestureT))), { instrument, stroke, vel });
    refreshLoopBtn();
    if (follow && !chart && looper.state === "off" && !theka) {
      tempo.onHit(gestureT);
      if (tempo.locked && gestureT - lastTempoApply > beatLen()) {
        setTempo(tempo.bpm); lastTempoApply = gestureT;
        if (Math.abs(bpm - toastedBpm) >= 4) { toastedBpm = bpm; ui.toast(`Following your tempo: ${Math.round(bpm)} BPM`); }
      }
    }
    if (answering) for (const r of accompanist.onPlayerHit({ t: gestureT, pos: ((absPosAt(t) % CYCLE16) + CYCLE16) % CYCLE16, strokes, vel })) react(r);
  };
  const react = (r: Reaction) => {
    if (r.kind === "manjira") { manjira(r.at, 0.6); lastManjira = r.at; }
    else if (r.kind === "melodyAnswer") { playPhrase(melody ?? "sitar", r.at, beatLen() / 2, "backing"); lastShehnai = r.at; }
    else if (r.kind === "droneSwell") {
      mixer.bus("drone").gain.setTargetAtTime(0.55 + r.level * 0.6, ctx.currentTime, 0.4);
      thekaLevel = r.level > 0.75 ? 3 : r.level > 0.45 ? 2 : 1;
    } else {
      // The short tihai needs about 16 sixteenths of lead; if the next Sam is closer, land on the one after.
      const lead = r.at - ctx.currentTime;
      playTihaiTo(lead < 16 * sixteenthDur(bpm) ? r.at + CYCLE16 * sixteenthDur(bpm) : r.at);
    }
  };
  const startPlayAlong = () => {
    mode = "tabla"; ui.setPressed("tabla", true);
    theka = true; ui.setPressed("theka", true);
    wake();
    // Starts at the next section at least 2.5 s away; each target follows the theka at its place in the cycle.
    const first = nextVibhagTime(ctx.currentTime + 2.5, start, bpm, TALA);
    const firstBeat = posAt(first, start, bpm, TALA).beat;
    chart = Array.from({ length: 16 * CHART_CYCLES }, (_, i) => ({ t: first + i * beatLen(), zone: CHART_ZONES[(firstBeat + i) % 16]!, result: null }));
    streak = 0; bestStreak = 0; result = null;
    ui.toast("Hit each ring as it closes");
  };
  ctl.setInstrument = (i) => { mode = i; };
  ctl.toggle = (name) => toggles[name]();
  ctl.cycleMelody = () => {
    const order: (MelodyInst | null)[] = [null, "shehnai", "sitar", "piano"];
    melody = order[(order.indexOf(melody) + 1) % order.length] ?? null;
    if (melody) wake();
    return melody ? melody[0]!.toUpperCase() + melody.slice(1) : "Off";
  };

  // Backing: theka on the active drum, shehnai phrase on every Sam.
  let nextBeat = Infinity;
  setInterval(() => {
    if (!clockOn()) return;
    const idle = ctx.currentTime - lastPlayed > IDLE_S && !theka && !melody && !chart && !drone && looper.state === "off";
    if (idle) { start = Infinity; nextBeat = Infinity; return; }
    const horizon = ctx.currentTime + 0.3;
    if (looper.state === "playing") {
      const from = Math.max(loopScheduledTo, absPosAt(ctx.currentTime));
      const to = absPosAt(horizon);
      for (const e of looper.eventsBetween(from, to)) replay(e.instrument, e.stroke, start + e.abs * sixteenthDur(bpm), e.vel);
      loopScheduledTo = to;
    } else loopScheduledTo = -Infinity;
    if (theka && mode === "tabla") {
      const comp = thekaFor(thekaLevel);
      const from = Math.max(thekaScheduledTo, absPosAt(ctx.currentTime));
      const to = absPosAt(horizon);
      for (let k = Math.floor(from / CYCLE16); k <= Math.floor(to / CYCLE16); k++) {
        for (const h of comp.hits) {
          const abs = k * CYCLE16 + h.at;
          if (abs < from || abs >= to) continue;
          const at = start + abs * sixteenthDur(bpm);
          for (const st of h.strokes) playTabla(st, at, h.at === 0 ? 0.75 : h.accent ? 0.6 : 0.45, "backing");
        }
      }
      thekaScheduledTo = to;
    } else if (theka && mode === "dhol") {
      // Bhangra-style dhol chaal on the sixteenth grid: dagga (bass) on the pulse, tilli (treble) filling in.
      const from = Math.max(thekaScheduledTo, absPosAt(ctx.currentTime));
      const to = absPosAt(horizon);
      for (let unit = Math.floor(from / 8); unit <= Math.floor(to / 8); unit++) {
        for (const [off, head, vel] of DHOL_CHAAL) {
          const abs = unit * 8 + off;
          if (abs < from || abs >= to) continue;
          dhol(head, start + abs * sixteenthDur(bpm), abs % CYCLE16 === 0 ? 0.95 : vel, "backing");
        }
      }
      thekaScheduledTo = to;
    } else thekaScheduledTo = -Infinity;
    if (answering) for (const r of accompanist.tick(ctx.currentTime, nextSixteenthTime(ctx.currentTime, start, bpm), nextSamTime(ctx.currentTime, start, bpm, TALA))) react(r);
    while (nextBeat < horizon) {
      const t = nextBeat;
      const { beat, cycle } = posAt(t, start, bpm, TALA);
      if (beat === 0) { looper.onCycleStart(cycle); refreshLoopBtn(); }
      if ((beat === 0 || beat === 8) && melody) { playPhrase(melody, t, beatLen(), "backing"); lastShehnai = t; }
      const fresh = beat === 0 && cycle !== lastSamCycle;
      if (fresh) lastSamCycle = cycle;
      // The clock's very first Sam was already shown by wake().
      if (beat !== 0 || fresh) setTimeout(() => { if (beat === 0) samFlash = performance.now(); fx?.beat(beat, beat === 0); }, Math.max(0, (t - ctx.currentTime) * 1000));
      nextBeat += beatLen();
    }
  }, 50);

  // Recording: the canvas plus the mixed audio, as one clip.
  let rec: MediaRecorder | null = null;
  let recStarted = 0;
  if (typeof MediaRecorder === "undefined") ui.setEnabled("record", false, "Recording is not supported in this browser");
  ctl.record = () => {
    if (typeof MediaRecorder === "undefined") return;
    if (rec) { rec.stop(); return; }
    const out = canvas.captureStream(30);
    mixer.recordTap?.stream.getAudioTracks().forEach((tr) => out.addTrack(tr));
    const mime = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
    const chunks: Blob[] = [];
    const r = new MediaRecorder(out, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined);
    r.ondataavailable = (e) => chunks.push(e.data);
    let playedAlong = chart !== null;
    const stopTimer = setInterval(() => {
      if (chart) playedAlong = true;
      ui.setRecording(true, (performance.now() - recStarted) / 1000);
    }, 250);
    r.onstop = () => {
      clearInterval(stopTimer);
      rec = null; ui.setRecording(false);
      void refit();
      const finished = result && result.t0 >= recStarted ? result : null;
      showRecordSheet(new Blob(chunks, { type: r.mimeType }), {
        mode: playedAlong || finished ? "playalong" : "jam",
        template: mode === "tabla" ? "Classical Baithak - Tabla" : "Classical Baithak - Dhol",
        ...(finished ? { grade: finished.grade, accuracy: Math.round(finished.acc * 100) } : {}),
      }, submitToGallery);
    };
    r.start(250); rec = r; recStarted = performance.now(); ui.setRecording(true, 0);
    setTimeout(() => { if (r.state === "recording") r.stop(); }, 30_000);
  };

  // Camera placement: the person stands centred, feet below the frame, hands reaching the drums.
  const cam = { s: 1, x: 0, y: 0, w: 0, h: 0 };
  let camVideoW = 0, camVideoH = 0;
  const layoutCamera = () => {
    camVideoW = video.videoWidth || 640; camVideoH = video.videoHeight || 480;
    Object.assign(cam, placeCamera(S, camVideoW, camVideoH));
  };
  /** Applies the current spec to the canvas, the instruments, the camera picture and the effects layer. */
  const layOutStage = () => {
    canvas.width = S.pxW; canvas.height = S.pxH;
    Object.assign(TABLA, S.tabla); Object.assign(DHOL, S.dhol); Object.assign(TANPURA, S.tanpura);
    Object.assign(SHEHNAI, { x: S.shehnai.x, y: S.shehnai.y, s: S.shehnai.w / shehnaiArt.w });
    layoutCamera();
  };
  layOutStage();
  /** Re-lays the stage when its space or the view changes. A recording keeps the shape it started with. */
  let fitting = false;
  const refit = async (): Promise<void> => {
    if (fitting || rec) return;
    fitting = true;
    try {
      for (let next = wantedSpec(); !rec && (next.pxW !== S.pxW || next.pxH !== S.pxH); next = wantedSpec()) {
        const painted = await paintBackdrop(BACKDROP, next);
        if (rec) return;
        S = next; backdrop = painted;
        layOutStage();
        fx?.resize(fxStage(S));
        // Hand positions and effects measured on the old stage would jump across the new one.
        detector = new StrikeDetector(hitTestStage);
        tracks.clear(); pops.length = 0;
      }
    } finally { fitting = false; }
  };
  const toStage = (nx: number, ny: number) => ({ x: cam.x + (1 - nx) * cam.w, y: cam.y + ny * cam.h });

  // Person cut-out: camera frame masked by the segmenter's person confidence.
  const person = document.createElement("canvas");
  const pg = person.getContext("2d")!;
  const maskCanvas = document.createElement("canvas");
  const mg = maskCanvas.getContext("2d")!;
  let maskData: ImageData | null = null;
  const onSeg = (res: ImageSegmenterResult) => {
    const masks = res.confidenceMasks;
    const m = masks?.[masks.length - 1];
    if (!m) return;
    if (maskCanvas.width !== m.width || maskCanvas.height !== m.height) {
      maskCanvas.width = m.width; maskCanvas.height = m.height;
      maskData = mg.createImageData(m.width, m.height);
    }
    const conf = m.getAsFloat32Array();
    const d = maskData!.data;
    for (let i = 0; i < conf.length; i++) {
      const a = Math.min(1, Math.max(0, ((conf[i] ?? 0) - 0.35) / 0.3));
      const k = i * 4;
      d[k] = 255; d[k + 1] = 255; d[k + 2] = 255; d[k + 3] = a * 255;
    }
    mg.putImageData(maskData!, 0, 0);
    // Bounds of the person in the mask, sampled every fourth row and column.
    let x0 = m.width, x1 = -1, y0 = m.height, y1 = -1, n = 0;
    for (let y = 0; y < m.height; y += 4) for (let x = 0; x < m.width; x += 4) {
      if ((conf[y * m.width + x] ?? 0) <= 0.5) continue;
      n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (n < 12) { maskBox.w = 0; maskBox.h = 0; }
    else { maskBox.x = x0 / m.width; maskBox.y = y0 / m.height; maskBox.w = (x1 + 4 - x0) / m.width; maskBox.h = (y1 + 4 - y0) / m.height; }
    maskBoxAt = performance.now();
  };
  /** The person's bounds in normalized camera coordinates (unmirrored), and when they were measured. */
  const maskBox = { x: 0, y: 0, w: 0, h: 0 };
  let maskBoxAt = -1e9;
  const personBox = { x: 0, y: 0, w: 0, h: 0 };
  const fingertips: { x: number; y: number }[] = [];
  const tipPool = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  /** Stage-px box of the cut-out, clamped to the niche; zero size when nobody is in frame. */
  const updatePersonBox = (now: number) => {
    personBox.w = 0; personBox.h = 0;
    if (!stream) return;
    let l: number, r: number, t: number, b: number;
    if (segmenter && now - maskBoxAt < 600) {
      if (maskBox.w <= 0) return;
      // The stage shows the camera mirrored.
      l = cam.x + (1 - maskBox.x - maskBox.w) * cam.w; r = cam.x + (1 - maskBox.x) * cam.w;
      t = cam.y + maskBox.y * cam.h; b = cam.y + (maskBox.y + maskBox.h) * cam.h;
    } else if (!segmenter && handsVisible > 0) {
      l = cam.x; r = cam.x + cam.w; t = cam.y; b = cam.y + cam.h;
    } else return;
    l = Math.max(l, S.niche.x); r = Math.min(r, S.niche.x + S.niche.w);
    t = Math.max(t, S.niche.y); b = Math.min(b, S.niche.y + S.niche.h);
    if (r - l < 60 || b - t < 60) return;
    personBox.x = l; personBox.y = t; personBox.w = r - l; personBox.h = b - t;
  };

  /**
   * `gestureAt` is the audio-clock time the gesture actually happened (from the camera capture or pointer
   * timestamp). The first hit plays at once and becomes Sam; later hits go through snapHit.
   */
  const strike = (x: number, y: number, vel: number, gestureAt?: number) => {
    const now = ctx.currentTime;
    const gestureT = Math.min(now, gestureAt ?? now);
    const when = (): number => (wake() ? now : snapHit(gestureT, now, start, bpm));
    // Manjira.
    if (Math.hypot(x - S.manjira.x, y - S.manjira.y) < S.manjira.r) {
      if (now - lastManjira < 0.15) return;
      lastManjira = now;
      const mt = when();
      manjira(mt, Math.min(1, vel));
      onPlayerNote("manjira", "ching", mt, gestureT, Math.min(1, vel), ["ching"]);
      pops.push({ x: S.manjira.x, y: S.manjira.y - 150, t0: performance.now(), text: "Ching", sub: "चिंग", color: CREAM });
      lastPlayerVoice = "manjira";
      fx?.hit(S.manjira.x, S.manjira.y, CREAM, Math.min(1, vel), "manjira");
      played();
      return;
    }
    // Shehnai.
    const sb = S.shehnai;
    if (x > sb.x && x < sb.x + sb.w && y > sb.y && y < sb.y + sb.h) {
      if (now - lastShehnai < beatLen() * 4) return;
      const t = when();
      playPhrase(tapInst(), t, beatLen() / 2, "player");
      onPlayerNote("melody", "phrase", t, gestureT, 0.7, ["phrase"]);
      lastShehnai = t;
      const inst = tapInst();
      pops.push({ x: sb.x + sb.w * 0.4, y: sb.y - 30, t0: performance.now(), text: inst[0]!.toUpperCase() + inst.slice(1), sub: MELODY_DEVA[inst], color: GOLD });
      fx?.hit(sb.x + sb.w * 0.62, sb.y + sb.h / 2, GOLD, 0.7, "melody");
      played();
      return;
    }
    // Drum skins.
    const p = main();
    const l = toLocal(p, x, y);
    const z = zoneAt(p.art, l.x, l.y);
    if (!z) return;
    if (now - (flash.get(z.id) ?? -9) < 0.11) return;
    flash.set(z.id, now);
    debug.drumHits++; debug.zone = z.id;
    // In play-along the stroke sounds at once so timing feels exact; in free jam it snaps to the beat.
    const snapped = when();
    const t = chart ? now : snapped;
    const v = Math.min(1, Math.max(0.35, vel));
    judgeHit(z.id, gestureT);
    const reach = shakeSkin(z.id, l.x, l.y, v, t);
    if (mode === "tabla") {
      const stroke = ZONE_STROKE[z.id] ?? "na";
      playTabla(stroke, t, v, "player", reach);
      onPlayerNote("tabla", stroke, t, gestureT, v, [stroke]);
    } else {
      const head = z.id === "zone-dhol-bass" ? "bass" : "treble";
      dhol(head, t, v, "player", reach);
      onPlayerNote("dhol", head, t, gestureT, v, [head === "bass" ? "ge" : "na"]);
    }
    const info = ZONE_SOUND[z.id];
    const color = info?.color ?? GOLD;
    const at = ZONE_LABEL_AT[z.id] ?? [l.x, l.y];
    pops.push({ x: p.x + at[0] * p.s, y: p.y + at[1] * p.s - 150, t0: performance.now(), text: info?.label ?? "", sub: info?.deva ?? "", color });
    // The 3D layer draws the shockwave, petals and sparks, and lights the player: bass from the waist, treble from the hand.
    const bass = z.id.startsWith("zone-baya") || z.id === "zone-dhol-bass";
    const kind: HitKind = mode === "dhol" ? "dhol" : bass ? "baya" : "dayan";
    lastPlayerVoice = bass ? "baya" : "dayan";
    fx?.hit(x, y, color, v, kind);
    played();
  };
  /** A stroke that sounded: feeds the ambient energy and clears the opening coach mark. */
  let coached = false;
  const played = () => {
    energy = Math.min(1, energy + 0.1);
    if (!coached) { coached = true; ui.toast(""); }
  };

  // Touch and mouse play: tap a drum skin, the manjira or the shehnai.
  canvas.addEventListener("pointerdown", (e) => {
    const r = canvas.getBoundingClientRect();
    const scale = Math.min(r.width / S.w, r.height / S.h);
    const x = (e.clientX - r.left - (r.width - S.w * scale) / 2) / scale;
    const y = (e.clientY - r.top - (r.height - S.h * scale) / 2) / scale;
    strike(x, y, 0.8, ctx.currentTime - Math.max(0, performance.now() - e.timeStamp) / 1000);
  });

  // Keyboard play, for laptops without a camera. The keys are shown on the drums (see showKeys).
  const showKeys = !stream && matchMedia("(hover: hover)").matches;
  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("[role='dialog']:not(.atui-start)")) return;
    if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
    const key = e.key.toLowerCase();
    const at = ctx.currentTime - Math.max(0, performance.now() - e.timeStamp) / 1000;
    if (key === "m") { strike(S.manjira.x, S.manjira.y, 0.8, at); return; }
    if (key === "n") { strike(S.shehnai.x + S.shehnai.w / 2, S.shehnai.y + S.shehnai.h / 2, 0.8, at); return; }
    const zone = STROKE_KEYS[mode][key], point = zone ? ZONE_LABEL_AT[zone] : undefined;
    if (point) strike(main().x + point[0] * main().s, main().y + (point[1] - 8) * main().s, 0.8, at);
  });

  // Ambient fireflies over the pond, only when the 3D layer (which has its own, with depth) is unavailable.
  const flies = fx ? [] : Array.from({ length: 40 }, () => ({ x: Math.random() * S.w, y: S.h * (0.25 + Math.random() * 0.7), p: Math.random() * 6, s: 0.4 + Math.random() }));

  /**
   * Per-hand strike detector, run once per NEW camera frame (requestVideoFrameCallback), with velocity
   * measured between capture timestamps. A strike fires on a fast downward flick that lands in a zone; the
   * hand then has to slow down or lift (re-arm) before it can strike again, so one flick is one stroke.
   */
  /** Fingertip trails for drawing, per hand. */
  const tracks = new Map<string, { trail: { x: number; y: number }[] }>();
  /** Names what is under a stage point, in the same order strike() resolves it. */
  const hitTestStage = (x: number, y: number): string | null => {
    if (Math.hypot(x - S.manjira.x, y - S.manjira.y) < S.manjira.r) return "manjira:ching";
    const sb = S.shehnai;
    if (x > sb.x && x < sb.x + sb.w && y > sb.y && y < sb.y + sb.h) return "shehnai:bell";
    const p = main();
    const l = toLocal(p, x, y);
    const z = zoneAt(p.art, l.x, l.y);
    return z ? `${mode}:${z.id}` : null;
  };
  let detector = new StrikeDetector(hitTestStage);
  let handsVisible = 0;
  let fitTimer = 0;
  new ResizeObserver(() => { clearTimeout(fitTimer); fitTimer = window.setTimeout(() => void refit(), 120); }).observe(stageEl);
  const processHands = (landmarks: { x: number; y: number }[][], labels: string[], capMs: number) => {
    const samples: HandSample[] = [];
    landmarks.forEach((lm, i) => {
      const tip = lm[8];
      if (!tip) return;
      const { x, y } = toStage(tip.x, tip.y);
      // Speed is read from the index and middle fingertips together, which halves single-landmark jitter.
      const mid = lm[12] ?? tip;
      const my = (y + toStage(mid.x, mid.y).y) / 2;
      const wrist = lm[0], knuckle = lm[9];
      const handPx = wrist && knuckle ? Math.hypot((wrist.x - knuckle.x) * cam.w, (wrist.y - knuckle.y) * cam.h) : REF_HAND;
      samples.push({ key: labels[i] || String(i), x, y, my, handPx, capMs });
    });
    debug.hands = samples.length;
    for (const st of detector.update(samples)) {
      debug.strikes++;
      const atAudio = ctx.currentTime - Math.max(0, performance.now() - st.capMs) / 1000;
      strike(st.x, st.y, st.vel, atAudio);
    }
    const seen = new Set(samples.map((h) => h.key));
    for (const h of samples) {
      const tr = tracks.get(h.key) ?? { trail: [] };
      tr.trail.push({ x: h.x, y: h.y }); if (tr.trail.length > 14) tr.trail.shift();
      tracks.set(h.key, tr);
    }
    for (const key of [...tracks.keys()]) if (!seen.has(key)) tracks.delete(key);
    handsVisible = seen.size;
  };
  if (stream && hands) {
    const handsTask = hands;
    let lastMediaTime = -1;
    const onFrame = (capMs: number) => {
      debug.frames++; debug.videoW = video.videoWidth;
      const ts = performance.now();
      const res = handsTask.detectForVideo(video, ts);
      processHands(res.landmarks, res.handedness.map((h) => h[0]?.categoryName ?? ""), capMs);
      if (segmenter) segmenter.segmentForVideo(video, ts, onSeg);
    };
    if (typeof video.requestVideoFrameCallback === "function") {
      const tick = (_n: number, meta: VideoFrameCallbackMetadata) => {
        onFrame(meta.captureTime ?? meta.expectedDisplayTime);
        video.requestVideoFrameCallback(tick);
      };
      video.requestVideoFrameCallback(tick);
    } else {
      const poll = () => {
        if (video.readyState >= 2 && video.currentTime !== lastMediaTime) { lastMediaTime = video.currentTime; onFrame(performance.now()); }
        requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    }
  }
  let lastT = performance.now();

  const drawPlaced = (p: Placed, bounce = 0) => {
    const w = p.art.w * p.s, h = p.art.h * p.s;
    const k = 1 + bounce;
    g.drawImage(p.art.img, p.x + (w - w * k) / 2, p.y + (h - h * k), w * k, h * k);
  };

  const frame = () => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    if (video.videoWidth && (video.videoWidth !== camVideoW || video.videoHeight !== camVideoH)) layoutCamera();
    const W = S.w, H = S.h;
    // Everything below draws in stage units.
    g.setTransform(S.pxW / W, 0, 0, S.pxH / H, 0, 0);
    const ready = stream !== null && video.readyState >= 2;

    const live = clockOn();
    const pos = live ? posAt(Math.max(ctx.currentTime, start), start, bpm, TALA) : { cycle: 0, beat: -1, sixteenth: 0 };
    const beatPhase = live ? ((Math.max(ctx.currentTime, start) - start) / beatLen()) % 1 : 0;
    const samK = Math.max(0, 1 - (now - samFlash) / 900);

    // 1. Pichwai backdrop.
    g.drawImage(backdrop, 0, 0, W, H);

    // 2. A plain, softly lit arched niche behind the player, so the cut-out sits on a clean background.
    const { x: nx, y: ny, w: nw, h: nh } = S.niche;
    const niche = new Path2D();
    niche.moveTo(nx, ny + nh);
    niche.lineTo(nx, ny + nw / 2);
    niche.arc(nx + nw / 2, ny + nw / 2, nw / 2, Math.PI, 0);
    niche.lineTo(nx + nw, ny + nh);
    niche.closePath();
    const ng = g.createRadialGradient(nx + nw / 2, ny + nh * 0.42, 40, nx + nw / 2, ny + nh * 0.5, nh * 0.75);
    ng.addColorStop(0, "#3B2A6E"); ng.addColorStop(0.55, "#221650"); ng.addColorStop(1, "#140B2E");
    g.save(); g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 40;
    g.fillStyle = ng; g.fill(niche); g.restore();
    g.strokeStyle = hexA(GOLD, 0.75 + samK * 0.25); g.lineWidth = 6 + samK * 4; g.stroke(niche);
    g.strokeStyle = hexA(GOLD, 0.3); g.lineWidth = 2;
    g.save(); g.translate(nx + nw / 2, ny + nh / 2); g.scale(0.96, 0.975); g.translate(-(nx + nw / 2), -(ny + nh / 2)); g.stroke(niche); g.restore();
    const glow = g.createRadialGradient(W / 2, ny + nh * 0.38, 10, W / 2, ny + nh * 0.38, 260 + (1 - beatPhase) * 20 + samK * 80);
    glow.addColorStop(0, `rgba(255,214,120,${0.16 + samK * 0.18})`); glow.addColorStop(1, "rgba(255,214,120,0)");
    g.save(); g.clip(niche); g.fillStyle = glow; g.fillRect(nx, ny, nw, nh); g.restore();

    // Without a camera the arch would stand empty: a lotus floats there and opens with the playing.
    if (!stream) {
      const open = 0.82 + energy * 0.22 + samK * 0.08, lw = nw * 0.62 * open, lh = lw * (LOTUS_CROP.h / LOTUS_CROP.w);
      g.save(); g.shadowColor = hexA(LOTUS, 0.7); g.shadowBlur = 30 + samK * 50;
      g.drawImage(lotusArt.img, LOTUS_CROP.x, LOTUS_CROP.y, LOTUS_CROP.w, LOTUS_CROP.h, nx + (nw - lw) / 2, ny + nh * 0.5 - lh * 0.5 + Math.sin(now / 1400) * 6, lw, lh);
      g.restore();
    }

    // 3. The player: cut out into the painting (or a soft-edged window if segmentation is unavailable).
    if (ready) {
      if (person.width !== video.videoWidth) { person.width = video.videoWidth; person.height = video.videoHeight; }
      pg.globalCompositeOperation = "source-over";
      pg.clearRect(0, 0, person.width, person.height);
      pg.drawImage(video, 0, 0);
      pg.globalCompositeOperation = "destination-in";
      if (segmenter && maskCanvas.width) {
        pg.drawImage(maskCanvas, 0, 0, person.width, person.height);
      } else {
        const fe = pg.createRadialGradient(person.width / 2, person.height / 2, person.height * 0.3, person.width / 2, person.height / 2, person.height * 0.62);
        fe.addColorStop(0, "#000"); fe.addColorStop(1, "rgba(0,0,0,0)");
        pg.fillStyle = fe; pg.fillRect(0, 0, person.width, person.height);
      }
      g.save();
      g.translate(cam.x + cam.w, cam.y); g.scale(-1, 1);
      g.shadowColor = "rgba(255,200,90,0.85)"; g.shadowBlur = 28;
      g.drawImage(person, 0, 0, cam.w, cam.h);
      g.restore();
    }

    // 4. Fireflies.
    for (const f of flies) {
      f.p += dt * f.s; f.x += Math.cos(f.p) * 0.4; f.y += Math.sin(f.p * 1.3) * 0.3;
      g.globalAlpha = 0.35 + 0.35 * Math.sin(f.p * 3);
      g.fillStyle = "#FFE9A8"; g.beginPath(); g.arc(f.x, f.y, 2.5 * f.s + 1, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;

    // 5. Tanpura, with its strings shimmering on each pluck.
    drawPlaced(TANPURA);
    const sinceStart = ctx.currentTime - droneStart;
    if (sinceStart > 0) {
      const pluck = Math.floor(sinceStart / 1.2), age = sinceStart - pluck * 1.2;
      const xs = [[108, 102], [116, 114], [124, 126], [132, 138]][pluck % 4]!;
      g.save(); g.translate(TANPURA.x, TANPURA.y); g.scale(TANPURA.s, TANPURA.s);
      g.strokeStyle = `rgba(255,236,170,${Math.max(0, 1 - age / 1.1)})`; g.lineWidth = 6;
      g.shadowColor = GOLD; g.shadowBlur = 22;
      g.beginPath(); g.moveTo(xs[0]!, 92);
      for (let yy = 92; yy <= 742; yy += 26) g.lineTo(xs[0]! + (xs[1]! - xs[0]!) * ((yy - 92) / 650) + Math.sin(yy / 18 + now / 30) * 3 * (1 - age), yy);
      g.stroke(); g.restore();
    }

    // 6. Shehnai, glowing while it sings.
    const shK = ctx.currentTime < lastShehnai ? 0 : Math.max(0, 1 - (ctx.currentTime - lastShehnai) / (beatLen() * 4.5));
    g.save(); g.shadowColor = GOLD; g.shadowBlur = 8 + shK * 50;
    drawPlaced(SHEHNAI, shK * 0.04); g.restore();

    // 7. Manjira (drawn in code): two brass cymbals on a cord, swinging on each strike.
    const mK = ctx.currentTime < lastManjira ? 0 : Math.max(0, 1 - (ctx.currentTime - lastManjira) / 0.6);
    g.save(); g.translate(S.manjira.x, S.manjira.y - 140);
    g.strokeStyle = "#D81B72"; g.lineWidth = 5;
    g.beginPath(); g.moveTo(-50, 80); g.quadraticCurveTo(0, -10, 50, 80); g.stroke();
    for (const side of [-1, 1]) {
      g.save(); g.translate(side * 46, 140); g.rotate(side * (0.25 + mK * 0.35));
      const cg = g.createRadialGradient(-12, -10, 4, 0, 0, 62);
      cg.addColorStop(0, "#FFF1B8"); cg.addColorStop(0.45, "#E2A32A"); cg.addColorStop(1, "#7A4E00");
      g.fillStyle = cg; g.strokeStyle = "#140B2E"; g.lineWidth = 3.5;
      g.shadowColor = GOLD; g.shadowBlur = 10 + mK * 45;
      g.beginPath(); g.ellipse(0, 0, 58, 50, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      g.shadowBlur = 0; g.fillStyle = "#8A5A00";
      g.beginPath(); g.ellipse(0, 0, 18, 15, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      g.restore();
    }
    g.restore();

    // The two side instruments are playable; their names say so.
    g.textAlign = "center"; g.font = "700 27px system-ui"; g.lineWidth = 6;
    g.strokeStyle = "rgba(20,11,46,.8)"; g.fillStyle = hexA(CREAM, 0.92);
    const melodyName = tapInst()[0]!.toUpperCase() + tapInst().slice(1);
    for (const [name, lx, ly] of [[showKeys ? "Manjira M" : "Manjira", S.manjira.x, S.manjira.y + 88], [showKeys ? `${melodyName} N` : melodyName, S.shehnai.x + S.shehnai.w * 0.45, S.shehnai.y + S.shehnai.h + 34]] as const) {
      g.strokeText(name, lx, ly); g.fillText(name, lx, ly);
    }

    // 8. The main drum: artwork, zone glow, membrane ripples and labels.
    const p = main();
    const lastHit = Math.max(...p.art.zones.map((z) => flash.get(z.id) ?? -9));
    // The drum gives under the hand and settles on its gaddi like a damped spring.
    const sinceHit = Math.max(0, ctx.currentTime - lastHit);
    const bounce = sinceHit < 0.6 ? -0.03 * Math.exp(-sinceHit * 10) * Math.cos(sinceHit * 42) : 0;
    g.save(); g.shadowColor = "rgba(0,0,0,.55)"; g.shadowBlur = 40; g.shadowOffsetY = 18;
    drawPlaced(p, bounce); g.restore();
    g.save(); g.translate(p.x, p.y); g.scale(p.s, p.s);
    g.globalCompositeOperation = "lighter";
    for (const z of p.art.zones) {
      const k = Math.max(0, 1 - (ctx.currentTime - (flash.get(z.id) ?? -9)) / 0.35);
      if (k <= 0) continue;
      g.fillStyle = hexA(ZONE_SOUND[z.id]?.color ?? GOLD, 0.55 * k);
      g.fill(z.path, z.rule);
    }
    // Backing strokes: a softer glow and a single ring, timed to the audio clock.
    for (let i = softHits.length - 1; i >= 0; i--) {
      const sh = softHits[i]!;
      const age = ctx.currentTime - sh.t;
      if (age > 0.3) { softHits.splice(i, 1); continue; }
      if (age < 0) continue;
      const zone = p.art.zones.find((z) => z.id === sh.zone);
      if (!zone) continue;
      g.fillStyle = hexA(ZONE_SOUND[sh.zone]?.color ?? GOLD, 0.3 * sh.v * (1 - age / 0.3));
      g.fill(zone.path, zone.rule);
      if (!sh.shown) {
        sh.shown = true;
        const at = ZONE_LABEL_AT[sh.zone];
        if (at) shakeSkin(sh.zone, at[0], at[1], sh.v * 0.6, sh.t);
      }
    }
    g.globalCompositeOperation = "source-over";
    for (const name of HEAD_NAMES) if (HEADS[name].mode === mode) drawMembrane(g, skins[name], HEADS[name].head, ctx.currentTime, GOLD, HEADS[name].push);
    if (chart && p === TABLA) {
      for (const n of chart) {
        const lead = n.t - ctx.currentTime;
        if (n.result || lead > CUE_LEAD || lead < -GOOD) continue;
        const at = ZONE_LABEL_AT[n.zone];
        const zone = p.art.zones.find((z) => z.id === n.zone);
        if (!at || !zone) continue;
        const k = Math.max(0, lead / CUE_LEAD);
        if (k < 0.3) { g.fillStyle = hexA(GOLD, 0.35 * (1 - k / 0.3)); g.fill(zone.path, zone.rule); }
        g.save(); g.shadowColor = GOLD; g.shadowBlur = 18;
        g.strokeStyle = hexA(k < 0.08 ? "#FFFFFF" : GOLD, 1 - k * 0.6); g.lineWidth = 7;
        g.beginPath(); g.ellipse(at[0], at[1] - 8, 30 + k * 190, (30 + k * 190) * 0.6, 0, 0, Math.PI * 2); g.stroke();
        g.restore();
      }
    }
    g.textAlign = "center";
    for (const z of p.art.zones) {
      const at = ZONE_LABEL_AT[z.id]; const info = ZONE_SOUND[z.id];
      if (!at || !info) continue;
      const k = Math.max(0, 1 - (ctx.currentTime - (flash.get(z.id) ?? -9)) / 0.5);
      g.font = `800 ${30 + k * 8}px system-ui`;
      const dark = ON_SYAHI.has(z.id);
      g.lineWidth = 5; g.strokeStyle = dark ? "rgba(20,11,46,.75)" : "rgba(255,248,230,.85)"; g.strokeText(info.label, at[0], at[1]);
      g.fillStyle = dark ? "#FFF3D6" : "#2A1238"; g.fillText(info.label, at[0], at[1]);
    }
    if (showKeys) for (const cap of KEY_CAPS[mode]) {
      const zone = STROKE_KEYS[mode][cap.key]!;
      const k = Math.max(0, 1 - (ctx.currentTime - (flash.get(zone) ?? -9)) / 0.18);
      g.fillStyle = k > 0 ? GOLD : "#FFF8E6"; g.strokeStyle = "#140B2E"; g.lineWidth = 3;
      g.beginPath(); g.roundRect(cap.x - 21, cap.y - 21 + k * 3, 42, 42, 10); g.fill(); g.stroke();
      g.fillStyle = "#2A1238"; g.font = "800 25px system-ui"; g.fillText(cap.key.toUpperCase(), cap.x, cap.y + 9 + k * 3);
      g.font = "700 22px system-ui"; g.lineWidth = 5; g.strokeStyle = "rgba(20,11,46,.85)";
      const name = ZONE_SOUND[zone]?.label ?? "";
      g.strokeText(name, cap.x, cap.y + 46); g.fillStyle = CREAM; g.fillText(name, cap.x, cap.y + 46);
    }
    g.restore();

    // 8b. The 3D effects layer: over the instruments, under the hands, bol pops and tala ring.
    if (fx) {
      energy *= Math.exp(-dt / 2);
      fingertips.length = 0;
      for (const { trail: tr } of tracks.values()) {
        const h = tr[tr.length - 1], slot = tipPool[fingertips.length];
        if (h && slot) { slot.x = h.x; slot.y = h.y; fingertips.push(slot); }
      }
      updatePersonBox(now);
      // The player bus carries every stroke the player makes; it is credited to the drum they struck last.
      const playerLevel = meters.player(2.2);
      levels.baya = Math.max(meters.baya(2.2), lastPlayerVoice === "baya" ? playerLevel : 0);
      levels.dayan = lastPlayerVoice === "dayan" ? playerLevel : 0;
      levels.manjira = lastPlayerVoice === "manjira" ? playerLevel : 0;
      levels.drone = meters.drone(3);
      levels.melody = meters.melody(2.2);
      fx.setEnergy(energy);
      fx.setPerson(personBox, fingertips);
      fx.setLevels(levels);
      fx.render(now);
      g.drawImage(fx.canvas, 0, 0, W, H);
    }

    // 9. Hands: glowing diya fingertips with trails; strikes on fast downward flicks.
    for (const { trail: tr } of tracks.values()) {
      for (let j = 1; j < tr.length; j++) {
        const a = tr[j - 1]!, b = tr[j]!;
        g.strokeStyle = `rgba(255,190,90,${(j / tr.length) * 0.8})`; g.lineWidth = (j / tr.length) * 16; g.lineCap = "round";
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      }
      const h = tr[tr.length - 1]!;
      g.save(); g.shadowColor = SAFFRON; g.shadowBlur = 40;
      g.fillStyle = "#FFE08A"; g.beginPath(); g.arc(h.x, h.y, 16, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.arc(h.x, h.y, 7, 0, Math.PI * 2); g.fill(); g.restore();
    }

    // 11. Bol pops.
    g.textAlign = "center";
    for (let i = pops.length - 1; i >= 0; i--) {
      const q = pops[i]!; const k = (now - q.t0) / 800;
      if (k > 1) { pops.splice(i, 1); continue; }
      const y = q.y - k * 70, sc = 1 + Math.min(1, k * 6) * 0.15 - k * 0.1;
      g.globalAlpha = 1 - k * k;
      g.font = `800 ${Math.round(68 * sc)}px Georgia, serif`;
      g.lineWidth = 8; g.strokeStyle = "rgba(20,11,46,.8)"; g.strokeText(q.text, q.x, y); g.fillStyle = q.color; g.fillText(q.text, q.x, y);
      g.font = `700 ${Math.round(44 * sc)}px system-ui`;
      g.strokeText(q.sub, q.x, y + 52); g.fillStyle = CREAM; g.fillText(q.sub, q.x, y + 52);
      g.globalAlpha = 1;
    }

    // 11b. Play-along: misses, count-in, streak and the result card.
    if (chart) {
      for (const n of chart) if (!n.result && ctx.currentTime - latency > n.t + GOOD) { n.result = "miss"; judge("miss", n.zone); }
      const notes = chart;
      if (notes.every((n) => n.result)) finishChart(notes);
      else {
        const first = notes[0]!.t, toGo = first - ctx.currentTime;
        g.textAlign = "center";
        if (toGo > 0 && toGo <= beatLen() * 4) {
          const c = Math.ceil(toGo / beatLen());
          g.font = "800 150px Georgia, serif"; g.lineWidth = 10; g.strokeStyle = "rgba(20,11,46,.8)";
          g.strokeText(String(c), W / 2, S.messageY - 15); g.fillStyle = GOLD; g.fillText(String(c), W / 2, S.messageY - 15);
        }
      }
    }
    if (result && now - result.t0 < 12_000) drawResult(g, S, result, Math.min(1, (now - result.t0) / 400));

    // 12. Tala ring: 16 beats of teentaal, Sam (X) and Khali (O), sweeping playhead.
    const { x: cx, y: cy, r: R } = S.ring;
    g.fillStyle = "rgba(20,11,46,.55)"; g.beginPath(); g.arc(cx, cy, R + 46, 0, Math.PI * 2); g.fill();
    g.strokeStyle = hexA(GOLD, 0.8); g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, R + 46, 0, Math.PI * 2); g.stroke();
    if (live) {
      const head = -Math.PI / 2 + ((pos.beat + beatPhase) / 16) * Math.PI * 2;
      g.strokeStyle = hexA(GOLD, 0.35); g.lineWidth = 10; g.beginPath(); g.arc(cx, cy, R, -Math.PI / 2, head); g.stroke();
    }
    for (let b = 0; b < 16; b++) {
      const a = -Math.PI / 2 + (b / 16) * Math.PI * 2;
      const on = b === pos.beat;
      const bx = cx + Math.cos(a) * R, by = cy + Math.sin(a) * R;
      g.save(); g.shadowColor = SAFFRON; g.shadowBlur = on ? 30 : 0;
      g.fillStyle = on ? "#FFE08A" : b === 0 ? LOTUS : b === 8 ? "#9FD4FF" : hexA(CREAM, 0.55);
      g.beginPath(); g.arc(bx, by, on ? 17 : b % 4 === 0 ? 11 : 7, 0, Math.PI * 2); g.fill(); g.restore();
      if (b === 0 || b === 8) {
        g.fillStyle = CREAM; g.font = "700 22px system-ui"; g.textAlign = "center";
        g.fillText(b === 0 ? "X" : "O", cx + Math.cos(a) * (R + 30), cy + Math.sin(a) * (R + 30) + 8);
      }
    }
    g.textAlign = "center"; g.fillStyle = CREAM;
    g.font = live ? "700 50px Georgia, serif" : "700 34px Georgia, serif";
    g.fillText(!live ? "Hit to start" : pos.beat === 0 ? "1 सम" : pos.beat === 8 ? "9 खाली" : String(pos.beat + 1), cx, cy + 4);
    g.font = "700 27px system-ui"; g.fillStyle = hexA(GOLD, 0.95);
    g.fillText(`${Math.round(bpm)} BPM`, cx, cy + 46);
    g.font = "600 24px system-ui"; g.fillStyle = hexA(CREAM, 0.8);
    g.fillText("Teentaal", cx, cy - 56);

    // 13. Title and watermark. Hints and the recording timer live in the dock, so the reel stays clean.
    // The garland hangs behind the title, so the title gets its own plaque. Play-along adds its score to it.
    g.fillStyle = "rgba(20,11,46,.86)"; g.strokeStyle = hexA(GOLD, 0.8); g.lineWidth = 2;
    g.beginPath(); g.roundRect(34, 34, 322, chart ? 200 : 116, [0, 0, 30, 0]); g.fill(); g.stroke();
    g.textAlign = "left"; g.fillStyle = GOLD; g.font = "700 44px Georgia, serif"; g.fillText("AirTaal", 52, 98);
    g.fillStyle = hexA(CREAM, 0.8); g.font = "600 18px system-ui"; g.fillText("music-orchestra-team.vercel.app", 53, 128);
    if (chart) {
      g.font = "700 28px system-ui"; g.fillStyle = CREAM;
      g.fillText(`Play-along ${chart.filter((n) => n.result).length}/${chart.length}`, 53, 176);
      g.fillStyle = GOLD; g.fillText(`Streak ${streak}`, 53, 214);
    }

    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  ui.toast(stream ? "Raise your hands, then flick a fingertip down onto a drum" : matchMedia("(hover: hover)").matches ? "Click the drums, or play them with the keys shown on them" : "Tap a drum, the manjira or the shehnai to play", 0);
}

/** The end-of-run card: drawn on the stage so it is part of any recording. */
function drawResult(g: CanvasRenderingContext2D, S: StageSpec, r: Result, k: number): void {
  const W = S.w, w = 820, h = 640, x = (W - w) / 2, y = (S.wide ? (S.h - h) / 2 : 560) + (1 - k) * 60;
  g.save(); g.globalAlpha = k;
  g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 50;
  g.fillStyle = "rgba(20,11,46,.92)"; g.beginPath(); g.roundRect(x, y, w, h, 36); g.fill();
  g.shadowBlur = 0; g.strokeStyle = GOLD; g.lineWidth = 4; g.stroke();
  g.strokeStyle = hexA(GOLD, 0.4); g.lineWidth = 2; g.beginPath(); g.roundRect(x + 16, y + 16, w - 32, h - 32, 26); g.stroke();
  g.textAlign = "center";
  g.fillStyle = GOLD; g.font = "600 26px system-ui"; g.fillText("PLAY-ALONG · TEENTAAL THEKA", W / 2, y + 74);
  g.save(); g.shadowColor = SAFFRON; g.shadowBlur = 40;
  g.fillStyle = r.grade === "S" ? "#FFE08A" : CREAM; g.font = "800 230px Georgia, serif"; g.fillText(r.grade, W / 2, y + 300);
  g.restore();
  g.fillStyle = CREAM; g.font = "700 56px system-ui"; g.fillText(`${Math.round(r.acc * 100)}% accuracy`, W / 2, y + 390);
  g.font = "600 32px system-ui";
  g.fillStyle = JUDGE_STYLE.perfect.color; g.fillText(`Perfect ${r.perfect}`, W / 2 - 240, y + 460);
  g.fillStyle = JUDGE_STYLE.good.color; g.fillText(`Good ${r.good}`, W / 2, y + 460);
  g.fillStyle = JUDGE_STYLE.miss.color; g.fillText(`Miss ${r.miss}`, W / 2 + 240, y + 460);
  g.fillStyle = GOLD; g.fillText(`Best streak ${r.best}`, W / 2, y + 520);
  g.fillStyle = hexA(CREAM, 0.7); g.font = "600 24px system-ui"; g.fillText("AirTaal · music-orchestra-team.vercel.app", W / 2, y + 590);
  g.restore();
}

/** Uploads a reel to the public gallery, only when the player presses Submit and ticks consent. */
const submitToGallery: Submit = async (blob, meta, onProgress) => {
  const { submitRecording } = await import("../gallery/client");
  return submitRecording(blob, meta, onProgress);
};

/** "#RRGGBB" plus alpha to an rgba() string. */
function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
