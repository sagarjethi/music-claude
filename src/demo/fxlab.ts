/**
 * Dev-only harness for fx3d.ts and ui.ts. Not part of the production build (fxlab.html is not a Vite input).
 *
 * Open /fxlab.html. Query flags: ?q=low (quality), ?rm=1 (reduced motion), ?start=1 (open the start screen),
 * ?auto=1 (start the groove), ?person=1 (show the stand-in player).
 * Lab keys: Q dayan, W baya, E dhol, R manjira, Y melody, B beat, S Sam, K Khali, Z perfect, X good, C miss,
 * A groove on or off, P player on or off. The dock keeps its own keys (T, D, 1 to 7, Space).
 * `window.__lab` exposes the fx layer, the ui and a pausable clock for scripted checks.
 */
import { createFx3D, type HitKind, type Judgement } from "./fx3d";
import { createUi, type ToggleName } from "./ui";

const W = 1080, H = 1920;
const GOLD = "#F2B544", SAFFRON = "#FF8C2A", CREAM = "#FFF3D6", LOTUS = "#FF6FA0";
const NICHE = { x: 220, y: 470, w: 640, h: 760 };
const SPOTS = { baya: [307, 1253], dayan: [827, 1253], dhol: [540, 1280], manjira: [930, 905], melody: [885, 529] } as const;
const COLORS: Record<HitKind, string> = { dayan: GOLD, baya: SAFFRON, dhol: SAFFRON, manjira: CREAM, melody: GOLD };
const THEKA = ["Dha", "Dhin", "Dhin", "Dha", "Dha", "Dhin", "Dhin", "Dha", "Dha", "Tin", "Tin", "Ta", "Ta", "Dhin", "Dhin", "Dha"];

const params = new URLSearchParams(location.search);
const app = document.querySelector<HTMLElement>("#app")!;
app.innerHTML = `
  <style>
    .lab{height:100%;display:flex}
    .lab-shell{flex:1;min-width:0;height:100dvh;display:flex;flex-direction:column;background:#0B0618}
    .lab-shell canvas{flex:1;min-height:0;width:100%;object-fit:contain;display:block;touch-action:manipulation}
    .lab-panel{width:300px;flex:none;overflow:auto;padding:14px;border-left:1px solid rgba(242,181,68,.34);background:#120a2a;font-size:13px}
    .lab-panel h2{margin:14px 0 6px;font:700 14px Georgia,serif;color:${GOLD}}
    .lab-panel h2:first-child{margin-top:0}
    .lab-row{display:flex;flex-wrap:wrap;gap:6px}
    .lab-row button{font:600 12.5px system-ui;padding:7px 10px;border-radius:8px;border:1px solid rgba(242,181,68,.4);background:#0B0618;color:${CREAM};cursor:pointer}
    .lab-row button[aria-pressed=true]{background:${GOLD};color:#140B2E}
    .lab-row kbd{opacity:.6;margin-left:4px;font:inherit}
    .lab-panel label{display:grid;grid-template-columns:62px 1fr 30px;align-items:center;gap:8px;margin:4px 0}
    .lab-panel input[type=range]{width:100%;accent-color:${GOLD}}
    .lab-stats{font:12px/1.5 ui-monospace,Menlo,monospace;white-space:pre;color:#cfc3ee}
    .lab-open{display:none;position:fixed;top:8px;right:8px;z-index:3;font:600 12px system-ui;padding:6px 10px;border-radius:8px;border:1px solid ${GOLD};background:#140B2E;color:${CREAM}}
    @media (max-width: 900px){
      .lab-panel{position:fixed;inset:0 0 0 auto;z-index:2;transform:translateX(100%);transition:transform .2s}
      .lab-panel[data-open=true]{transform:none}
      .lab-open{display:block}
    }
  </style>
  <div class="lab">
    <div class="lab-shell" id="shell"><canvas id="c" width="${W}" height="${H}"></canvas></div>
    <aside class="lab-panel" id="panel">
      <h2>Hits</h2><div class="lab-row" id="hits"></div>
      <h2>Tala</h2><div class="lab-row" id="tala"></div>
      <h2>Play-along</h2><div class="lab-row" id="judge"></div>
      <h2>Scene</h2><div class="lab-row" id="scene"></div>
      <h2>Energy and levels</h2><div id="sliders"></div>
      <h2>Frame</h2><div class="lab-stats" id="stats">-</div>
    </aside>
    <button class="lab-open" id="open">Lab</button>
  </div>`;

const canvas = app.querySelector<HTMLCanvasElement>("#c")!;
const g = canvas.getContext("2d")!;
const quality = params.get("q") === "low" ? "low" : "high";
const reducedMotion = params.get("rm") === "1";
const fx = createFx3D({ quality, reducedMotion });
const gl = fx?.canvas.getContext("webgl2") ?? null;

const image = (src: string) => { const i = new Image(); i.src = src; return i; };
const backdrop = image("/art/backdrop-baithak.svg"), tabla = image("/art/tabla-pair.svg");
const tanpura = image("/art/tanpura.svg"), shehnai = image("/art/shehnai.svg");

// -- State ------------------------------------------------------------------------------------------
const state = { auto: params.get("auto") === "1", person: params.get("person") === "1", fxOn: true, paused: false, energy: 0.3 };
const levels = { dayan: 0, baya: 0, drone: 0, melody: 0, manjira: 0 };
const manual = { drone: 0, melody: 0 };
const hands = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
const BOX = { x: 310, y: 540, w: 460, h: 690 };
const NO_BOX = { x: 0, y: 0, w: 0, h: 0 };
let vnow = 0, lastReal = performance.now(), beat = -1, nextBeatAt = 0, activity = 0;
let pointerHand: { x: number; y: number } | null = null;

const hit = (kind: HitKind, strength = 0.8, at?: readonly [number, number]) => {
  const [x, y] = at ?? SPOTS[kind];
  fx?.hit(x, y, COLORS[kind], strength, kind);
  if (kind !== "dhol") levels[kind] = Math.max(levels[kind], strength); else levels.baya = Math.max(levels.baya, strength);
  activity = Math.min(1, activity + 0.12);
};
const doBeat = (b: number) => fx?.beat(b, b === 0);
const judge = (r: Judgement) => { const s = r === "miss" ? SPOTS.baya : SPOTS.dayan; fx?.judge(s[0], s[1] - 60, r); };

// -- Lab panel --------------------------------------------------------------------------------------
const keymap = new Map<string, () => void>();
const addButton = (host: string, label: string, key: string, run: () => void, pressed?: () => boolean) => {
  const b = document.createElement("button");
  b.innerHTML = `${label}${key ? `<kbd>${key.toUpperCase()}</kbd>` : ""}`;
  const sync = () => { if (pressed) b.setAttribute("aria-pressed", String(pressed())); };
  b.onclick = () => { run(); sync(); };
  sync();
  if (key) keymap.set(key, () => { run(); sync(); });
  app.querySelector(`#${host}`)!.appendChild(b);
};
addButton("hits", "Dayan", "q", () => hit("dayan"));
addButton("hits", "Baya", "w", () => hit("baya"));
addButton("hits", "Dhol", "e", () => hit("dhol", 1));
addButton("hits", "Manjira", "r", () => hit("manjira"));
addButton("hits", "Melody", "y", () => hit("melody"));
addButton("tala", "Beat", "b", () => doBeat(1));
addButton("tala", "Sam", "s", () => doBeat(0));
addButton("tala", "Tali", "", () => doBeat(4));
addButton("tala", "Khali", "k", () => doBeat(8));
addButton("judge", "Perfect", "z", () => judge("perfect"));
addButton("judge", "Good", "x", () => judge("good"));
addButton("judge", "Miss", "c", () => judge("miss"));
addButton("scene", "Groove", "a", () => { state.auto = !state.auto; nextBeatAt = vnow; }, () => state.auto);
addButton("scene", "Player", "p", () => { state.person = !state.person; }, () => state.person);
addButton("scene", "Fx layer", "", () => { state.fxOn = !state.fxOn; }, () => state.fxOn);
addButton("scene", `Quality: ${quality}`, "", () => { params.set("q", quality === "high" ? "low" : "high"); location.search = params.toString(); });
addButton("scene", `Reduced motion: ${reducedMotion ? "on" : "off"}`, "", () => { params.set("rm", reducedMotion ? "0" : "1"); location.search = params.toString(); });
addButton("scene", "Start screen", "", () => ui.showStart());

const slider = (label: string, get: () => number, set: (v: number) => void) => {
  const row = document.createElement("label");
  row.innerHTML = `<span>${label}</span><input type="range" min="0" max="1" step="0.01" value="${get()}"><span>${get().toFixed(2)}</span>`;
  const input = row.querySelector("input")!;
  input.oninput = () => { set(Number(input.value)); row.lastElementChild!.textContent = Number(input.value).toFixed(2); };
  app.querySelector("#sliders")!.appendChild(row);
};
slider("Energy", () => state.energy, (v) => (state.energy = v));
slider("Drone", () => manual.drone, (v) => (manual.drone = v));
slider("Melody", () => manual.melody, (v) => (manual.melody = v));

const panel = app.querySelector<HTMLElement>("#panel")!;
app.querySelector<HTMLButtonElement>("#open")!.onclick = () => { panel.dataset.open = String(panel.dataset.open !== "true"); };
document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input")) return;
  keymap.get(e.key.toLowerCase())?.();
});

// -- The real dock and start screen, with stand-in handlers -----------------------------------------
const toggles: Record<ToggleName, boolean> = { tanpura: false, theka: false, accompany: true, playalong: false, loop: false, follow: true, reel: false };
const MELODIES = ["Off", "Shehnai", "Sitar", "Piano"];
let melodyIndex = 0, recTimer = 0, recSeconds = 0;
const ui = createUi(app.querySelector<HTMLElement>("#shell")!, {
  start: (mode) => new Promise((resolve, reject) => setTimeout(() => (mode === "camera" ? reject(new DOMException("blocked in the lab", "NotAllowedError")) : resolve()), 900)),
  setInstrument: (i) => ui.toast(i === "tabla" ? "Tabla: flick down onto a skin" : "Dhol: bass on the left, treble on the right"),
  toggle: (name) => {
    const on = (toggles[name] = !toggles[name]);
    if (name === "tanpura") manual.drone = on ? 0.6 : 0;
    if (name === "theka") { state.auto = on; nextBeatAt = vnow; }
    if (name === "playalong" && on) ui.toast("Hit each ring as it closes");
    if (name === "follow") ui.toast(on ? "Following your tempo: 104 BPM" : "Tempo held at 104 BPM");
    if (name === "loop") ui.toast(on ? "Loop recording from Sam... 3 2 1" : "Loop cleared");
    return on;
  },
  cycleMelody: () => {
    melodyIndex = (melodyIndex + 1) % MELODIES.length;
    manual.melody = melodyIndex ? 0.7 : 0;
    return MELODIES[melodyIndex]!;
  },
  record: () => {
    if (recTimer) { clearInterval(recTimer); recTimer = 0; ui.setRecording(false); ui.toast("Saved. Preview your reel"); return; }
    recSeconds = 0; ui.setRecording(true, 0);
    recTimer = window.setInterval(() => { recSeconds += 1; ui.setRecording(true, recSeconds); if (recSeconds >= 30) { clearInterval(recTimer); recTimer = 0; ui.setRecording(false); } }, 1000);
  },
});
ui.mountDock();
ui.setPressed("follow", true); ui.setPressed("accompany", true);
if (params.get("start") === "1") ui.showStart();
if (!fx) ui.toast("WebGL2 is not available: the fx layer is off", 0);

canvas.addEventListener("pointerdown", (e) => {
  const r = canvas.getBoundingClientRect();
  const scale = Math.min(r.width / W, r.height / H);
  const x = (e.clientX - r.left - (r.width - W * scale) / 2) / scale, y = (e.clientY - r.top - (r.height - H * scale) / 2) / scale;
  pointerHand = { x, y };
  const kind: HitKind = Math.hypot(x - SPOTS.manjira[0], y - SPOTS.manjira[1]) < 130 ? "manjira" : y < 640 && x > 700 ? "melody" : x < 540 ? "baya" : "dayan";
  hit(kind, 0.85, [x, y]);
});

// -- Frame ------------------------------------------------------------------------------------------
const times: number[] = [];
let statsAt = 0, frames = 0, fpsAt = performance.now(), fps = 0;

const drawStage = (now: number) => {
  if (backdrop.complete && backdrop.naturalWidth) g.drawImage(backdrop, 0, 0, W, H); else { g.fillStyle = "#0B1040"; g.fillRect(0, 0, W, H); }
  const { x: nx, y: ny, w: nw, h: nh } = NICHE;
  const niche = new Path2D();
  niche.moveTo(nx, ny + nh); niche.lineTo(nx, ny + nw / 2); niche.arc(nx + nw / 2, ny + nw / 2, nw / 2, Math.PI, 0); niche.lineTo(nx + nw, ny + nh); niche.closePath();
  const ng = g.createRadialGradient(nx + nw / 2, ny + nh * 0.42, 40, nx + nw / 2, ny + nh * 0.5, nh * 0.75);
  ng.addColorStop(0, "#3B2A6E"); ng.addColorStop(0.55, "#221650"); ng.addColorStop(1, "#140B2E");
  g.save(); g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 40; g.fillStyle = ng; g.fill(niche); g.restore();
  g.strokeStyle = "rgba(242,181,68,.75)"; g.lineWidth = 6; g.stroke(niche);

  if (state.person) {
    // A stand-in for the camera cut-out: head, torso and two arms reaching for the drums.
    const cx = BOX.x + BOX.w / 2;
    g.save(); g.shadowColor = "rgba(255,200,90,0.85)"; g.shadowBlur = 28;
    g.fillStyle = "#7d6a9e"; g.strokeStyle = "#7d6a9e"; g.lineCap = "round"; g.lineWidth = 62;
    g.beginPath(); g.arc(cx, BOX.y + BOX.h * 0.16, BOX.h * 0.12, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.roundRect(cx - BOX.w * 0.27, BOX.y + BOX.h * 0.33, BOX.w * 0.54, BOX.h * 0.7, 60); g.fill();
    for (const [i, h] of hands.entries()) { g.beginPath(); g.moveTo(cx + (i ? 1 : -1) * BOX.w * 0.22, BOX.y + BOX.h * 0.42); g.lineTo(h.x, h.y); g.stroke(); }
    g.restore();
    g.fillStyle = "#c9b6dc"; g.beginPath(); g.ellipse(cx, BOX.y + BOX.h * 0.16, BOX.h * 0.085, BOX.h * 0.1, 0, 0, Math.PI * 2); g.fill();
  }
  const place = (img: HTMLImageElement, x: number, y: number, s: number) => { if (img.complete && img.naturalWidth) g.drawImage(img, x, y, img.naturalWidth * s, img.naturalHeight * s); };
  place(tanpura, 4, 470, 0.8);
  if (shehnai.complete && shehnai.naturalWidth) g.drawImage(shehnai, 740, 470, 290, 290 * (shehnai.naturalHeight / shehnai.naturalWidth));
  place(tabla, 36, 1080, 1.12);

  // The fx layer goes here: after the instruments, before trails, pops and the tala ring.
  if (fx && state.fxOn) g.drawImage(fx.canvas, 0, 0);

  const cx = W / 2, cy = 250, R = 160;
  g.fillStyle = "rgba(20,11,46,.55)"; g.beginPath(); g.arc(cx, cy, R + 46, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(242,181,68,.8)"; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, R + 46, 0, Math.PI * 2); g.stroke();
  for (let b = 0; b < 16; b++) {
    const a = -Math.PI / 2 + (b / 16) * Math.PI * 2, on = b === beat;
    g.fillStyle = on ? "#FFE08A" : b === 0 ? LOTUS : b === 8 ? "#9FD4FF" : "rgba(255,243,214,.55)";
    g.beginPath(); g.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, on ? 17 : b % 4 === 0 ? 11 : 7, 0, Math.PI * 2); g.fill();
  }
  g.textAlign = "center"; g.fillStyle = CREAM; g.font = "700 44px Georgia, serif";
  g.fillText(beat < 0 ? "fx lab" : beat === 0 ? "सम" : beat === 8 ? "खाली" : String(beat + 1), cx, cy + 14);
  void now;
};

const tick = (advance: number) => {
  vnow += advance;
  const dt = advance / 1000;
  // Stand-in hands: resting over the drums, with a little life. A tap moves the nearer hand there.
  hands[0]!.x = 330 + Math.sin(vnow / 700) * 30; hands[0]!.y = 1180 + Math.cos(vnow / 520) * 46;
  hands[1]!.x = 760 + Math.sin(vnow / 610 + 2) * 60; hands[1]!.y = 1020 + Math.cos(vnow / 800) * 120;
  if (pointerHand) { const h = pointerHand.x < W / 2 ? hands[0]! : hands[1]!; h.x = pointerHand.x; h.y = pointerHand.y; }

  if (state.auto && vnow >= nextBeatAt) {
    beat = (beat + 1) % 16;
    nextBeatAt += 60000 / 90;
    if (nextBeatAt < vnow) nextBeatAt = vnow + 60000 / 90;
    doBeat(beat);
    const bol = THEKA[beat]!;
    if (bol === "Dha" || bol === "Dhin") hit("baya", beat === 0 ? 1 : 0.6, state.person ? undefined : SPOTS.baya);
    hit("dayan", beat === 0 ? 0.9 : 0.55);
    if (beat % 8 === 6) hit("manjira", 0.7);
    if (beat === 0 && manual.melody > 0) hit("melody", 0.7);
  }
  for (const k of ["dayan", "baya", "manjira"] as const) levels[k] *= Math.exp(-dt * 9);
  levels.drone = manual.drone * (0.8 + 0.2 * Math.sin(vnow / 900));
  levels.melody = manual.melody;
  activity *= Math.exp(-dt * 0.5);

  if (fx) {
    fx.setEnergy(Math.max(state.energy, activity));
    fx.setPerson(state.person ? BOX : NO_BOX, state.person ? hands : []);
    fx.setLevels(levels);
    const a = performance.now();
    fx.render(vnow);
    gl?.finish();
    times.push(performance.now() - a);
    if (times.length > 120) times.shift();
  }
  drawStage(vnow);
};

const loop = () => {
  const real = performance.now();
  const advance = Math.min(100, real - lastReal);
  lastReal = real;
  if (!state.paused) tick(advance);
  frames++;
  if (real - fpsAt >= 1000) { fps = (frames * 1000) / (real - fpsAt); frames = 0; fpsAt = real; }
  if (real - statsAt > 500 && times.length) {
    statsAt = real;
    const sorted = [...times].sort((p, q) => p - q);
    const avg = times.reduce((p, q) => p + q, 0) / times.length;
    app.querySelector("#stats")!.textContent =
      `fx render + gl.finish\navg ${avg.toFixed(2)} ms\np95 ${sorted[Math.floor(sorted.length * 0.95)]!.toFixed(2)} ms\nmax ${sorted[sorted.length - 1]!.toFixed(2)} ms\n${fps.toFixed(0)} fps, quality ${quality}${reducedMotion ? ", reduced motion" : ""}`;
  }
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);

/** Scripted access: pause the clock, step it, fire events, read frame times. */
const lab = {
  fx, ui, state, levels, manual, hit, beat: doBeat, judge,
  pause(on = true) { state.paused = on; lastReal = performance.now(); },
  step(ms: number, slices = Math.max(1, Math.round(ms / 16))) { for (let i = 0; i < slices; i++) tick(ms / slices); },
  frameTimes: () => [...times],
};
(window as unknown as { __lab: typeof lab }).__lab = lab;
