import {
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  type Scene,
} from "three";
import { ADDITIVE } from "../assets";
import { clamp, outBack, outCubic, type Rgb } from "../math";
import { disposeText, makeText, setText, setTextAlpha, textOf, textReady, type SdfText } from "../text";
import { BLOOM_LAYER, Z, type FrameState, type Palette } from "../theme";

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

const POP_SIZE = 104;
const POP_LIFE = 0.62;
/**
 * Poster treatment, kept light so the glyph stays clean at thumbnail size: a plain accent copy this far down
 * and right, in em, under the inked main glyph. (The copy has no outline of its own.)
 */
const POSTER_OFFSET = 0.055;

interface PopSlot {
  group: Group;
  main: SdfText;
  shadow: SdfText;
  latin: SdfText;
  /** The bol this slot is meant to show. */
  devanagari: string;
  /** The bol its meshes have actually been laid out with; differs while a swap is in flight. */
  landed: string;
  t0: number;
  x: number;
  y: number;
  size: number;
  active: boolean;
}

/**
 * Bol pops: the big Devanagari glyph with its Latin transliteration that jumps out beside a struck drum.
 * Scale 0 to 1 with outBack in 130 ms, hold to 420 ms, fade and rise 46 units by 620 ms. A pool of eight.
 */
export class BolPops {
  private readonly slots: PopSlot[] = [];

  constructor(
    scene: Scene,
    palette: Palette,
    /** Strings the slots start with, so the commonest bols need no text swap on the first stroke. */
    seed: ReadonlyArray<readonly [devanagari: string, latin: string]>,
  ) {
    for (let i = 0; i < 8; i++) {
      const [devanagari, latin] = seed[i % seed.length] ?? ["ना", "Na"];
      const order = Z.effects + 60 + i * 3;
      const group = new Group();
      const shadow = makeText(devanagari, {
        role: "display",
        size: POP_SIZE,
        color: palette.accent,
        renderOrder: order,
      });
      shadow.position.set(POP_SIZE * POSTER_OFFSET, POP_SIZE * POSTER_OFFSET, 0);
      const main = makeText(devanagari, {
        role: "display",
        size: POP_SIZE,
        color: palette.lightHigh,
        outline: POP_SIZE * 0.045,
        outlineColor: palette.ink,
        renderOrder: order + 1,
      });
      const lat = makeText(latin, {
        role: "uiHeavy",
        size: POP_SIZE * 0.34,
        color: palette.text,
        outline: 4,
        outlineColor: palette.ink,
        renderOrder: order + 2,
      });
      lat.position.set(0, POP_SIZE * 0.42, 0);
      group.add(shadow, main, lat);
      group.visible = false;
      scene.add(group);
      this.slots.push({ group, main, shadow, latin: lat, devanagari, landed: devanagari, t0: -10, x: 0, y: 0, size: POP_SIZE, active: false });
    }
  }

  /** Resolves when every slot's seed text is laid out. */
  ready(): Promise<void> {
    return Promise.all(this.slots.flatMap((s) => [textReady(s.main), textReady(s.shadow), textReady(s.latin)])).then(() => undefined);
  }

  /** Starts a pop at (x, y), tilted by `tilt` radians. `strength` 0..1 picks a size from 104 to 124. */
  pop(devanagari: string, latin: string, x: number, y: number, tilt: number, strength: number, now: number): void {
    const slot = this.pick(devanagari);
    slot.t0 = now;
    slot.x = x;
    slot.y = y;
    slot.size = POP_SIZE + 20 * clamp(strength);
    slot.active = true;
    slot.group.rotation.z = tilt;
    slot.group.visible = false;
    if (slot.devanagari === devanagari) return;
    // A swap: the slot stays hidden until its meshes hold this bol. `landed` only moves when the text that
    // finished laying out is still the one wanted, so an overtaken swap can never show stale glyphs.
    slot.devanagari = devanagari;
    void Promise.all([setText(slot.main, devanagari), setText(slot.shadow, devanagari), setText(slot.latin, latin)]).then(() => {
      if (slot.devanagari === devanagari) slot.landed = devanagari;
    });
  }

  /** A free slot already holding this bol, else any free slot, else the oldest pop. */
  private pick(devanagari: string): PopSlot {
    let free: PopSlot | undefined;
    let oldest = this.slots[0]!;
    for (const s of this.slots) {
      if (!s.active) {
        if (s.devanagari === devanagari) return s;
        free ??= s;
      }
      if (s.t0 < oldest.t0) oldest = s;
    }
    return free ?? oldest;
  }

  update(f: FrameState): void {
    for (const s of this.slots) {
      if (!s.active) continue;
      const age = f.now - s.t0;
      if (age > POP_LIFE || age < 0) {
        s.active = false;
        s.group.visible = false;
        continue;
      }
      if (s.landed !== s.devanagari) continue;
      const k = (f.reducedMotion ? 1 : outBack(age / 0.13)) * (s.size / POP_SIZE);
      const alpha = 1 - clamp((age - 0.42) / 0.2);
      s.group.visible = true;
      s.group.position.set(s.x, s.y - 46 * outCubic(age / POP_LIFE), 0);
      s.group.scale.set(k, k, 1);
      setTextAlpha(s.main, alpha);
      setTextAlpha(s.shadow, alpha);
      setTextAlpha(s.latin, alpha);
    }
  }

  /** The strings of every pop on screen right now. */
  visibleLabels(out: string[]): string[] {
    for (const s of this.slots) if (s.active && s.landed === s.devanagari) out.push(textOf(s.main), textOf(s.latin));
    return out;
  }

  dispose(): void {
    for (const s of this.slots) {
      s.group.removeFromParent();
      for (const t of [s.main, s.shadow, s.latin]) disposeText(t);
    }
  }
}
