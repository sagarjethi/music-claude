import { CameraError, openCamera } from "../camera/camera";
import type { BodyFrame, Vec2 } from "../tracking/bodyFrame";
import { createMediaPipeTracker } from "../tracking/tracker";

/**
 * Dev-only BodyFrame recorder, opened with `?recordFrames`. Shows the mirrored camera with tracked points,
 * captures BodyFrames between Record and Stop, and downloads them as JSON for tests/fixtures/bodyframes/.
 * Nothing leaves the device: the file is saved locally by the browser.
 */
export function mountRecordFrames(root: HTMLElement): void {
  root.replaceChildren();
  root.style.cssText = "padding:24px;display:grid;gap:12px;align-content:start;justify-items:start;font:14px system-ui;color:#eee";
  root.innerHTML = `
    <h1 style="margin:0;font-size:20px">Record BodyFrames</h1>
    <p style="margin:0;opacity:.8">Your camera stays on your device. Nothing is uploaded.</p>
    <div style="display:flex;gap:8px;align-items:center">
      <button id="cam">Open camera</button>
      <button id="rec" disabled>Record</button>
      <span id="status"></span>
    </div>
    <canvas id="view" width="640" height="360" style="background:#111;max-width:100%"></canvas>`;
  const camBtn = root.querySelector<HTMLButtonElement>("#cam")!;
  const recBtn = root.querySelector<HTMLButtonElement>("#rec")!;
  const status = root.querySelector<HTMLSpanElement>("#status")!;
  const canvas = root.querySelector<HTMLCanvasElement>("#view")!;
  const g = canvas.getContext("2d")!;

  const tracker = createMediaPipeTracker();
  let captured: BodyFrame[] | null = null;

  const dot = (p: Vec2 | undefined, color: string, r = 5) => {
    if (!p) return;
    g.fillStyle = color;
    g.beginPath();
    g.arc(p.x * canvas.width, p.y * canvas.height, r, 0, Math.PI * 2);
    g.fill();
  };

  camBtn.onclick = async () => {
    camBtn.disabled = true;
    status.textContent = "Opening camera and loading models...";
    try {
      const { video } = await openCamera();
      await tracker.start(video, (f) => {
        captured?.push(f);
        g.save();
        g.translate(canvas.width, 0);
        g.scale(-1, 1); // mirrored preview to match BodyFrame space
        g.drawImage(video, 0, 0, canvas.width, canvas.height);
        g.restore();
        for (const p of [f.head?.nose, f.shoulders?.l, f.shoulders?.r, f.hips?.l, f.hips?.r]) dot(p, "#7dd3fc");
        dot(f.wrists.l, "#ff8c42", 8);
        dot(f.wrists.r, "#ffd166", 8);
        for (const h of [f.hands.l, f.hands.r]) h?.landmarks.forEach((p) => dot(p, "#ffffffaa", 2));
        status.textContent = `${tracker.fps} fps${captured ? `, recording ${captured.length} frames` : ""}`;
      }, (err) => {
        status.textContent = `Tracking stopped: ${err.message}`;
      });
      recBtn.disabled = false;
    } catch (err) {
      camBtn.disabled = false;
      status.textContent = err instanceof CameraError ? `Camera ${err.kind}: ${err.message}` : String(err);
    }
  };

  recBtn.onclick = () => {
    if (!captured) {
      captured = [];
      recBtn.textContent = "Stop and download";
      return;
    }
    const blob = new Blob([JSON.stringify(captured)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `bodyframes-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    captured = null;
    recBtn.textContent = "Record";
  };
}
