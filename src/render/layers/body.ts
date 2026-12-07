import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  type Scene,
} from "three";
import { ADDITIVE, PREMULTIPLIED } from "../assets";
import { clamp, expDecay, lerp, rgb, type Rgb } from "../math";
import { BLOOM_LAYER, Z, type FrameState, type Palette, type Pt } from "../theme";
import type { GlowBatch } from "./effects";

/**
 * Soft-edged additive ribbons, several strips in one mesh and one draw, rebuilt in place each frame: both
 * hand trails, or the skeleton glow on both arms.
 */
class Ribbons {
  readonly mesh: Mesh;
  private readonly position: BufferAttribute;
  private readonly shade: BufferAttribute;
  private readonly xs: Float32Array;
  private readonly ys: Float32Array;
  private readonly widths: Float32Array;
  private readonly counts: Int32Array;
  private readonly geometry = new BufferGeometry();
  private current = 0;

  constructor(
    private readonly strips: number,
    private readonly points: number,
    renderOrder: number,
  ) {
    const total = strips * points;
    this.xs = new Float32Array(total);
    this.ys = new Float32Array(total);
    this.widths = new Float32Array(total);
    this.counts = new Int32Array(strips);
    this.position = new BufferAttribute(new Float32Array(total * 2 * 3), 3).setUsage(DynamicDrawUsage);
    // Per vertex: r, g, b, alpha.
    this.shade = new BufferAttribute(new Float32Array(total * 2 * 4), 4).setUsage(DynamicDrawUsage);
    const side = new Float32Array(total * 2);
    const index: number[] = [];
    for (let i = 0; i < total; i++) {
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
      // No bridge from one strip's last point to the next strip's first.
      if (i % points < points - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    this.geometry.setAttribute("position", this.position);
    this.geometry.setAttribute("aShade", this.shade);
    this.geometry.setAttribute("aSide", new BufferAttribute(side, 1));
    this.geometry.setIndex(index);
    this.mesh = new Mesh(
      this.geometry,
      new ShaderMaterial({
        ...ADDITIVE,
        vertexShader: /* glsl */ `
          attribute vec4 aShade;
          attribute float aSide;
          varying vec4 vShade;
          varying float vSide;
          void main() {
            vShade = aShade;
            vSide = aSide;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec4 vShade;
          varying float vSide;
          void main() {
            gl_FragColor = vec4(vShade.rgb, vShade.a * (1.0 - smoothstep(0.45, 1.0, abs(vSide))));
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.layers.enable(BLOOM_LAYER);
    this.mesh.visible = false;
  }

  begin(): void {
    this.counts.fill(0);
  }

  /** Later `add` calls go to this strip. */
  strip(i: number): void {
    this.current = i;
  }

  add(x: number, y: number, width: number, color: Rgb, alpha: number): void {
    const n = this.counts[this.current]!;
    if (n >= this.points) return;
    this.counts[this.current] = n + 1;
    const i = this.current * this.points + n;
    this.xs[i] = x;
    this.ys[i] = y;
    this.widths[i] = width;
    const s = this.shade.array;
    for (let v = 0; v < 2; v++) {
      const o = (i * 2 + v) * 4;
      s[o] = color[0];
      s[o + 1] = color[1];
      s[o + 2] = color[2];
      s[o + 3] = alpha;
    }
  }

  end(): void {
    const p = this.position.array;
    const s = this.shade.array;
    let any = false;
    for (let strip = 0; strip < this.strips; strip++) {
      const base = strip * this.points;
      const n = this.counts[strip]! < 2 ? 0 : this.counts[strip]!;
      any ||= n > 0;
      for (let k = 0; k < this.points; k++) {
        const i = base + k;
        if (k >= n) {
          // Unused points fold onto the strip's last one, invisibly.
          const last = n > 0 ? base + n - 1 : base;
          p[i * 6] = p[i * 6 + 3] = n > 0 ? this.xs[last]! : 0;
          p[i * 6 + 1] = p[i * 6 + 4] = n > 0 ? this.ys[last]! : 0;
          s[i * 8 + 3] = s[i * 8 + 7] = 0;
          continue;
        }
        const a = base + Math.max(0, k - 1);
        const b = base + Math.min(n - 1, k + 1);
        let dx = this.xs[b]! - this.xs[a]!;
        let dy = this.ys[b]! - this.ys[a]!;
        const len = Math.hypot(dx, dy) || 1;
        dx /= len;
        dy /= len;
        // The soft edge eats about a third of the width, so the mesh is built that much wider.
        const half = this.widths[i]! * 0.75;
        p[i * 6] = this.xs[i]! + dy * half;
        p[i * 6 + 1] = this.ys[i]! - dx * half;
        p[i * 6 + 3] = this.xs[i]! - dy * half;
        p[i * 6 + 4] = this.ys[i]! + dx * half;
      }
    }
    this.mesh.visible = any;
    this.position.needsUpdate = true;
    this.shade.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

/** Body scales between which the head ring fades out: around a near head it would run through the watermark and the tala name. */
const RING_FULL = 1.5;
const RING_GONE = 2;
const TRAIL_S = 0.26;
const HISTORY = 32;
const TRAIL_POINTS = 24;
const ARM_POINTS = 13;
/** Trails are hidden below this wrist speed, in stage units per second. */
const TRAIL_MIN_SPEED = 90;
const WHITE: Rgb = [1, 1, 1];
/** The mockups' skeleton colour, a hot gold. */
const HOT_GOLD: Rgb = [1, 214 / 255, 120 / 255];

/** 260 ms of one wrist's positions, in a ring buffer. */
class WristHistory {
  readonly x = new Float32Array(HISTORY);
  readonly y = new Float32Array(HISTORY);
  readonly t = new Float32Array(HISTORY).fill(-100);
  head = 0;
  speed = 0;
  private lastFrameT = -1;

  push(p: Pt, frameT: number, now: number): void {
    if (!p.ok) {
      this.speed = 0;
      return;
    }
    // The tracker runs slower than the display; only a new tracker frame is a new sample.
    if (frameT === this.lastFrameT) return;
    this.lastFrameT = frameT;
    const prev = this.head;
    const dt = now - this.t[prev]!;
    if (dt > 0 && dt < 0.2) {
      const v = Math.hypot(p.x - this.x[prev]!, p.y - this.y[prev]!) / dt;
      this.speed = lerp(this.speed, v, 0.6);
    } else {
      this.speed = 0;
    }
    this.head = (prev + 1) % HISTORY;
    this.x[this.head] = p.x;
    this.y[this.head] = p.y;
    this.t[this.head] = now;
  }
}

/**
 * The elbow the tracker does not give us: the arm drawn as a gentle outward bow from shoulder to wrist.
 * `side` is -1 for the left arm and 1 for the right. Writes into `out`.
 */
export function elbow(sx: number, sy: number, wx: number, wy: number, side: -1 | 1, out: { x: number; y: number }): void {
  const dx = wx - sx;
  const dy = wy - sy;
  const bend = 0.12 * side;
  out.x = (sx + wx) / 2 + dy * bend;
  out.y = (sy + wy) / 2 - dx * bend;
}

/**
 * What the body wears in window mode: the skeleton glow on the arms, the head ring, hand trails, and the hand
 * marks that show the player where the tracker thinks their hands are. Four draws.
 */
export class BodyLayer {
  private readonly trails = new Ribbons(2, TRAIL_POINTS, Z.effects + 20);
  private readonly arms = new Ribbons(2, ARM_POINTS, Z.effects + 10);
  private readonly history = [new WristHistory(), new WristHistory()];
  private readonly marks: Mesh;
  private readonly markPlaces: InstancedBufferAttribute;
  private readonly headRing: Mesh;
  private readonly light: Rgb;
  private readonly lightHigh: Rgb;
  private readonly accent: Rgb;
  private readonly joint = { x: 0, y: 0 };

  constructor(
    scene: Scene,
    palette: Palette,
    private readonly glow: GlowBatch,
  ) {
    this.light = rgb(palette.light);
    this.lightHigh = rgb(palette.lightHigh);
    this.accent = rgb(palette.accent);
    scene.add(this.arms.mesh, this.trails.mesh);

    // Hand marks: an inked gold ring with eight dots around it and one at the centre, one instance per hand.
    const quad = new PlaneGeometry(128, 128);
    const markGeometry = new InstancedBufferGeometry();
    markGeometry.index = quad.index;
    markGeometry.setAttribute("position", quad.getAttribute("position"));
    // Per hand: x, y, shown (0 or 1).
    this.markPlaces = new InstancedBufferAttribute(new Float32Array(6), 3).setUsage(DynamicDrawUsage);
    markGeometry.setAttribute("aPlace", this.markPlaces);
    markGeometry.instanceCount = 2;
    this.marks = new Mesh(
      markGeometry,
      new ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms: { uBeat: { value: 0 }, uColor: { value: this.lightHigh }, uInk: { value: rgb(palette.ink) } },
        vertexShader: /* glsl */ `
          attribute vec3 aPlace;
          varying vec2 vPos;
          void main() {
            vPos = position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy * aPlace.z + aPlace.xy, 0.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uBeat;
          uniform vec3 uColor;
          uniform vec3 uInk;
          varying vec2 vPos;
          float band(float d, float halfWidth) { return 1.0 - smoothstep(halfWidth - 0.75, halfWidth + 0.75, abs(d)); }
          float disc(float d, float r) { return 1.0 - smoothstep(r - 0.75, r + 0.75, d); }
          void main() {
            float r = length(vPos);
            float ring = r - (27.0 + 5.0 * uBeat);
            float ink = band(ring, 5.5);
            float gold = band(ring, 3.0);
            float a = atan(vPos.y, vPos.x);
            float sector = 0.7853981634;
            float local = mod(a + sector * 0.5, sector) - sector * 0.5;
            vec2 q = r * vec2(cos(local), sin(local)) - vec2(42.0 + 5.0 * uBeat, 0.0);
            gold = max(gold, max(disc(length(q), 3.5), disc(r, 8.0)));
            float alpha = max(ink, gold);
            gl_FragColor = vec4(mix(uInk, uColor, gold) * alpha, alpha);
          }`,
      }),
    );
    this.marks.renderOrder = Z.effects + 50;
    this.marks.frustumCulled = false;
    scene.add(this.marks);

    // Head ring: radius 106 growing 8 on the beat, plus a slow dotted ring outside it.
    this.headRing = new Mesh(
      new PlaneGeometry(300, 300),
      new ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms: { uBeat: { value: 0 }, uTime: { value: 0 }, uFade: { value: 1 }, uColor: { value: this.light } },
        vertexShader: /* glsl */ `
          varying vec2 vPos;
          void main() {
            vPos = position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uBeat;
          uniform float uTime;
          uniform float uFade;
          uniform vec3 uColor;
          varying vec2 vPos;
          void main() {
            float r = length(vPos);
            float ring = 1.0 - smoothstep(1.25, 2.75, abs(r - (106.0 + 8.0 * uBeat)));
            float dotR = 124.0 + 12.0 * uBeat;
            float sector = 6.2831853 / 52.0;
            float a = atan(vPos.y, vPos.x) - uTime * 0.3;
            float local = mod(a + sector * 0.5, sector) - sector * 0.5;
            vec2 q = r * vec2(cos(local), sin(local)) - vec2(dotR, 0.0);
            float dots = 1.0 - smoothstep(2.75, 4.25, length(q));
            float alpha = max(ring, dots) * (0.55 + 0.4 * uBeat) * uFade;
            gl_FragColor = vec4(uColor * alpha, alpha);
          }`,
      }),
    );
    this.headRing.renderOrder = Z.player + 20;
    this.headRing.visible = false;
    scene.add(this.headRing);
  }

  update(f: FrameState): void {
    const beat = expDecay(4, f.beatAge);

    // Head ring and the warm light behind the head.
    const k = f.bodyScale;
    const fade = clamp((RING_GONE - k) / (RING_GONE - RING_FULL));
    this.headRing.visible = f.head.ok && fade > 0;
    if (this.headRing.visible) {
      this.headRing.position.set(f.head.x, f.head.y, 0);
      this.headRing.scale.set(k, k, 1);
      const u = (this.headRing.material as ShaderMaterial).uniforms;
      u.uBeat!.value = beat;
      u.uTime!.value = f.reducedMotion ? 0 : f.now;
      u.uFade!.value = fade;
      this.glow.add(f.head.x, f.head.y, (190 + 30 * beat) * k, this.light, (0.3 + 0.25 * beat) * fade);
    }

    this.arms.begin();
    this.arm(0, f.shoulderL, f.wristL, -1, beat);
    this.arm(1, f.shoulderR, f.wristR, 1, beat);
    this.arms.end();

    this.trails.begin();
    this.trail(0, f.wristL, f);
    this.trail(1, f.wristR, f);
    this.trails.end();

    const m = this.markPlaces.array;
    m[0] = f.wristL.x;
    m[1] = f.wristL.y;
    m[2] = f.wristL.ok ? 1 : 0;
    m[3] = f.wristR.x;
    m[4] = f.wristR.y;
    m[5] = f.wristR.ok ? 1 : 0;
    this.markPlaces.needsUpdate = true;
    this.marks.visible = f.wristL.ok || f.wristR.ok;
    (this.marks.material as ShaderMaterial).uniforms.uBeat!.value = expDecay(9, f.beatAge);
  }

  /** Skeleton glow: 5 units wide, alpha 0.5 rising to 0.9 on the beat. */
  private arm(i: number, shoulder: Pt, wrist: Pt, side: -1 | 1, beat: number): void {
    if (!shoulder.ok || !wrist.ok) return;
    this.arms.strip(i);
    elbow(shoulder.x, shoulder.y, wrist.x, wrist.y, side, this.joint);
    // Shoulder to wrist as a quadratic curve through the bowed midpoint.
    const cx = 2 * this.joint.x - (shoulder.x + wrist.x) / 2;
    const cy = 2 * this.joint.y - (shoulder.y + wrist.y) / 2;
    const alpha = 0.5 + 0.4 * beat;
    for (let s = 0; s < ARM_POINTS; s++) {
      const t = s / (ARM_POINTS - 1);
      const a = (1 - t) * (1 - t);
      const b = 2 * t * (1 - t);
      const c = t * t;
      this.arms.add(a * shoulder.x + b * cx + c * wrist.x, a * shoulder.y + b * cy + c * wrist.y, 5, HOT_GOLD, alpha);
    }
  }

  /** Hand trail: 260 ms of history, width 28 down to 4, coloured by intensity, hidden when the hand is slow. */
  private trail(i: number, wrist: Pt, f: FrameState): void {
    const h = this.history[i]!;
    h.push(wrist, f.frame.t, f.now);
    const moving = clamp((h.speed - TRAIL_MIN_SPEED) / 400);
    if (!wrist.ok || moving <= 0.02) return;
    this.trails.strip(i);
    // Level 1 gold, level 2 gold to sindoor, level 3 sindoor to white.
    const young = f.intensity >= 3 ? WHITE : this.lightHigh;
    const old = f.intensity >= 2 ? this.accent : this.lightHigh;
    for (let n = 0; n < TRAIL_POINTS; n++) {
      const k = (h.head - n + HISTORY) % HISTORY;
      const age = f.now - h.t[k]!;
      if (age > TRAIL_S) break;
      const fresh = 1 - age / TRAIL_S;
      this.trails.add(h.x[k]!, h.y[k]!, (4 + 24 * fresh) * moving, fresh > 0.5 ? young : old, 0.75 * fresh * moving);
    }
  }

  dispose(): void {
    this.arms.dispose();
    this.trails.dispose();
    for (const m of [this.marks, this.headRing]) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as ShaderMaterial).dispose();
    }
  }
}
