import { NoteBus } from "../engine/noteEvents";
import { TALAS, posAt } from "../engine/tala";
import { bolToStrokes } from "../instruments/bols";
import { DEFAULT_STAGE, computeLayout, toStage, type Layout } from "../layout/stageLayout";
// The fixture lives with the tests and is pulled into this dev-only chunk; nothing of it ships.
import fixture from "../../tests/fixtures/bodyframes/strike-right.json?raw";
import { elbow } from "../render/layers/body";
import { Stage } from "../render/stage";
import { BAITHAK } from "../templates/baithak";
import type { BodyFrame, Vec2 } from "../tracking/bodyFrame";
import { createReplayTracker } from "../tracking/replayTracker";

/**
 * Dev-only stage preview, opened with `?stage`. Renders the Stage on its own, with no camera and no audio.
 * The strike-right fixture plays through the replay tracker and gives the body; the hands and the note feed
 * are a scripted two-hand player, so what is measured here looks like real playing: the right hand strikes the
 * dayan on every eighth (the theka's stroke on the beat, Te between), the left plays Ge wherever the theka
 * has it, and in the last vibhag the two hands alternate sixteenths. The theka also sounds as backing, and a
 * drawn figure stands in for the camera picture.
 *
 *   ?stage              live, looping
 *   ?stage&t=10.92      frozen at that second, for screenshots; sets <html data-stage="ready"> when drawn
 *   ?stage&intensity=3  intensity level 0..3
 *   ?stage&novideo      no stand-in camera picture
 *   ?stage&fixedquality stay at full quality however slow the frames, for measuring
 *   ?stage&quality=4    start on a quality rung 0..4
 */

const TEMPLATE = BAITHAK;
const TALA = TALAS[TEMPLATE.tala];
const BEAT_S = 60 / TEMPLATE.bpm;
/** The fixture is 2 s long, which is exactly 3 beats at 90 bpm, so it loops on the grid. */
const LOOP_S = 2;
const FIXTURE_FPS = 30;
const SIXTEENTH_S = BEAT_S / 4;
/** How high a hand lifts between strikes, in stage pixels. */
const LIFT = 110;
const WARMUP_S = 3;
const STEP_S = 1 / 30;

/**
 * The fixture was framed for gesture tests on a 16:9 picture, where its body is far too large for the 9:16
 * stage. This re-frames its body onto the visual spec's reference player; the wrists are then replaced by the
 * scripted player's.
 */
const VIDEO_W = DEFAULT_STAGE.videoAspect * DEFAULT_STAGE.height;
const VIDEO_X0 = (DEFAULT_STAGE.width - VIDEO_W) / 2;
const body = (p: Vec2): Vec2 => ({ x: 0.5 + (p.x - 0.5) * 0.2504, y: 0.2568 + p.y * 0.444 });
/** A stage pixel back to normalized camera coordinates: toStage inverted for the default 16:9 view. */
const fromStage = (x: number, y: number): Vec2 => ({ x: (x - VIDEO_X0) / VIDEO_W, y: y / DEFAULT_STAGE.height });

function reframe(f: BodyFrame): BodyFrame {
  return {
    t: f.t,
    present: f.present,
    head: f.head && { nose: body(f.head.nose), leftEar: body(f.head.leftEar), rightEar: body(f.head.rightEar) },
    shoulders: f.shoulders && { l: body(f.shoulders.l), r: body(f.shoulders.r) },
    hips: f.hips && { l: body(f.hips.l), r: body(f.hips.r) },
    wrists: {},
    hands: {},
  };
}

const THEKA = TEMPLATE.patterns[1].flat();
const frac = (x: number): number => x - Math.floor(x);
/** The last vibhag, where the scripted player's hands alternate sixteenths. */
const busy = (beat: number): boolean => beat % TALA.beats >= TALA.beats - (TALA.vibhags.at(-1) ?? 0);
const lift = (phase: number): number => LIFT * Math.pow(Math.sin(Math.PI * phase), 0.8);

/**
 * Where the scripted player's wrists are at `now`: each hand falls onto its drum at its strike times and
 * lifts between them. `layout` gives the drums' places.
 */
function playHands(frame: BodyFrame, layout: Layout | null, now: number): BodyFrame {
  const dayan = layout?.dayan;
  const baya = layout?.baya;
  if (!dayan || !baya) return frame;
  const beat = now / BEAT_S;
  // Right hand: a strike every eighth, on the rim for the beat's Na and in the middle for the Te between.
  const eighth = Math.floor(beat * 2);
  const reach = (k: number) => (k % 2 === 0 ? 0.43 : 0) * dayan.scale;
  const phaseR = frac(beat * 2);
  const rx = dayan.center.x + reach(eighth) + (reach(eighth + 1) - reach(eighth)) * phaseR;
  // Left hand: on the beat, or on the two off sixteenths in the busy vibhag.
  const phaseL = busy(Math.floor(beat)) ? frac(beat * 2 + 0.5) : frac(beat);
  return {
    ...frame,
    wrists: {
      l: fromStage(baya.center.x - 0.2 * baya.scale, baya.center.y - 14 - lift(phaseL)),
      r: fromStage(rx, dayan.center.y - 14 - lift(phaseR)),
    },
  };
}

/** Draws a plain figure where the fixture's body is, as the unmirrored 16:9 picture a camera would give. */
export function drawStandIn(g: CanvasRenderingContext2D, f: BodyFrame): void {
  const { width, height } = g.canvas;
  g.setTransform(1, 0, 0, 1, 0, 0);
  const room = g.createLinearGradient(0, 0, 0, height);
  room.addColorStop(0, "#4b4452");
  room.addColorStop(0.55, "#2e2a38");
  room.addColorStop(1, "#1a1722");
  g.fillStyle = room;
  g.fillRect(0, 0, width, height);
  const lamp = g.createRadialGradient(width * 0.5, height * 0.3, 0, width * 0.5, height * 0.3, height * 0.6);
  lamp.addColorStop(0, "rgba(255,214,160,.28)");
  lamp.addColorStop(1, "rgba(255,214,160,0)");
  g.fillStyle = lamp;
  g.fillRect(0, 0, width, height);
  if (!f.head || !f.shoulders || !f.hips) return;

  // From here on, draw in stage pixels; the transform turns them into the raw (unmirrored) camera picture.
  const k = height / DEFAULT_STAGE.height;
  g.setTransform(-k, 0, 0, k, width + VIDEO_X0 * k, 0);
  const at = (p: Vec2) => toStage(p, DEFAULT_STAGE);
  const head = at(f.head.nose);
  const shL = at(f.shoulders.l);
  const shR = at(f.shoulders.r);
  const hipL = at(f.hips.l);
  const hipR = at(f.hips.r);
  // Limbs as thick as the body is wide: the numbers below are for the reference player's 188 px shoulders.
  const size = Math.hypot(shR.x - shL.x, shR.y - shL.y) / 188;
  const line = (w: number, ...pts: Vec2[]) => {
    g.lineWidth = w * size;
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.stroke();
  };
  const fill = g.createLinearGradient(0, 580, 0, 1540);
  fill.addColorStop(0, "#9A93A6");
  fill.addColorStop(1, "#5C566A");
  g.strokeStyle = fill;
  g.fillStyle = fill;
  g.lineCap = "round";
  g.lineJoin = "round";
  line(66, hipL, { x: hipL.x - 12 * size, y: hipL.y + 210 * size }, { x: hipL.x - 20 * size, y: hipL.y + 440 * size });
  line(66, hipR, { x: hipR.x + 12 * size, y: hipR.y + 210 * size }, { x: hipR.x + 20 * size, y: hipR.y + 440 * size });
  const joint = { x: 0, y: 0 };
  const arm = (sh: Vec2, wrist: Vec2 | undefined, side: -1 | 1) => {
    if (!wrist) return;
    const w = at(wrist);
    elbow(sh.x, sh.y, w.x, w.y, side, joint);
    line(50, sh, joint, w);
    g.beginPath();
    g.arc(w.x, w.y, 31 * size, 0, Math.PI * 2);
    g.fill();
  };
  arm(shL, f.wrists.l, -1);
  arm(shR, f.wrists.r, 1);
  g.lineWidth = 44 * size;
  g.beginPath();
  g.moveTo(shL.x, shL.y);
  g.lineTo(shR.x, shR.y);
  g.lineTo(hipR.x, hipR.y);
  g.lineTo(hipL.x, hipL.y);
  g.closePath();
  g.fill();
  g.stroke();
  line(38, { x: head.x, y: shL.y - 58 * size }, head);
  g.beginPath();
  g.arc(head.x, head.y, 64 * size, 0, Math.PI * 2);
  g.fill();
}

export async function mountStagePreview(root: HTMLElement): Promise<void> {
  const params = new URLSearchParams(location.search);
  const frozenAt = params.has("t") ? Number(params.get("t")) : null;
  const intensity = Math.min(3, Math.max(0, Math.round(Number(params.get("intensity") ?? 1)))) as 0 | 1 | 2 | 3;

  root.replaceChildren();
  root.style.cssText = "display:grid;place-items:center;height:100vh;background:#05061c;overflow:hidden";
  const host = document.createElement("div");
  host.style.cssText = "height:min(100vh, 100vw * 16 / 9);aspect-ratio:9/16";
  const readout = document.createElement("div");
  readout.style.cssText = "position:fixed;left:8px;top:8px;font:12px ui-monospace,monospace;color:#f7ebd3;opacity:.8";
  root.append(host, readout);

  const frames = (JSON.parse(fixture) as BodyFrame[]).map(reframe);
  const first = frames[0];
  if (!first) throw new Error("strike-right fixture is empty");

  const stage = await Stage.create(host, { width: 1080, height: 1920, adaptiveQuality: frozenAt === null && !params.has("fixedquality") });
  await stage.setTemplate(TEMPLATE);
  stage.setHud({ mode: "jam", intensity, recording: null });
  if (params.has("quality")) stage.debug.setQuality(Math.min(4, Math.max(0, Math.round(Number(params.get("quality"))))) as 0 | 1 | 2 | 3 | 4);

  const camera = document.createElement("canvas");
  camera.width = 1280;
  camera.height = 720;
  const cam = camera.getContext("2d")!;
  if (!params.has("novideo")) stage.setVideo(camera);

  const bus = new NoteBus();
  bus.on((e) => stage.onNote(e));
  let next = 0;
  /** Schedules every stroke up to `until`, a sixteenth at a time, the way the audio engine schedules ahead of the clock. */
  const schedule = (until: number) => {
    for (; next * SIXTEENTH_S <= until; next++) {
      const time = next * SIXTEENTH_S;
      const grid = posAt(time, 0, TEMPLATE.bpm, TALA);
      const beat = Math.floor(next / 4);
      const sixteenth = next % 4;
      const bol = THEKA[beat % THEKA.length] ?? "-";
      const strokes = sixteenth === 0 && bol !== "-" && bol !== "Tirakita" ? bolToStrokes(bol) : [];
      const player = (instrument: string, stroke: string, zoneId: string, velocity: number) =>
        bus.emitAt({ time, instrument, stroke, velocity, source: "player", zoneId, grid });
      for (const stroke of strokes) {
        bus.emitAt({ time, instrument: TEMPLATE.layers.rhythm, stroke, bol, velocity: 0.7, source: "backing", grid });
        // The player plays the theka too: its dayan stroke with the right hand, its Ge with the left.
        if (stroke === "na") player("dayan", "na", "zone-dayan-rim", 0.9);
        if (stroke === "tin") player("dayan", "tin", "zone-dayan-center", 0.8);
        if (stroke === "ge") player("baya", "ge", "zone-baya-open", 0.85);
      }
      if (sixteenth === 2) player("dayan", "te", "zone-dayan-syahi", 0.6);
      if (busy(beat) && sixteenth % 2 === 1) player("baya", "ke", "zone-baya-syahi", 0.6);
    }
  };

  let layout: Layout | null = null;
  const step = (body: BodyFrame, now: number) => {
    const frame = playHands(body, layout, now);
    layout = computeLayout(frame, TEMPLATE, layout, stage.view);
    schedule(now + 0.1);
    stage.update(frame, layout, posAt(now, 0, TEMPLATE.bpm, TALA), now);
    bus.flush(now);
  };

  Object.assign(window, { __stage: stage });

  if (frozenAt !== null) {
    // Deterministic: replay the last seconds in fixed steps without drawing, then draw the one frame asked for.
    const frameAt = (t: number): BodyFrame => {
      const i = Math.min(frames.length - 1, Math.floor((t % LOOP_S) * FIXTURE_FPS));
      return { ...frames[i]!, t: t * 1000 };
    };
    stage.autoRender = false;
    for (let t = Math.max(0, frozenAt - WARMUP_S); t < frozenAt - 1e-6; t += STEP_S) step(frameAt(t), t);
    drawStandIn(cam, playHands(frameAt(frozenAt), layout, frozenAt));
    stage.autoRender = true;
    step(frameAt(frozenAt), frozenAt);
    // Text swapped on the last step is laid out off the main thread; wait for it, then draw again.
    await stage.debug.settled();
    step(frameAt(frozenAt), frozenAt);
    document.documentElement.dataset.stage = "ready";
    return;
  }

  let latest: BodyFrame = first;
  const tracker = createReplayTracker(frames);
  const t0 = performance.now();
  let loop = -1;
  let frameCount = 0;
  let windowStart = t0;
  const tick = () => {
    const wall = performance.now();
    const now = (wall - t0) / 1000;
    // The replay plays once; start it again at the top of every loop so it stays on the grid.
    if (Math.floor(now / LOOP_S) !== loop) {
      loop = Math.floor(now / LOOP_S);
      void tracker.start(document.createElement("video"), (f) => (latest = f));
    }
    drawStandIn(cam, playHands(latest, layout, now));
    step(latest, now);
    frameCount++;
    if (wall - windowStart >= 1000) {
      const fps = (frameCount * 1000) / (wall - windowStart);
      readout.textContent = `${fps.toFixed(1)} fps, ${stage.debug.drawCalls()} draw calls, quality ${stage.debug.quality()}`;
      Object.assign(window, { __stageFps: fps });
      frameCount = 0;
      windowStart = wall;
    }
    requestAnimationFrame(tick);
  };
  document.documentElement.dataset.stage = "ready";
  requestAnimationFrame(tick);
}
