import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import { Mixer } from "../engine/mixer";
import { TALAS, nextSixteenthTime, posAt, sixteenthDur } from "../engine/tala";
import { Scheduler } from "../engine/scheduler";
import { createTablaVoice } from "../instruments/synth/tabla";
import { createTanpuraVoice } from "../instruments/synth/tanpura";
import { bolToStrokes, type Bol } from "../instruments/bols";

const W = 1080, H = 1920, BPM = 90, KEY = 277.18;
const TALA = TALAS.teentaal;
const THEKA: Bol[] = ["Dha", "Dhin", "Dhin", "Dha", "Dha", "Dhin", "Dhin", "Dha", "Dha", "Tin", "Tin", "Ta", "Ta", "Dhin", "Dhin", "Dha"];
const DEVA: Record<string, string> = { na: "ना", tin: "तिन", ge: "गे", Dha: "धा", Dhin: "धिं", Tin: "तिन", Ta: "ता" };

interface Drum { id: string; x: number; y: number; r: number; color: string; strokeFor: (dx: number, dy: number) => string }
const DRUMS: Drum[] = [
  { id: "baya", x: W * 0.3, y: H * 0.78, r: 190, color: "#7a3b12", strokeFor: () => "ge" },
  { id: "dayan", x: W * 0.7, y: H * 0.78, r: 150, color: "#c98a3a", strokeFor: (dx, dy) => (Math.hypot(dx, dy) < 70 ? "tin" : "na") },
];
interface Fx { x: number; y: number; t0: number; text: string; color: string }

export async function mountDemo(root: HTMLElement): Promise<void> {
  root.innerHTML = `
    <div id="start" style="position:fixed;inset:0;display:grid;place-items:center;background:radial-gradient(#2a1240,#0a0614);color:#f7e7c4;font-family:system-ui;text-align:center">
      <div><h1 style="font-size:64px;margin:0;color:#ffb347">AirTaal</h1>
      <p>Play tabla in the air. Strike the drums with your hands.</p>
      <button id="go" style="font-size:28px;padding:16px 40px;border-radius:40px;border:0;background:#ffb347;cursor:pointer">Start</button>
      <p style="opacity:.7;font-size:14px">Your camera stays on your device. Nothing is uploaded.</p><p id="err" style="color:#ff6b6b"></p></div></div>
    <canvas id="c" width="${W}" height="${H}" style="height:100vh;display:block;margin:auto;background:#0a0614"></canvas>
    <div style="position:fixed;bottom:20px;left:50%;transform:translateX(-50%);display:flex;gap:12px">
      <button id="theka" style="font-size:18px;padding:10px 20px;border-radius:30px">Theka on/off</button>
      <button id="rec" style="font-size:18px;padding:10px 20px;border-radius:30px;background:#e63946;color:#fff;border:0">● Record</button>
    </div>`;
  const canvas = root.querySelector<HTMLCanvasElement>("#c")!;
  const g = canvas.getContext("2d")!;
  root.querySelector<HTMLButtonElement>("#go")!.onclick = async () => {
    try {
      await run(root, canvas, g);
      root.querySelector<HTMLDivElement>("#start")!.remove();
    } catch (e) {
      root.querySelector("#err")!.textContent = `Could not start: ${(e as Error).message}`;
    }
  };
}

async function run(root: HTMLElement, canvas: HTMLCanvasElement, g: CanvasRenderingContext2D): Promise<void> {
  const ctx = new AudioContext();
  await ctx.resume();
  const mixer = new Mixer(ctx);
  const tabla = createTablaVoice(KEY);
  createTanpuraVoice(KEY).start(ctx, mixer.bus("drone"), ctx.currentTime + 0.1);
  const start = ctx.currentTime + 0.2;

  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, facingMode: "user" } });
  const video = document.createElement("video");
  video.srcObject = stream; video.muted = true; video.playsInline = true;
  await video.play();

  const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
  const hands = await HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: "/mediapipe/hand_landmarker.task", delegate: "GPU" },
    runningMode: "VIDEO", numHands: 2,
  });

  const fx: Fx[] = [];
  const hits = new Map<string, number>();
  let theka = false;
  const sched = new Scheduler(() => ctx.currentTime);
  sched.start();
  const d = sixteenthDur(BPM);
  // Backing theka: one bol per beat, scheduled a cycle at a time.
  let nextBeat = start;
  setInterval(() => {
    while (nextBeat < ctx.currentTime + 0.3) {
      const t = nextBeat;
      const beat = posAt(t, start, BPM, TALA).beat;
      if (theka) for (const s of bolToStrokes(THEKA[beat] ?? "-")) tabla.play(ctx, mixer.bus("rhythm"), t, s, beat === 0 ? 0.8 : 0.5);
      nextBeat += d * 4;
    }
  }, 50);
  root.querySelector<HTMLButtonElement>("#theka")!.onclick = () => { theka = !theka; };

  // Recording: canvas + mixed audio into one clip.
  let rec: MediaRecorder | null = null;
  const recBtn = root.querySelector<HTMLButtonElement>("#rec")!;
  recBtn.onclick = () => {
    if (rec) { rec.stop(); return; }
    const out = canvas.captureStream(30);
    mixer.recordTap?.stream.getAudioTracks().forEach((tr) => out.addTrack(tr));
    const mime = ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
    const chunks: Blob[] = [];
    rec = new MediaRecorder(out, mime ? { mimeType: mime } : undefined);
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(chunks, { type: rec?.mimeType }));
      a.download = `airtaal.${mime.includes("mp4") ? "mp4" : "webm"}`;
      a.click(); rec = null; recBtn.textContent = "● Record";
    };
    rec.start(); recBtn.textContent = "■ Stop";
    setTimeout(() => rec?.state === "recording" && rec.stop(), 30000);
  };

  const prev = new Map<number, { x: number; y: number; t: number }>();
  const strike = (x: number, y: number, vel: number) => {
    for (const drum of DRUMS) {
      const dx = x - drum.x, dy = y - drum.y;
      if (Math.hypot(dx, dy) > drum.r + 30) continue;
      const last = hits.get(drum.id) ?? 0;
      if (ctx.currentTime - last < 0.12) return;
      hits.set(drum.id, ctx.currentTime);
      const stroke = drum.strokeFor(dx, dy);
      const t = nextSixteenthTime(ctx.currentTime, start, BPM);
      tabla.play(ctx, mixer.bus("player"), t, stroke, Math.min(1, vel));
      fx.push({ x: drum.x, y: drum.y, t0: performance.now(), text: `${stroke.toUpperCase()}  ${DEVA[stroke] ?? ""}`, color: drum.id === "dayan" ? "#ffd166" : "#ff8c42" });
      return;
    }
  };

  const frame = () => {
    const now = performance.now();
    const res = video.readyState >= 2 ? hands.detectForVideo(video, now) : null;
    // Background: mirrored camera, cover-fit into 9:16, with warm vignette.
    const s = Math.max(W / video.videoWidth, H / video.videoHeight);
    const vw = video.videoWidth * s, vh = video.videoHeight * s;
    g.save(); g.translate(W, 0); g.scale(-1, 1);
    g.drawImage(video, (W - vw) / 2, (H - vh) / 2, vw, vh); g.restore();
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.75);
    vg.addColorStop(0, "rgba(20,5,30,0)"); vg.addColorStop(1, "rgba(40,8,50,0.85)");
    g.fillStyle = vg; g.fillRect(0, 0, W, H);

    // Tala ring: 16 beats, Sam (X) and Khali (O), playhead.
    const pos = posAt(Math.max(ctx.currentTime, start), start, BPM, TALA);
    const cx = W / 2, cy = 260, R = 170;
    for (let b = 0; b < 16; b++) {
      const a = -Math.PI / 2 + (b / 16) * Math.PI * 2;
      const on = b === pos.beat;
      g.beginPath(); g.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, on ? 18 : 10, 0, Math.PI * 2);
      g.fillStyle = on ? "#ffd166" : b === 0 ? "#ff6b6b" : b === 8 ? "#6ec6ff" : "rgba(247,231,196,.5)";
      g.shadowColor = "#ffb347"; g.shadowBlur = on ? 30 : 0; g.fill(); g.shadowBlur = 0;
    }
    g.fillStyle = "#f7e7c4"; g.font = "bold 44px system-ui"; g.textAlign = "center";
    g.fillText(pos.beat === 0 ? "X  सम" : pos.beat === 8 ? "O  खाली" : `${pos.beat + 1}`, cx, cy + 16);

    // Drums with glow on recent hits.
    for (const drum of DRUMS) {
      const age = (ctx.currentTime - (hits.get(drum.id) ?? -9)) * 1000;
      const pulse = Math.max(0, 1 - age / 300);
      g.beginPath(); g.ellipse(drum.x, drum.y, drum.r * (1 + pulse * 0.08), drum.r * 0.55, 0, 0, Math.PI * 2);
      g.fillStyle = drum.color; g.shadowColor = "#ffb347"; g.shadowBlur = 20 + pulse * 60; g.fill(); g.shadowBlur = 0;
      g.beginPath(); g.ellipse(drum.x, drum.y, drum.r * 0.42, drum.r * 0.23, 0, 0, Math.PI * 2);
      g.fillStyle = "#1c1410"; g.fill();
      g.strokeStyle = "#f2d49b"; g.lineWidth = 6; g.beginPath(); g.ellipse(drum.x, drum.y, drum.r, drum.r * 0.55, 0, 0, Math.PI * 2); g.stroke();
    }

    // Hands: fingertip trails and strike detection on downward speed.
    res?.landmarks.forEach((lm, i) => {
      const tip = lm[8]; if (!tip) return;
      const x = (1 - tip.x) * W, y = tip.y * H;
      const p = prev.get(i);
      if (p) {
        const vy = (y - p.y) / ((now - p.t) / 1000);
        if (vy > 1800) strike(x, y, vy / 4000);
      }
      prev.set(i, { x, y, t: now });
      g.beginPath(); g.arc(x, y, 22, 0, Math.PI * 2); g.fillStyle = "rgba(255,209,102,.9)";
      g.shadowColor = "#ffd166"; g.shadowBlur = 40; g.fill(); g.shadowBlur = 0;
    });

    // Hit effects: expanding rings and bol text.
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i]!; const k = (now - f.t0) / 700;
      if (k > 1) { fx.splice(i, 1); continue; }
      g.globalAlpha = 1 - k;
      g.strokeStyle = f.color; g.lineWidth = 8 * (1 - k);
      g.beginPath(); g.ellipse(f.x, f.y, 160 + k * 220, (160 + k * 220) * 0.55, 0, 0, Math.PI * 2); g.stroke();
      g.fillStyle = f.color; g.font = "bold 72px system-ui"; g.fillText(f.text, f.x, f.y - 200 - k * 80);
      g.globalAlpha = 1;
    }
    g.fillStyle = "rgba(247,231,196,.8)"; g.font = "32px system-ui"; g.textAlign = "right";
    g.fillText("AirTaal", W - 40, H - 40);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
