import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  type Scene,
} from "three";
import { ADDITIVE, PREMULTIPLIED, canvasTexture } from "../assets";
import { clamp, outBack, outCubic, rgb, type Rgb } from "../math";
import { CANVAS_FONT } from "../text";
import { BLOOM_LAYER, Z, type FrameState, type Palette } from "../theme";
import type { Texture } from "three";

/**
 * A batch of soft additive light sprites drawn in one call: stars, dust, lotus glows, strike glows. Refilled
 * from scratch every frame into a fixed buffer, so it never allocates.
 */
export class GlowBatch {
  readonly mesh: Mesh;
  private readonly geometry: InstancedBufferGeometry;
  private readonly place: InstancedBufferAttribute;
  private readonly tint: InstancedBufferAttribute;
  private count = 0;

  constructor(
    private readonly capacity: number,
    renderOrder: number,
    bloom: boolean,
  ) {
    const quad = new PlaneGeometry(2, 2);
    this.geometry = new InstancedBufferGeometry();
    this.geometry.index = quad.index;
    this.geometry.setAttribute("position", quad.getAttribute("position"));
    this.place = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage);
    this.tint = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute("aPlace", this.place);
    this.geometry.setAttribute("aTint", this.tint);
    this.geometry.instanceCount = 0;
    const material = new ShaderMaterial({
      ...ADDITIVE,
      vertexShader: /* glsl */ `
        attribute vec3 aPlace;
        attribute vec4 aTint;
        varying vec2 vUv;
        varying vec4 vTint;
        void main() {
          vUv = position.xy;
          vTint = aTint;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy * aPlace.z + aPlace.xy, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec4 vTint;
        void main() {
          float d = length(vUv);
          // The mockups' glow sprite: 1 at the centre, 0.45 at 35 percent, 0 at the rim.
          float f = d < 0.35 ? mix(1.0, 0.45, d / 0.35) : mix(0.45, 0.0, clamp((d - 0.35) / 0.65, 0.0, 1.0));
          gl_FragColor = vec4(vTint.rgb, vTint.a * f);
        }`,
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    if (bloom) this.mesh.layers.enable(BLOOM_LAYER);
  }

  begin(): void {
    this.count = 0;
  }

  /** Adds one sprite; silently dropped when the batch is full or the sprite is invisible. */
  add(x: number, y: number, radius: number, color: Rgb, alpha: number): void {
    if (alpha <= 0.01 || this.count >= this.capacity) return;
    const i = this.count++;
    const p = this.place.array;
    const c = this.tint.array;
    p[i * 3] = x;
    p[i * 3 + 1] = y;
    p[i * 3 + 2] = radius;
    c[i * 4] = color[0];
    c[i * 4 + 1] = color[1];
    c[i * 4 + 2] = color[2];
    c[i * 4 + 3] = Math.min(1, alpha);
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    this.place.needsUpdate = true;
    this.tint.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

/** Pop sizes from the visual spec, section 4: 104 to 124 by stroke strength. */
const POP_SIZE = 104;
const POP_SIZE_MAX = 124;
const POP_LIFE = 0.62;
const POPS = 8;
/** A pop is cleared this fast when the next stroke on the same drum pops in its place. */
const CUT_S = 0.12;
/**
 * Poster treatment, kept light so the glyph stays clean at thumbnail size: a plain accent copy this far down
 * and right, in em, under the inked main glyph.
 */
const POSTER_OFFSET = 0.055;
const INK_OUTLINE = 0.045;
/** One atlas cell in stage units at the largest pop size, and where the glyph's baseline centre sits in it. */
const CELL = { w: 460, h: 250, baseline: 150 };
const COLUMNS = 3;
/** Atlas pixels per stage unit; pops only ever scale down from the 124-unit raster, apart from the entrance overshoot. */
const DENSITY = 1.25;

const css = (hex: number): string => {
  const [r, g, b] = rgb(hex);
  return `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
};

interface Pop {
  cell: number;
  t0: number;
  x: number;
  y: number;
  tilt: number;
  size: number;
  /** Which drum it belongs to; a new pop in the same lane clears the ones before it. */
  lane: string;
  /** When it was cleared by a newer pop, or -1. */
  cutAt: number;
  active: boolean;
}

/**
 * Bol pops: the big Devanagari glyph with its Latin transliteration that jumps out beside a struck drum.
 * Scale 0 to 1 with outBack in 130 ms, hold to 420 ms, fade and rise 46 units by 620 ms.
 *
 * Every label is painted once, poster treatment and all, into one atlas with canvas text, so the browser's
 * own shaper sets the Devanagari (matras, anusvara, and later conjuncts). The eight live pops are instances
 * of one quad: one draw however many are on screen.
 */
export class BolPops {
  private readonly pops: Pop[] = [];
  private readonly cells = new Map<string, number>();
  private readonly labels: ReadonlyArray<readonly [devanagari: string, latin: string]>;
  private readonly atlas: Texture;
  private readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly place: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;

  /** `labels` are every [Devanagari, Latin] pair that can pop. The stage's fonts must already be loaded. */
  constructor(scene: Scene, palette: Palette, labels: ReadonlyArray<readonly [devanagari: string, latin: string]>) {
    this.labels = labels;
    const rows = Math.max(1, Math.ceil(labels.length / COLUMNS));
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(CELL.w * COLUMNS * DENSITY);
    canvas.height = Math.ceil(CELL.h * rows * DENSITY);
    const g = canvas.getContext("2d")!;
    g.scale(DENSITY, DENSITY);
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.lineJoin = "round";
    const em = POP_SIZE_MAX;
    labels.forEach(([devanagari, latin], i) => {
      this.cells.set(devanagari, i);
      const x = (i % COLUMNS) * CELL.w + CELL.w / 2;
      const y = Math.floor(i / COLUMNS) * CELL.h + CELL.baseline;
      g.font = `${em}px "${CANVAS_FONT.display}"`;
      g.fillStyle = css(palette.accent);
      g.fillText(devanagari, x + em * POSTER_OFFSET, y + em * POSTER_OFFSET);
      g.strokeStyle = css(palette.ink);
      g.lineWidth = em * INK_OUTLINE * 2;
      g.strokeText(devanagari, x, y);
      g.fillStyle = css(palette.lightHigh);
      g.fillText(devanagari, x, y);
      // Latin transliteration under the bol, 34 to 42 units at weight 800, ink outline.
      g.font = `${em * 0.34}px "${CANVAS_FONT.uiHeavy}"`;
      g.lineWidth = 9;
      g.strokeText(latin, x, y + em * 0.42);
      g.fillStyle = css(palette.text);
      g.fillText(latin, x, y + em * 0.42);
    });
    this.atlas = canvasTexture(canvas, true);

    const quad = new PlaneGeometry(CELL.w, CELL.h);
    quad.translate(0, CELL.h / 2 - CELL.baseline, 0);
    this.geometry.index = quad.index;
    this.geometry.setAttribute("position", quad.getAttribute("position"));
    this.geometry.setAttribute("uv", quad.getAttribute("uv"));
    // Per pop: x, y, scale, tilt; then alpha and the atlas cell's column and row.
    this.place = new InstancedBufferAttribute(new Float32Array(POPS * 4), 4).setUsage(DynamicDrawUsage);
    this.look = new InstancedBufferAttribute(new Float32Array(POPS * 3), 3).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute("aPlace", this.place);
    this.geometry.setAttribute("aLook", this.look);
    this.geometry.instanceCount = 0;
    this.mesh = new Mesh(
      this.geometry,
      new ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms: { uMap: { value: this.atlas }, uGrid: { value: [COLUMNS, rows] } },
        vertexShader: /* glsl */ `
          attribute vec4 aPlace;
          attribute vec3 aLook;
          uniform vec2 uGrid;
          varying vec2 vUv;
          varying float vAlpha;
          void main() {
            vUv = (uv + aLook.yz) / uGrid;
            vAlpha = aLook.x;
            float c = cos(aPlace.w);
            float s = sin(aPlace.w);
            vec2 p = position.xy * aPlace.z;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(vec2(c * p.x - s * p.y, s * p.x + c * p.y) + aPlace.xy, 0.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          varying vec2 vUv;
          varying float vAlpha;
          void main() {
            gl_FragColor = texture2D(uMap, vUv) * vAlpha;
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = Z.effects + 60;
    this.mesh.visible = false;
    scene.add(this.mesh);
    for (let i = 0; i < POPS; i++) this.pops.push({ cell: 0, t0: -10, x: 0, y: 0, tilt: 0, size: POP_SIZE, lane: "", cutAt: -1, active: false });
  }

  /**
   * Starts a pop at (x, y), tilted by `tilt` radians. `strength` 0..1 picks a size from 104 to 124. A bol
   * that is not in the atlas is ignored. Pops still showing in the same `lane` (the same drum) are cleared
   * quickly, so fast playing shows the stroke just played instead of a stack of glyphs.
   */
  pop(devanagari: string, lane: string, x: number, y: number, tilt: number, strength: number, now: number): void {
    const cell = this.cells.get(devanagari);
    if (cell === undefined) return;
    for (const p of this.pops) if (p.active && p.lane === lane && p.cutAt < 0) p.cutAt = now;
    // A free slot, else the oldest pop.
    let slot = this.pops[0]!;
    for (const p of this.pops) {
      if (!p.active) {
        slot = p;
        break;
      }
      if (p.t0 < slot.t0) slot = p;
    }
    slot.cell = cell;
    slot.t0 = now;
    slot.x = x;
    slot.y = y;
    slot.tilt = tilt;
    slot.size = POP_SIZE + (POP_SIZE_MAX - POP_SIZE) * clamp(strength);
    slot.lane = lane;
    slot.cutAt = -1;
    slot.active = true;
  }

  update(f: FrameState): void {
    const place = this.place.array;
    const look = this.look.array;
    let n = 0;
    for (const p of this.pops) {
      if (!p.active) continue;
      const age = f.now - p.t0;
      const cut = p.cutAt < 0 ? 1 : 1 - (f.now - p.cutAt) / CUT_S;
      if (age > POP_LIFE || age < 0 || cut <= 0) {
        p.active = false;
        continue;
      }
      place[n * 4] = p.x;
      place[n * 4 + 1] = p.y - 46 * outCubic(age / POP_LIFE);
      place[n * 4 + 2] = (f.reducedMotion ? 1 : outBack(age / 0.13)) * (p.size / POP_SIZE_MAX);
      place[n * 4 + 3] = p.tilt;
      look[n * 3] = (1 - clamp((age - 0.42) / 0.2)) * cut;
      look[n * 3 + 1] = p.cell % COLUMNS;
      look[n * 3 + 2] = Math.floor(p.cell / COLUMNS);
      n++;
    }
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    this.place.needsUpdate = true;
    this.look.needsUpdate = true;
  }

  /** The strings of every pop on screen right now. */
  visibleLabels(out: string[]): string[] {
    for (const p of this.pops) if (p.active) out.push(...this.labels[p.cell]!);
    return out;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
    this.atlas.dispose();
  }
}
