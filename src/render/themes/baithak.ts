import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  type Texture,
} from "three";
import { PREMULTIPLIED, loadArt, numbers, rasterize, type Box } from "../assets";
import { Backdrop } from "../layers/backdrop";
import { TAU, clamp, expDecay, hash, outBack, rgb, type Rgb } from "../math";
import { Z, type FrameState, type Palette, type Theme, type ThemeHooks } from "../theme";
import type { Stage } from "../stage";
import { TALAS } from "../../engine/tala";

/** Classical Baithak: the Kamal Talai pichwais of Nathdwara on the Sharad Purnima night (visual spec 3.1). */
const PALETTE: Palette = {
  ground: 0x0b1040,
  ink: 0x140b2e,
  light: 0xf2b544,
  lightHigh: 0xffe08a,
  lightDeep: 0xb97a14,
  text: 0xf7ebd3,
  accent: 0xd2391e,
};

const WATER_TOP = 590;
/** The tala ring hangs where the moon would; Sam's light leaves from here. */
const MOON = { x: 540, y: 400 };
const WAVE_SPEED = 1500;
const WAVE_S = 1.6;
const DEPTHS = [
  { name: "far", parallax: 0.15, alpha: 0.7, order: Z.farArt, joins: 3 },
  { name: "mid", parallax: 0.4, alpha: 0.9, order: Z.backArt, joins: 2 },
  { name: "near", parallax: 1, alpha: 1, order: Z.frontArt, joins: Infinity },
] as const;

const STARLIGHT: Rgb = [1, 233 / 255, 176 / 255];
const DUST: Rgb = [1, 214 / 255, 120 / 255];
const LOTUS_GLOW: Rgb = [1, 170 / 255, 200 / 255];
const STARS = 46;
/** Gold dust by intensity level (visual spec, "Intensity levels"). */
const DUST_COUNT = [150, 150, 600, 1500] as const;

/** One petal's box in lotus.svg units, origin at the petal's base. */
const PETAL: Box = { x: -40, y: -104, w: 80, h: 108 };
const PETALS_PER_LOTUS = 10;
const DEG = Math.PI / 180;

/**
 * The tanpura stands at the left edge, leaning 5 degrees, its gourd above and clear of the baya so it reads
 * as an instrument (visual spec, section 5, "Melody instrument": x 40 to 230). It is drawn under the arch.
 */
const TANPURA = { box: { x: -10, y: 0, w: 260, h: 900 } as Box, scale: 0.62, lean: -5 * DEG, gourd: { x: 120, y: 748 }, gourdAt: { x: 120, y: 985 } };

interface Lotus {
  x: number;
  y: number;
  s: number;
  phase: number;
  /** Seconds Sam's light takes to reach this lotus. */
  delay: number;
  /** Opacity and head-parallax factor of the depth layer it grows in; `joins` is the intensity that puts it on the beat. */
  alpha: number;
  parallax: number;
  joins: number;
}

/**
 * Lotuses, every petal an instance of the same quad, one draw. A lotus is one number, its openness: back-row
 * petals fan to k * (14 + 62 o) degrees, the front row to k * (8 + 50 o), and two low petals appear above
 * 0.55 (the formula in lotus.svg).
 */
class LotusField {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly xform: InstancedBufferAttribute;
  private readonly place: InstancedBufferAttribute;
  private count = 0;
  private dx = 0;
  private dy = 0;

  constructor(
    readonly lotuses: Lotus[],
    back: Texture,
    front: Texture,
    order: number,
  ) {
    const quad = new PlaneGeometry(PETAL.w, PETAL.h);
    quad.translate(PETAL.x + PETAL.w / 2, PETAL.y + PETAL.h / 2, 0);
    this.geometry.index = quad.index;
    this.geometry.setAttribute("position", quad.getAttribute("position"));
    this.geometry.setAttribute("uv", quad.getAttribute("uv"));
    const capacity = Math.max(1, lotuses.length * PETALS_PER_LOTUS);
    this.xform = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
    this.place = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute("aXform", this.xform);
    this.geometry.setAttribute("aPlace", this.place);
    this.mesh = new Mesh(
      this.geometry,
      new ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms: { uBack: { value: back }, uFront: { value: front } },
        vertexShader: /* glsl */ `
          attribute vec4 aXform;
          attribute vec4 aPlace;
          varying vec2 vUv;
          varying vec2 vLook;
          void main() {
            vUv = uv;
            vLook = aPlace.zw;
            vec2 p = vec2(aXform.x * position.x + aXform.z * position.y, aXform.y * position.x + aXform.w * position.y) + aPlace.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uBack;
          uniform sampler2D uFront;
          varying vec2 vUv;
          varying vec2 vLook;
          void main() {
            gl_FragColor = mix(texture2D(uBack, vUv), texture2D(uFront, vUv), vLook.y) * vLook.x;
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  begin(): void {
    this.count = 0;
  }

  private petal(d: Lotus, degrees: number, sx: number, sy: number, front: number, alpha: number): void {
    const i = this.count++;
    const a = degrees * DEG;
    const c = Math.cos(a) * d.s;
    const s = Math.sin(a) * d.s;
    const m = this.xform.array;
    const p = this.place.array;
    m[i * 4] = c * sx;
    m[i * 4 + 1] = s * sx;
    m[i * 4 + 2] = -s * sy;
    m[i * 4 + 3] = c * sy;
    p[i * 4] = d.x + this.dx;
    p[i * 4 + 1] = d.y + this.dy;
    p[i * 4 + 2] = alpha;
    p[i * 4 + 3] = front;
  }

  /** Draws one lotus at openness `o` (0 bud .. 1 full bloom), shifted by its layer's parallax offset. */
  lotus(d: Lotus, o: number, dx: number, dy: number): void {
    this.dx = dx;
    this.dy = dy;
    const a = d.alpha;
    if (o > 0.55) {
      this.petal(d, -(92 + 14 * o), 0.8, 0.86, 0, a * 0.92);
      this.petal(d, 92 + 14 * o, 0.8, 0.86, 0, a * 0.92);
    }
    const back = 14 + 62 * o;
    this.petal(d, -back, 1, 1, 0, a);
    this.petal(d, -0.5 * back, 1, 1, 0, a);
    this.petal(d, 0.5 * back, 1, 1, 0, a);
    this.petal(d, back, 1, 1, 0, a);
    this.petal(d, 0, 1, 1, 0, a);
    const front = 8 + 50 * o;
    this.petal(d, -0.62 * front, 0.86, 0.78, 1, a);
    this.petal(d, 0.62 * front, 0.86, 0.78, 1, a);
    this.petal(d, 0, 0.86, 0.78, 1, a);
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    this.xform.needsUpdate = true;
    this.place.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

class BaithakHooks implements ThemeHooks {
  private readonly state: FrameState;
  private readonly tali: number[];
  private readonly khali: number[];
  private dust: number = DUST_COUNT[1];
  private dustTarget: number = DUST_COUNT[1];

  constructor(
    private readonly stage: Stage,
    private readonly backdrop: Backdrop,
    private readonly fields: LotusField[],
    private readonly tanpura: Mesh,
    private readonly textures: Texture[],
  ) {
    this.state = stage.state;
    const tala = TALAS[stage.template.tala];
    // Tali falls on every vibhag start that is neither Sam nor Khali (teentaal: matras 5 and 13).
    this.tali = [];
    let beat = 0;
    for (const len of tala.vibhags) {
      if (beat !== tala.sam && !tala.khali.includes(beat)) this.tali.push(beat);
      beat += len;
    }
    this.khali = tala.khali;
  }

  onBeat(): void {}

  onSam(): void {}

  onNote(e: Parameters<ThemeHooks["onNote"]>[0]): void {
    // Every stroke sends two concentric ripples across the water from beneath the struck drum.
    const drum = this.stage.locate(e);
    if (drum) this.backdrop.ripple(drum.x, drum.y + drum.scale * 1.12, e.source === "player" ? 1 : 0.6, this.state.now);
  }

  onIntensity(level: 0 | 1 | 2 | 3): void {
    this.dustTarget = DUST_COUNT[level];
  }

  update(dt: number): void {
    const f = this.state;
    const cycleS = f.beats * f.beatDur;
    const sec = f.cyclePhase * cycleS;
    const moving = !f.reducedMotion;

    // Khali: the whole pond dims 42 percent for the empty beat and recovers, expDecay(1.6) in beats.
    let dim = 0;
    if (moving) {
      for (const k of this.khali) {
        const since = sec / f.beatDur - k;
        if (since >= 0 && since < 2) dim = 0.42 * Math.exp(-since * 1.6);
      }
    }
    this.backdrop.dim = dim;
    this.stage.dim = dim;
    // The tanpura drone is the slow drift of the water lines; with nobody playing the water is still.
    this.backdrop.drift += ((f.present && moving ? 1 : 0) - this.backdrop.drift) * Math.min(1, dt * 2);

    // Moonlight behind the ring, swelling on Sam and a little on every beat.
    const sam = Math.exp(-sec * 1.1);
    this.backdrop.moon(MOON.x, MOON.y, 430 + 60 * sam, 0.22 + 0.3 * sam + 0.06 * expDecay(5, f.beatAge));
    // Sam: light leaves the tala ring at 1500 units per second, a soft warm band that is gone in 1.6 s. It is
    // part of the ground, so it passes behind the garland and the border rather than across them.
    const fade = moving && sec < WAVE_S ? 1 - sec / WAVE_S : 0;
    this.backdrop.wave(MOON.x, MOON.y, sec * WAVE_SPEED, 0.2 * fade * fade);
    this.backdrop.update(f);

    const glow = this.stage.glowBack;
    for (let i = 0; i < STARS; i++) {
      const a = 0.5 + 0.5 * Math.sin(f.now * (1 + hash(i) * 2) + i);
      glow.add(50 + hash(i + 9) * 980, 50 + hash(i + 3) * 470, 5 + 5 * a, STARLIGHT, 0.7 * a);
    }

    const pulse = expDecay(4, f.beatAge);
    for (const field of this.fields) {
      field.begin();
      for (const d of field.lotuses) {
        // Whole pixels, like the leaves and stems the lotus sits on.
        const dx = Math.round(f.parallaxX * d.parallax);
        const dy = Math.round(f.parallaxY * d.parallax);
        const tau = sec - d.delay;
        // Before the light arrives the lotus is still closing from the last cycle.
        const since = tau < 0 ? tau + cycleS : tau;
        let pulses = 0;
        for (const at of this.tali) {
          const t = tau - at * f.beatDur;
          if (t > 0 && t < 2.4) pulses += Math.sin((Math.PI * t) / 2.4);
        }
        // Each lotus snaps open as the light passes (outBack over 700 ms), then closes over the rest of the cycle.
        const env = since < 0.7 ? outBack(since / 0.7) : 1 - 0.85 * clamp((since - 0.7) / (cycleS - 2.2));
        const sway = 0.04 * Math.sin(f.now * 1.4 + d.phase * TAU);
        // Higher intensity brings the deeper layers onto the beat: mid at level 2, far at level 3.
        const onBeat = f.intensity >= d.joins ? 0.1 * pulse : 0;
        field.lotus(d, moving ? clamp(0.1 + 0.9 * env + 0.3 * pulses + sway + onBeat) : 0.6, dx, dy);
        if (moving && tau > 0 && tau < 1.1) glow.add(d.x + dx, d.y - 55 * d.s + dy, 170 * d.s, LOTUS_GLOW, 0.55 * (1 - tau / 1.1));
      }
      field.end();
    }

    // Gold dust rises all the time and thickens with intensity, crossfading over about a beat.
    const target = (f.reducedMotion ? DUST_COUNT[1] : this.dustTarget) * (f.quality >= 1 ? 0.5 : 1);
    this.dust += (target - this.dust) * Math.min(1, (dt / f.beatDur) * 3);
    const front = this.stage.glowFront;
    const n = Math.round(this.dust);
    for (let i = 0; i < n; i++) {
      const speed = 18 + 50 * hash(i);
      const y = 1900 - ((hash(i + 40) * 1400 + f.now * speed) % 1400);
      const x = 40 + hash(i + 80) * 1000 + 22 * Math.sin(f.now * 0.6 + i);
      // The first 150 motes are the base field; the ones intensity adds are finer, so the air thickens without whiting out.
      const fine = i < DUST_COUNT[1] ? 1 : 0.55;
      front.add(x, y, (4 + 7 * hash(i + 5)) * fine, DUST, (0.35 + 0.5 * Math.abs(Math.sin(f.now * 2 + i))) * clamp((1900 - y) / 300) * fine);
    }

    // The drone shows on the tanpura as its strings shimmering.
    const su = (this.tanpura.material as ShaderMaterial).uniforms;
    su.uTime!.value = f.now;
    su.uAmp!.value = f.present && moving ? 1.6 : 0;
  }

  dispose(): void {
    this.backdrop.dispose();
    for (const field of this.fields) field.dispose();
    this.tanpura.removeFromParent();
    this.tanpura.geometry.dispose();
    (this.tanpura.material as ShaderMaterial).dispose();
    for (const t of this.textures) t.dispose();
  }
}

export const BAITHAK_THEME: Theme = {
  id: "baithak",
  palette: PALETTE,

  async build(stage: Stage): Promise<ThemeHooks> {
    const scene = stage.scene;
    // Settled, not all: if any art fails to load, a backdrop that did get built must still be disposed.
    const [back, pond, lotus, drone] = await Promise.allSettled([
      Backdrop.create(
        scene,
        {
          art: "backdrop-baithak",
          ground: ["#bk-ground", "#bk-moonglow-rect", "#bk-stars", "#bk-trees", "#bk-water"],
          // The painted lotuses are the static fallback; the renderer blooms its own at the same places.
          layers: DEPTHS.map((d) => ({ select: `#bk-layer-${d.name}`, strip: ".bk-lotuses", parallax: d.parallax, order: d.order })),
          // 36 wide: the frame's inner gold line is centred on 34 and reaches 35.5.
          border: { frame: "g#bk-border", width: 36, top: "#bk-frieze" },
          waterTop: WATER_TOP,
        },
        PALETTE,
      ),
      loadArt("backdrop-baithak"),
      loadArt("lotus"),
      loadArt("tanpura"),
    ]);
    if (back.status === "rejected" || pond.status === "rejected" || lotus.status === "rejected" || drone.status === "rejected") {
      if (back.status === "fulfilled") back.value.dispose();
      throw [back, pond, lotus, drone].find((r) => r.status === "rejected")!.reason;
    }
    const backdrop = back.value;
    const art = pond.value;
    const lotusArt = lotus.value;
    const tanpuraArt = drone.value;
    const textures: Texture[] = [];
    const fields: LotusField[] = [];
    let tanpura: Mesh | undefined;
    try {
      const [petalBack, petalFront, tanpuraBody] = await Promise.all([
        rasterize(lotusArt, { select: ["#lotus-petal"], box: PETAL, density: 2, local: true, mipmaps: true }),
        rasterize(lotusArt, { select: ["#lotus-petal"], box: PETAL, density: 2, local: true, mipmaps: true, mutate: (el) => el.setAttribute("class", "lp-front") }),
        rasterize(tanpuraArt, { select: ["#tanpura"], strip: "#tanpura-strings", box: TANPURA.box, density: 1, mipmaps: true }),
      ]);
      textures.push(petalBack, petalFront, tanpuraBody);

      const grow = (depth: (typeof DEPTHS)[number]): Lotus[] =>
        [...art.doc.querySelectorAll(`.bk-lotus[data-layer="${depth.name}"]`)].map((el) => {
          const [x = 0, y = 0, s = 1] = numbers(el.getAttribute("transform"));
          return {
            x,
            y,
            s,
            phase: Number(el.getAttribute("data-phase") ?? 0),
            delay: Math.hypot(x - MOON.x, y - MOON.y) / WAVE_SPEED,
            alpha: depth.alpha,
            parallax: depth.parallax,
            joins: depth.joins,
          };
        });
      // Far and mid lotuses share one draw, behind the player; the near ones are a second, in front.
      fields.push(new LotusField([...grow(DEPTHS[0]), ...grow(DEPTHS[1])], petalBack, petalFront, Z.backArt + 10));
      fields.push(new LotusField(grow(DEPTHS[2]), petalBack, petalFront, Z.frontArt + 10));
      for (const field of fields) scene.add(field.mesh);

      // Body and strings are one draw: four strings from the pegs (y 92) to the bridge (y 742), their x at
      // each end read off tanpura.svg, drawn over the body in its own shader.
      const { box } = TANPURA;
      tanpura = new Mesh(
        new PlaneGeometry(box.w, box.h),
        new ShaderMaterial({
          ...PREMULTIPLIED,
          uniforms: { uMap: { value: tanpuraBody }, uTime: { value: 0 }, uAmp: { value: 0 }, uColor: { value: rgb(0xfff3c4) } },
          vertexShader: /* glsl */ `
            varying vec2 vUv;
            varying vec2 vPos;
            void main() {
              vUv = uv;
              vPos = position.xy + vec2(${(box.x + box.w / 2).toFixed(1)}, ${(box.y + box.h / 2).toFixed(1)});
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
          fragmentShader: /* glsl */ `
            uniform sampler2D uMap;
            uniform float uTime;
            uniform float uAmp;
            uniform vec3 uColor;
            varying vec2 vUv;
            varying vec2 vPos;
            void main() {
              vec4 c = texture2D(uMap, vUv);
              float v = (vPos.y - 92.0) / 650.0;
              if (v > 0.0 && v < 1.0) {
                float a = 0.0;
                for (int i = 0; i < 4; i++) {
                  float fi = float(i);
                  float x = mix(108.0 + 8.0 * fi, 102.0 + 12.0 * fi, v);
                  x += uAmp * sin(3.14159 * v) * sin(uTime * (38.0 + 7.0 * fi) + fi * 1.7);
                  a = max(a, 1.0 - smoothstep(0.6, 1.9, abs(vPos.x - x)));
                }
                c = mix(c, vec4(uColor, 1.0), a);
              }
              gl_FragColor = c;
            }`,
        }),
      );
      // Placed so the gourd's centre lands on `gourdAt` after the lean.
      const k = TANPURA.scale;
      const cos = Math.cos(TANPURA.lean);
      const sin = Math.sin(TANPURA.lean);
      const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
      const gx = (TANPURA.gourd.x - centre.x) * k;
      const gy = (TANPURA.gourd.y - centre.y) * k;
      tanpura.position.set(TANPURA.gourdAt.x - (gx * cos - gy * sin), TANPURA.gourdAt.y - (gx * sin + gy * cos), 0);
      tanpura.rotation.z = TANPURA.lean;
      tanpura.scale.set(k, k, 1);
      tanpura.renderOrder = Z.player - 10;
      scene.add(tanpura);

      return new BaithakHooks(stage, backdrop, fields, tanpura, textures);
    } catch (e) {
      backdrop.dispose();
      for (const field of fields) field.dispose();
      tanpura?.removeFromParent();
      for (const t of textures) t.dispose();
      throw e;
    }
  },
};
