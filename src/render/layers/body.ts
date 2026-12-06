import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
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
 * A soft-edged additive ribbon through up to `points` positions, rebuilt in place each frame: hand trails and
 * the skeleton glow.
 */
class Ribbon {
  readonly mesh: Mesh;
  private readonly position: BufferAttribute;
  private readonly shade: BufferAttribute;
  private readonly xs: Float32Array;
  private readonly ys: Float32Array;
  private readonly widths: Float32Array;
  private readonly geometry = new BufferGeometry();
  private count = 0;

  constructor(
    private readonly points: number,
    renderOrder: number,
  ) {
    this.xs = new Float32Array(points);
    this.ys = new Float32Array(points);
    this.widths = new Float32Array(points);
    this.position = new BufferAttribute(new Float32Array(points * 2 * 3), 3).setUsage(DynamicDrawUsage);
    // Per vertex: r, g, b, alpha.
    this.shade = new BufferAttribute(new Float32Array(points * 2 * 4), 4).setUsage(DynamicDrawUsage);
    const side = new Float32Array(points * 2);
    const index: number[] = [];
    for (let i = 0; i < points; i++) {
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
      if (i < points - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    this.geometry.setAttribute("position", this.position);
    this.geometry.setAttribute("aShade", this.shade);
    this.geometry.setAttribute("aSide", new BufferAttribute(side, 1));
    this.geometry.setIndex(index);
    this.geometry.setDrawRange(0, 0);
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
  }

  begin(): void {
    this.count = 0;
  }

  add(x: number, y: number, width: number, color: Rgb, alpha: number): void {
    if (this.count >= this.points) return;
    const i = this.count++;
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
    const n = this.count;
    const p = this.position.array;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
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
    this.geometry.setDrawRange(0, n < 2 ? 0 : (n - 1) * 6);
    this.position.needsUpdate = true;
    this.shade.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

const TRAIL_S = 0.26;
const HISTORY = 32;
const TRAIL_POINTS = 24;
/** Trails are hidden below this wrist speed, in stage units per second. */
const TRAIL_MIN_SPEED = 90;
const WHITE: Rgb = [1, 1, 1];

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
 * marks that show the player where the tracker thinks their hands are.
 */
export class BodyLayer {
  private readonly trails = [new Ribbon(TRAIL_POINTS, Z.effects + 20), new Ribbon(TRAIL_POINTS, Z.effects + 21)];
  private readonly arms = [new Ribbon(13, Z.effects + 10), new Ribbon(13, Z.effects + 11)];
  private readonly history = [new WristHistory(), new WristHistory()];
  private readonly marks: Mesh[] = [];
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
    for (const r of [...this.arms, ...this.trails]) scene.add(r.mesh);

    // Hand mark: an inked gold ring with eight dots around it and one at the centre.
    const markGeometry = new PlaneGeometry(128, 128);
    for (let i = 0; i < 2; i++) {
      const mark = new Mesh(
        markGeometry,
        new ShaderMaterial({
          ...PREMULTIPLIED,
          uniforms: { uBeat: { value: 0 }, uColor: { value: this.lightHigh }, uInk: { value: rgb(palette.ink) } },
          vertexShader: /* glsl */ `
            varying vec2 vPos;
            void main() {
              vPos = position.xy;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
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
      mark.renderOrder = Z.effects + 50 + i;
      mark.visible = false;
      scene.add(mark);
      this.marks.push(mark);
    }

    // Head ring: radius 106 growing 8 on the beat, plus a slow dotted ring outside it.
    this.headRing = new Mesh(
      new PlaneGeometry(300, 300),
      new ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms: { uBeat: { value: 0 }, uTime: { value: 0 }, uColor: { value: this.light } },
        vertexShader: /* glsl */ `
          varying vec2 vPos;
          void main() {
            vPos = position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uBeat;
          uniform float uTime;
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
            float alpha = max(ring, dots) * (0.55 + 0.4 * uBeat);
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
    const strike = expDecay(9, f.beatAge);

    // Head ring and the warm light behind the head.
    this.headRing.visible = f.head.ok;
    if (f.head.ok) {
      const k = f.bodyScale;
      this.headRing.position.set(f.head.x, f.head.y, 0);
      this.headRing.scale.set(k, k, 1);
      const u = (this.headRing.material as ShaderMaterial).uniforms;
      u.uBeat!.value = beat;
      u.uTime!.value = f.reducedMotion ? 0 : f.now;
      this.glow.add(f.head.x, f.head.y, (190 + 30 * beat) * k, this.light, 0.3 + 0.25 * beat);
    }

    this.arm(0, f.shoulderL, f.wristL, -1, beat);
    this.arm(1, f.shoulderR, f.wristR, 1, beat);
    this.trail(0, f.wristL, f);
    this.trail(1, f.wristR, f);

    this.mark(0, f.wristL, strike);
    this.mark(1, f.wristR, strike);
  }

  private mark(i: number, wrist: Pt, strike: number): void {
    const mark = this.marks[i]!;
    mark.visible = wrist.ok;
    if (!wrist.ok) return;
    mark.position.set(wrist.x, wrist.y, 0);
    (mark.material as ShaderMaterial).uniforms.uBeat!.value = strike;
  }

  /** Skeleton glow: 5 units wide, alpha 0.5 rising to 0.9 on the beat. */
  private arm(i: number, shoulder: Pt, wrist: Pt, side: -1 | 1, beat: number): void {
    const ribbon = this.arms[i]!;
    ribbon.begin();
    if (shoulder.ok && wrist.ok) {
      elbow(shoulder.x, shoulder.y, wrist.x, wrist.y, side, this.joint);
      const alpha = 0.5 + 0.4 * beat;
      for (let s = 0; s <= 12; s++) {
        // Shoulder to elbow to wrist as a quadratic curve through the bowed midpoint.
        const t = s / 12;
        const a = (1 - t) * (1 - t);
        const b = 2 * t * (1 - t);
        const c = t * t;
        const cx = 2 * this.joint.x - (shoulder.x + wrist.x) / 2;
        const cy = 2 * this.joint.y - (shoulder.y + wrist.y) / 2;
        ribbon.add(a * shoulder.x + b * cx + c * wrist.x, a * shoulder.y + b * cy + c * wrist.y, 5, HOT_GOLD, alpha);
      }
    }
    ribbon.end();
  }

  /** Hand trail: 260 ms of history, width 28 down to 4, coloured by intensity, hidden when the hand is slow. */
  private trail(i: number, wrist: Pt, f: FrameState): void {
    const h = this.history[i]!;
    const ribbon = this.trails[i]!;
    h.push(wrist, f.frame.t, f.now);
    ribbon.begin();
    const moving = clamp((h.speed - TRAIL_MIN_SPEED) / 400);
    if (wrist.ok && moving > 0.02) {
      // Level 1 gold, level 2 gold to sindoor, level 3 sindoor to white.
      const young = f.intensity >= 3 ? WHITE : this.lightHigh;
      const old = f.intensity >= 3 ? this.accent : f.intensity === 2 ? this.accent : this.lightHigh;
      for (let n = 0; n < TRAIL_POINTS; n++) {
        const k = (h.head - n + HISTORY) % HISTORY;
        const age = f.now - h.t[k]!;
        if (age > TRAIL_S) break;
        const fresh = 1 - age / TRAIL_S;
        ribbon.add(h.x[k]!, h.y[k]!, (4 + 24 * fresh) * moving, fresh > 0.5 ? young : old, 0.75 * fresh * moving);
      }
    }
    ribbon.end();
  }

  dispose(): void {
    for (const r of [...this.arms, ...this.trails]) r.dispose();
    for (const m of [...this.marks, this.headRing]) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as ShaderMaterial).dispose();
    }
  }
}

/** The mockups' skeleton colour, a hot gold. */
const HOT_GOLD: Rgb = [1, 214 / 255, 120 / 255];
