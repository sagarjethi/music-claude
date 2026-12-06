import { Color, LinearSRGBColorSpace, OrthographicCamera, Scene, WebGLRenderTarget, WebGLRenderer } from "three";
import { BloomEffect, EffectComposer, EffectPass, RenderPass } from "postprocessing";
import type { NoteEvent } from "../engine/noteEvents";
import { TALAS, type GridPos } from "../engine/tala";
import { DEFAULT_STAGE, toStage, type Layout, type StageView } from "../layout/stageLayout";
import type { Template } from "../templates/types";
import type { BodyFrame, Vec2 } from "../tracking/bodyFrame";
import { bolLabel } from "./devanagari";
import { BodyLayer } from "./layers/body";
import { BolPops, GlowBatch } from "./layers/effects";
import { Hud, type HudState } from "./layers/hud";
import { Instruments } from "./layers/instruments";
import { TalaRing } from "./layers/talaRing";
import { VideoWindow } from "./layers/video";
import { clamp, lerp } from "./math";
import { QualityLadder, type QualityStep } from "./quality";
import { preloadFonts } from "./text";
import { BLOOM_LAYER, STAGE_H, STAGE_W, Z, type FrameState, type Pt, type Theme, type ThemeHooks } from "./theme";
import { BAITHAK_THEME } from "./themes/baithak";

export type { HudState, Judgment } from "./layers/hud";

const THEMES: Record<string, Theme> = { [BAITHAK_THEME.id]: BAITHAK_THEME };

/** Shoulder width of the visual spec's reference player, in stage pixels. */
const REF_SHOULDER_W = 188;
/** Where the reference player's head sits; parallax is measured from it. */
const REF_HEAD_Y = 655;
const MAX_PARALLAX = 24;
const PARALLAX_SMOOTH_S = 0.2;
/** Bloom strength by intensity level (visual spec, "Intensity levels"; level 0 sits just under level 1). */
const BLOOM_STRENGTH = [0.45, 0.6, 0.9, 1.2] as const;
const BLOOM_THRESHOLD = 0.55;
const BLOOM_LEVELS = 5;
/** Where a bol pops beside its drum, in head widths from the head centre, and how far it tilts away. */
const POP_OUT = 0.63;
const POP_UP = 0.49;
const POP_TILT = 0.1;
/** Pop centres stay this far inside the frame, so the glyph clears the left edge and the platform's right rail. */
const POP_MIN_X = 170;
const POP_MAX_X = 880;
/** Backing strokes move the drums less than the player's own. */
const BACKING_STRENGTH = 0.45;
/** Quality rung 4 draws the scene at this fraction of the stage and upscales into the full-size canvas. */
const LOW_RES = 2 / 3;

export interface StageOptions {
  width: 1080;
  height: 1920;
  /** Step down the quality ladder when frames run slow. Default true. */
  adaptiveQuality?: boolean;
  /** Default: the user's prefers-reduced-motion setting. */
  reducedMotion?: boolean;
}

/**
 * Bloom fed only by the objects on BLOOM_LAYER: they are drawn alone into a half-resolution target, and that
 * is what gets thresholded and blurred. Unlike postprocessing's SelectiveBloomEffect, which masks with an
 * override depth material, this keeps every object's own shader, so instanced and shader-drawn light blooms
 * with its true shape. Everything on the layer is drawn in front of the player and the instruments, so
 * nothing needs to occlude it.
 */
class LayerBloomEffect extends BloomEffect {
  private readonly lights = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly clearColor = new Color();

  constructor(
    private readonly scene: Scene,
    private readonly camera: OrthographicCamera,
  ) {
    super({ mipmapBlur: true, levels: BLOOM_LEVELS, radius: 0.72, luminanceThreshold: BLOOM_THRESHOLD, luminanceSmoothing: 0.25, intensity: BLOOM_STRENGTH[1] });
  }

  override update(renderer: WebGLRenderer, _input: WebGLRenderTarget, deltaTime?: number): void {
    const mask = this.camera.layers.mask;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    this.camera.layers.set(BLOOM_LAYER);
    renderer.setRenderTarget(this.lights);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setClearColor(this.clearColor, alpha);
    this.camera.layers.mask = mask;
    super.update(renderer, this.lights, deltaTime);
  }

  override setSize(width: number, height: number): void {
    super.setSize(width, height);
    this.lights.setSize(Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2)));
  }

  override dispose(): void {
    super.dispose();
    this.lights.dispose();
  }
}

const EMPTY_FRAME: BodyFrame = { t: 0, present: false, wrists: {}, hands: {} };
const point = (): Pt => ({ x: 0, y: 0, ok: false });

/** Everything that depends on the template and is rebuilt by setTemplate. */
interface World {
  hooks: ThemeHooks;
  video: VideoWindow;
  body: BodyLayer;
  instruments: Instruments;
  ring: TalaRing;
  pops: BolPops;
  hud: Hud;
}

/**
 * The AirTaal stage: one orthographic three.js scene of 1080 x 1920 stage pixels, y down, that draws the
 * painted world, the player, the instruments, the tala ring, the effects and the watermark. The canvas is the
 * recording, so everything a clip shows is drawn here and nothing else is, and the canvas is 1080 x 1920 at
 * every quality rung.
 *
 * Feed it one `update` per display frame with the latest BodyFrame, its layout and the grid position, and
 * every sounded stroke through `onNote`. All animation runs on the `now` passed to `update` (audio-clock
 * seconds), so a frame is a pure function of what the stage has been fed.
 *
 * The stage owns the mapping from camera coordinates to stage pixels (`view`). Compute the layout and hit
 * tests with `stage.view`, so the drums, the hit zones, the hand marks and the camera picture all agree.
 */
export class Stage {
  readonly canvas: HTMLCanvasElement;
  readonly scene = new Scene();
  /** The frame being drawn. Layers and themes read it; only the stage writes it. */
  readonly state: FrameState;
  /** Soft light behind the player (stars, lotus glows, the light behind the head). */
  readonly glowBack = new GlowBatch(256, Z.backArt + 50, false);
  /** Soft light over the instruments (dust). Bloomed. */
  readonly glowFront = new GlowBatch(2048, Z.effects + 5, true);
  /** 0..1, set by the theme while the scene is dimmed; the bloom dims with it. */
  dim = 0;
  /** Draw at the end of every update. Turn off to advance the stage without paying for frames. */
  autoRender = true;

  /** Test and tooling hooks. */
  readonly debug = {
    /** The swell of an instrument's reaction group: 1 at rest, larger just after a strike. */
    reactionScale: (id: string): number => this.world?.instruments.reactionScale(id) ?? 1,
    /** Strings of the bol pops on screen. */
    bolLabels: (): string[] => this.world?.pops.visibleLabels([]) ?? [],
    /** Resolves when every text swap in flight has landed (they are laid out off the main thread). */
    settled: async (): Promise<void> => {
      await this.world?.ring.settled;
      await this.world?.pops.ready();
    },
    /** Draw calls of the last frame, every pass included. */
    drawCalls: (): number => this.renderer.info.render.calls,
    quality: (): QualityStep => this.ladder.step,
    /** Jumps to a quality rung, as the ladder would on slow frames. */
    setQuality: (step: QualityStep): void => {
      this.ladder.step = step;
      this.applyQuality();
    },
  };

  private readonly renderer: WebGLRenderer;
  private readonly camera: OrthographicCamera;
  private readonly composer: EffectComposer;
  private readonly bloom: LayerBloomEffect;
  private readonly ladder = new QualityLadder();
  private readonly adaptive: boolean;
  private world: World | null = null;
  private current: Template | null = null;
  /** Bumped by every setTemplate and by destroy, so a load that was overtaken knows to throw its work away. */
  private loadId = 0;
  private destroyed = false;
  private videoSource: HTMLVideoElement | HTMLCanvasElement | null = null;
  private hudState: HudState = { mode: "jam", intensity: 1, recording: null };
  private started = false;
  private lastBeat = -1;
  private lastCycle = -1;
  private lastSixteenth = -1;
  private beatAt = 0;
  private sixteenthAt = 0;
  private lastWall = 0;
  private bloomStrength: number = BLOOM_STRENGTH[1];
  /** The note being handled, so the theme's `locate` reuses its resolution instead of repeating it. */
  private noteInFlight: NoteEvent | null = null;
  private readonly spot = { x: 0, y: 0, scale: 0 };
  private hasSpot = false;

  /** Creates the stage and its canvas inside `host`, with fonts loaded and their glyph atlases built. */
  static async create(host: HTMLElement, opts: StageOptions): Promise<Stage> {
    await preloadFonts();
    return new Stage(host, opts);
  }

  private constructor(host: HTMLElement, opts: StageOptions) {
    this.adaptive = opts.adaptiveQuality ?? true;
    // preserveDrawingBuffer stays off: recording reads the canvas through captureStream, not readback.
    this.renderer = new WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: "high-performance" });
    // The art is authored in display space and composited the way the mockups composite it, so colours pass
    // through untouched rather than through a linear working space.
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(STAGE_W, STAGE_H, false);
    this.renderer.setClearColor(0x000000, 1);
    // One frame is several passes; the stage resets the counters itself so draw calls are counted per frame.
    this.renderer.info.autoReset = false;
    this.canvas = this.renderer.domElement;
    this.canvas.style.cssText = "display:block;width:100%;height:100%;object-fit:contain";
    host.append(this.canvas);

    // Stage pixels with y down: (0, 0) is the top left corner, like every number in the visual spec.
    this.camera = new OrthographicCamera(0, STAGE_W, 0, STAGE_H, -10, 10);
    this.composer = new EffectComposer(this.renderer, { depthBuffer: false, stencilBuffer: false, multisampling: 0 });
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new LayerBloomEffect(this.scene, this.camera);
    this.composer.addPass(new EffectPass(this.camera, this.bloom));
    this.composer.setSize(STAGE_W, STAGE_H, false);

    this.scene.add(this.glowBack.mesh, this.glowFront.mesh);
    this.state = {
      now: 0,
      dt: 0,
      pos: { cycle: 0, beat: 0, sixteenth: 0 },
      beats: 16,
      beatDur: 60 / 90,
      beatAge: 0,
      cyclePhase: 0,
      intensity: 1,
      frame: EMPTY_FRAME,
      layout: {},
      view: DEFAULT_STAGE,
      present: false,
      head: point(),
      shoulderL: point(),
      shoulderR: point(),
      wristL: point(),
      wristR: point(),
      bodyScale: 1,
      parallaxX: 0,
      parallaxY: 0,
      quality: 0,
      reducedMotion: opts.reducedMotion ?? (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches),
    };
  }

  /** How camera coordinates map to stage pixels. Pass it to computeLayout and use toStage with it for hit tests. */
  get view(): StageView {
    return this.state.view;
  }

  /** Sets the camera's real aspect ratio. The stage itself is always 1080 x 1920. */
  setView(view: StageView): void {
    if (view.width !== STAGE_W || view.height !== STAGE_H) throw new RangeError(`The stage is ${STAGE_W} x ${STAGE_H}`);
    if (!(view.videoAspect > 0) || !Number.isFinite(view.videoAspect)) throw new RangeError("videoAspect must be a finite number > 0");
    this.state.view = { ...view };
  }

  /** The template on stage. Throws before the first setTemplate. */
  get template(): Template {
    if (!this.current) throw new Error("Stage has no template yet; await setTemplate first");
    return this.current;
  }

  /**
   * Loads the template's art and theme and swaps the whole world over to it. Safe to call again before an
   * earlier call has finished (the last call wins) and safe against destroy during the load; if anything
   * fails to load, what was built is disposed and the error is rethrown, leaving the stage empty.
   */
  async setTemplate(t: Template): Promise<void> {
    const theme = THEMES[t.visual];
    if (!theme) throw new Error(`No render theme "${t.visual}" for template ${t.id}`);
    const load = ++this.loadId;
    this.disposeWorld();
    this.current = t;
    this.state.beats = TALAS[t.tala].beats;
    this.state.beatDur = 60 / t.bpm;

    // Each part that finishes is kept here, so a failed or overtaken load can dispose exactly what exists.
    const built: Array<{ dispose(): void }> = [];
    const keep = <T extends { dispose(): void }>(part: T): T => {
      built.push(part);
      return part;
    };
    try {
      const instruments = keep(new Instruments(this.scene, theme.palette));
      // Settled, not all: every part that did load must be kept, so it can be disposed if another failed.
      const [themed, ringed, drums] = await Promise.allSettled([
        theme.build(this).then(keep),
        TalaRing.create(this.scene, theme.palette, t).then(keep),
        instruments.setTemplate(t),
      ]);
      if (themed.status === "rejected") throw themed.reason;
      if (ringed.status === "rejected") throw ringed.reason;
      if (drums.status === "rejected") throw drums.reason;
      const hooks = themed.value;
      const ring = ringed.value;
      const video = keep(new VideoWindow(this.scene, theme.palette));
      if (this.videoSource) video.setSource(this.videoSource);
      const body = keep(new BodyLayer(this.scene, theme.palette, this.glowBack));
      const hud = keep(new Hud(this.scene, theme.palette, t));
      hud.state = this.hudState;
      // Seeded with the strokes a player can hit, so their first pops need no text swap.
      const seed = t.instruments.flatMap((inst) => inst.zones.map((z) => bolLabel(z.stroke))).filter((l) => l !== null);
      const pops = keep(new BolPops(this.scene, theme.palette, seed));
      await pops.ready();
      if (load !== this.loadId || this.destroyed) {
        for (const part of built) part.dispose();
        return;
      }
      hooks.onIntensity(this.state.intensity);
      this.world = { hooks, video, body, instruments, ring, pops, hud };
      this.started = false;
    } catch (e) {
      for (const part of built) part.dispose();
      if (load === this.loadId) this.current = null;
      throw e;
    }
  }

  /** The camera feed for the player window. A canvas works too, which is how the dev page stands in for a camera. */
  setVideo(v: HTMLVideoElement | HTMLCanvasElement): void {
    this.videoSource = v;
    this.world?.video.setSource(v);
  }

  setHud(h: HudState): void {
    this.hudState = h;
    if (h.intensity !== this.state.intensity) {
      this.state.intensity = h.intensity;
      this.world?.hooks.onIntensity(h.intensity);
    }
    if (this.world) this.world.hud.state = h;
  }

  /** A sounded stroke: the drum reacts, the water ripples, and the player's own strokes pop their bol. */
  onNote(e: NoteEvent): void {
    const w = this.world;
    if (!w) return;
    const hit = w.instruments.resolve(e.instrument, e.stroke, e.zoneId);
    if (!hit) return;
    const s = this.state;
    const place = s.layout[hit.id];
    this.hasSpot = !!place;
    if (place) {
      this.spot.x = place.center.x;
      this.spot.y = place.center.y;
      this.spot.scale = place.scale;
    }
    const own = e.source === "player";
    w.instruments.strike(hit.id, hit.zone, own ? lerp(0.7, 1, clamp(e.velocity)) : BACKING_STRENGTH, s.now);
    this.noteInFlight = e;
    w.hooks.onNote(e);
    this.noteInFlight = null;
    if (!own || !place) return;
    const label = bolLabel(e.bol) ?? bolLabel(hit.zone?.stroke) ?? bolLabel(e.stroke);
    if (!label) return;
    // Pops sit outside each drum, away from the body, tilted 6 degrees away from centre.
    const centre = s.shoulderL.ok && s.shoulderR.ok ? (s.shoulderL.x + s.shoulderR.x) / 2 : STAGE_W / 2;
    const side = place.center.x < centre ? -1 : 1;
    const x = clamp(place.center.x + side * POP_OUT * place.scale, POP_MIN_X, POP_MAX_X);
    w.pops.pop(label[0], label[1], x, place.center.y - POP_UP * place.scale, side * POP_TILT, e.velocity, s.now);
  }

  /**
   * Head centre and size, in stage pixels, of the drum a note sounds on; null when it is not on stage.
   * Returns one shared object, valid until the next call.
   */
  locate(e: NoteEvent): { x: number; y: number; scale: number } | null {
    if (e === this.noteInFlight) return this.hasSpot ? this.spot : null;
    const hit = this.world?.instruments.resolve(e.instrument, e.stroke, e.zoneId);
    const place = hit && this.state.layout[hit.id];
    if (!place) return null;
    this.spot.x = place.center.x;
    this.spot.y = place.center.y;
    this.spot.scale = place.scale;
    return this.spot;
  }

  /** Advances the stage to `now` (audio-clock seconds) with the latest tracking and grid position, and draws. */
  update(f: BodyFrame, layout: Layout, pos: GridPos, now: number): void {
    const w = this.world;
    if (!w) return;
    const s = this.state;
    s.dt = this.started ? clamp(now - s.now, 0, 0.1) : 0;
    s.now = now;
    s.frame = f;
    s.layout = layout;
    s.pos = pos;
    s.present = f.present;

    // The grid: note when each beat and sixteenth began, so envelopes and the playhead run between them.
    const newBeat = pos.beat !== this.lastBeat || pos.cycle !== this.lastCycle;
    if (newBeat || pos.sixteenth !== this.lastSixteenth) this.sixteenthAt = now;
    if (newBeat) this.beatAt = now;
    this.lastBeat = pos.beat;
    this.lastCycle = pos.cycle;
    this.lastSixteenth = pos.sixteenth;
    s.beatAge = now - this.beatAt;
    const into = clamp((now - this.sixteenthAt) / (s.beatDur / 4), 0, 0.999);
    s.cyclePhase = (pos.beat * 4 + pos.sixteenth + into) / (s.beats * 4);

    this.track(f);
    s.quality = this.ladder.step;

    this.glowBack.begin();
    this.glowFront.begin();
    if (newBeat) w.hooks.onBeat(pos);
    if (newBeat && pos.beat === 0) w.hooks.onSam(pos.cycle);
    w.hooks.update(s.dt, f);
    w.video.update(s);
    w.body.update(s);
    w.instruments.update(s);
    w.ring.update(s);
    w.pops.update(s);
    w.hud.update(s);
    this.glowBack.end();
    this.glowFront.end();

    // Intensity changes cross over about one beat; a dimmed scene blooms less.
    this.bloomStrength += (BLOOM_STRENGTH[s.intensity] - this.bloomStrength) * Math.min(1, (s.dt / s.beatDur) * 3);
    this.bloom.intensity = this.bloomStrength;
    this.bloom.luminanceMaterial.threshold = BLOOM_THRESHOLD + 0.6 * this.dim;

    this.started = true;
    if (!this.autoRender) return;
    this.render();
    if (this.adaptive) this.watchFrameTime();
  }

  /** Draws the current state. `update` calls this unless autoRender is off. */
  render(): void {
    this.renderer.info.reset();
    this.composer.render();
  }

  /** Maps the tracked points into stage pixels with the stage view, and smooths the head parallax. */
  private track(f: BodyFrame): void {
    const s = this.state;
    this.place(s.head, f.head?.nose);
    this.place(s.shoulderL, f.shoulders?.l);
    this.place(s.shoulderR, f.shoulders?.r);
    this.place(s.wristL, f.wrists.l);
    this.place(s.wristR, f.wrists.r);
    if (s.shoulderL.ok && s.shoulderR.ok) {
      s.bodyScale = Math.hypot(s.shoulderR.x - s.shoulderL.x, s.shoulderR.y - s.shoulderL.y) / REF_SHOULDER_W;
    }
    // Layers shift against the head, at most 24 units on the nearest, smoothed over 200 ms.
    const still = s.reducedMotion || s.quality >= 2 || !s.head.ok;
    const tx = still ? 0 : -clamp((s.head.x - STAGE_W / 2) / (STAGE_W / 2), -1, 1) * MAX_PARALLAX;
    const ty = still ? 0 : -clamp((s.head.y - REF_HEAD_Y) / REF_HEAD_Y, -1, 1) * MAX_PARALLAX * 0.4;
    const k = 1 - Math.exp(-s.dt / PARALLAX_SMOOTH_S);
    s.parallaxX += (tx - s.parallaxX) * k;
    s.parallaxY += (ty - s.parallaxY) * k;
  }

  /** One tracked point through the layout's own toStage, so the stage and the hit tests cannot disagree. */
  private place(out: Pt, p: Vec2 | undefined): void {
    out.ok = !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
    if (!p || !out.ok) return;
    const at = toStage(p, this.state.view);
    out.x = at.x;
    out.y = at.y;
  }

  /** Feeds the quality ladder with wall-clock frame times and applies a new rung when it steps down. */
  private watchFrameTime(): void {
    const wall = performance.now();
    const changed = this.lastWall > 0 && this.ladder.tick(wall - this.lastWall);
    this.lastWall = wall;
    if (changed) this.applyQuality();
  }

  /** Puts the ladder's current rung into effect. Dust, parallax and water read the rung from the frame state. */
  private applyQuality(): void {
    const step = this.ladder.step;
    this.bloom.mipmapBlurPass.levels = step >= 1 ? 3 : BLOOM_LEVELS;
    // Rung 4 draws the scene into smaller buffers; the last pass still fills the 1080 x 1920 canvas, so the
    // recording keeps its size and only loses sharpness. The renderer and the canvas are never resized.
    const k = step >= 4 ? LOW_RES : 1;
    const w = Math.round(STAGE_W * k);
    const h = Math.round(STAGE_H * k);
    this.composer.inputBuffer.setSize(w, h);
    this.composer.outputBuffer.setSize(w, h);
    for (const pass of this.composer.passes) pass.setSize(w, h);
  }

  private disposeWorld(): void {
    const w = this.world;
    this.world = null;
    if (!w) return;
    w.hooks.dispose();
    w.video.dispose();
    w.body.dispose();
    w.instruments.dispose();
    w.ring.dispose();
    w.pops.dispose();
    w.hud.dispose();
  }

  /** Frees everything, the WebGL context included. Safe while a setTemplate is still loading. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.loadId++;
    this.disposeWorld();
    this.glowBack.dispose();
    this.glowFront.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    // Browsers cap live WebGL contexts; give this one back now rather than when the canvas is collected.
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
