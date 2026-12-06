import {
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  type Texture,
} from "three";
import { ADDITIVE, PREMULTIPLIED, artMaterial, loadArt, numbers, rasterize, type Box } from "../assets";
import { Backdrop } from "../layers/backdrop";
import { TAU, clamp, expDecay, hash, outBack, rgb, type Rgb } from "../math";
import { BLOOM_LAYER, Z, type FrameState, type Palette, type Theme, type ThemeHooks } from "../theme";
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
const POND: Box = { x: 0, y: WATER_TOP, w: 1080, h: 1920 - WATER_TOP };
/** The tala ring hangs where the moon would; Sam's light leaves from here. */
const MOON = { x: 540, y: 400 };
const WAVE_SPEED = 1500;
const WAVE_S = 1.6;
const DEPTHS = [
  { name: "far", parallax: 0.15, alpha: 0.7, order: Z.farArt },
  { name: "mid", parallax: 0.4, alpha: 0.9, order: Z.backArt },
  { name: "near", parallax: 1, alpha: 1, order: Z.frontArt },
] as const;

const MOONLIGHT: Rgb = [242 / 255, 181 / 255, 68 / 255];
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

interface Lotus {
  x: number;
  y: number;
  s: number;
  phase: number;
  /** Seconds Sam's light takes to reach this lotus. */
  delay: number;
}

/**
 * One depth layer of lotuses, every petal an instance of the same quad. A lotus is one number, its openness:
 * back-row petals fan to k * (14 + 62 o) degrees, the front row to k * (8 + 50 o), and two low petals appear
 * above 0.55 (the formula in lotus.svg).
 */
class LotusLayer {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly xform: InstancedBufferAttribute;
  private readonly place: InstancedBufferAttribute;
  private count = 0;

  constructor(
    readonly lotuses: Lotus[],
    readonly parallax: number,
    private readonly alpha: number,
    back: Texture,
    front: Texture,
    order: number,
  ) {
    const quad = new PlaneGeometry(PETAL.w, PETAL.h);
    quad.translate(PETAL.x + PETAL.w / 2, PETAL.y + PETAL.h / 2, 0);
    this.geometry.index = quad.index;
    this.geometry.setAttribute("position", quad.getAttribute("position"));
    this.geometry.setAttribute("uv", quad.getAttribute("uv"));
    const capacity = lotuses.length * PETALS_PER_LOTUS;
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
    this.mesh.renderOrder = order + 10;
    this.mesh.layers.enable(BLOOM_LAYER);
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
    p[i * 4] = d.x;
    p[i * 4 + 1] = d.y;
    p[i * 4 + 2] = alpha;
    p[i * 4 + 3] = front;
  }

  /** Draws one lotus at openness `o` (0 bud .. 1 full bloom). */
  lotus(d: Lotus, o: number): void {
    const a = this.alpha;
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
    private readonly layers: LotusLayer[],
    private readonly wave: Mesh,
    private readonly tanpura: Group,
    private readonly strings: Mesh,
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
    this.backdrop.update(f);

    const glow = this.stage.glowBack;
    const sam = Math.exp(-sec * 1.1);
    glow.add(MOON.x, MOON.y, 430 + 60 * sam, MOONLIGHT, 0.22 + 0.3 * sam + 0.06 * expDecay(5, f.beatAge));
    for (let i = 0; i < STARS; i++) {
      const a = 0.5 + 0.5 * Math.sin(f.now * (1 + hash(i) * 2) + i);
      glow.add(50 + hash(i + 9) * 980, 50 + hash(i + 3) * 470, 5 + 5 * a, STARLIGHT, 0.7 * a);
    }

    // Sam: a ring of light leaves the tala ring at 1500 units per second.
    const waveOn = moving && sec < WAVE_S;
    this.wave.visible = waveOn;
    if (waveOn) {
      const u = (this.wave.material as ShaderMaterial).uniforms;
      u.uRadius!.value = sec * WAVE_SPEED;
      u.uFade!.value = 1 - sec / WAVE_S;
    }

    for (let li = 0; li < this.layers.length; li++) {
      const layer = this.layers[li]!;
      // Higher intensity brings the deeper layers onto the beat: mid at level 2, far at level 3.
      const onBeat = (li === 1 && f.intensity >= 2) || (li === 0 && f.intensity >= 3) ? 0.1 * expDecay(4, f.beatAge) : 0;
      layer.mesh.position.set(f.parallaxX * layer.parallax, f.parallaxY * layer.parallax, 0);
      layer.begin();
      for (const d of layer.lotuses) {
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
        layer.lotus(d, moving ? clamp(0.1 + 0.9 * env + 0.3 * pulses + sway + onBeat) : 0.6);
        if (moving && tau > 0 && tau < 1.1) {
          glow.add(d.x + layer.mesh.position.x, d.y - 55 * d.s + layer.mesh.position.y, 170 * d.s, LOTUS_GLOW, 0.55 * (1 - tau / 1.1));
        }
      }
      layer.end();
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
    const su = (this.strings.material as ShaderMaterial).uniforms;
    su.uTime!.value = f.now;
    su.uAmp!.value = f.present && moving ? 1.6 : 0;
  }

  dispose(): void {
    this.backdrop.dispose();
    for (const l of this.layers) l.dispose();
    this.tanpura.removeFromParent();
    this.tanpura.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        (o.material as ShaderMaterial).dispose();
      }
    });
    this.wave.removeFromParent();
    this.wave.geometry.dispose();
    (this.wave.material as ShaderMaterial).dispose();
    for (const t of this.textures) t.dispose();
  }
}

export const BAITHAK_THEME: Theme = {
  id: "baithak",
  palette: PALETTE,

  async build(stage: Stage): Promise<ThemeHooks> {
    const scene = stage.scene;
    const [backdrop, art, lotusArt, tanpuraArt] = await Promise.all([
      Backdrop.create(
        scene,
        {
          art: "backdrop-baithak",
          ground: ["#bk-ground", "#bk-moonglow-rect", "#bk-stars", "#bk-trees", "#bk-water"],
          // The painted lotuses are the static fallback; the renderer blooms its own at the same places.
          layers: DEPTHS.map((d) => ({ select: `#bk-layer-${d.name}`, strip: ".bk-lotuses", parallax: d.parallax, order: d.order, box: POND })),
          border: ["#bk-frieze", "g#bk-border"],
          waterTop: WATER_TOP,
        },
        PALETTE,
      ),
      loadArt("backdrop-baithak"),
      loadArt("lotus"),
      loadArt("tanpura"),
    ]);

    const [petalBack, petalFront, tanpuraBody] = await Promise.all([
      rasterize(lotusArt, { select: ["#lotus-petal"], box: PETAL, density: 2, local: true, mipmaps: true }),
      rasterize(lotusArt, { select: ["#lotus-petal"], box: PETAL, density: 2, local: true, mipmaps: true, mutate: (el) => el.setAttribute("class", "lp-front") }),
      rasterize(tanpuraArt, { select: ["#tanpura"], strip: "#tanpura-strings", box: { x: -10, y: 0, w: 260, h: 900 }, density: 1 }),
    ]);

    const layers = DEPTHS.map((depth) => {
      const lotuses: Lotus[] = [...art.doc.querySelectorAll(`.bk-lotus[data-layer="${depth.name}"]`)].map((el) => {
        const [x = 0, y = 0, s = 1] = numbers(el.getAttribute("transform"));
        return { x, y, s, phase: Number(el.getAttribute("data-phase") ?? 0), delay: Math.hypot(x - MOON.x, y - MOON.y) / WAVE_SPEED };
      });
      const layer = new LotusLayer(lotuses, depth.parallax, depth.alpha, petalBack, petalFront, depth.order);
      scene.add(layer.mesh);
      return layer;
    });

    const wave = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        ...ADDITIVE,
        uniforms: { uCenter: { value: [MOON.x, MOON.y] }, uRadius: { value: 0 }, uFade: { value: 0 }, uColor: { value: rgb(PALETTE.lightHigh) } },
        vertexShader: /* glsl */ `
          varying vec2 vPos;
          void main() {
            // A full-stage quad, whatever the camera.
            vPos = vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5) * vec2(1080.0, 1920.0);
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec2 uCenter;
          uniform float uRadius;
          uniform float uFade;
          uniform vec3 uColor;
          varying vec2 vPos;
          void main() {
            float width = 16.0 * uFade + 2.0;
            float d = abs(length(vPos - uCenter) - uRadius);
            float line = 1.0 - smoothstep(width * 0.5 - 1.0, width * 0.5 + 1.5, d);
            gl_FragColor = vec4(uColor, 0.55 * uFade * line);
          }`,
      }),
    );
    wave.frustumCulled = false;
    wave.renderOrder = Z.farArt + 5;
    wave.layers.enable(BLOOM_LAYER);
    wave.visible = false;
    scene.add(wave);

    // The tanpura stands at the left edge, leaning 5 degrees (visual spec, section 5, "Melody instrument").
    const tanpura = new Group();
    tanpura.position.set(40, 610, 0);
    tanpura.rotation.z = -5 * DEG;
    tanpura.scale.set(0.72, 0.72, 1);
    const body = new Mesh(new PlaneGeometry(260, 900), artMaterial(tanpuraBody));
    body.position.set(120, 450, 0);
    body.renderOrder = Z.instruments - 20;
    // Four strings from the pegs (y 92) to the bridge (y 742), their x at each end read off tanpura.svg.
    const strings = new Mesh(
      new PlaneGeometry(64, 650),
      new ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms: { uTime: { value: 0 }, uAmp: { value: 0 }, uColor: { value: rgb(0xfff3c4) } },
        vertexShader: /* glsl */ `
          varying vec2 vPos;
          void main() {
            vPos = position.xy + vec2(120.0, 417.0);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uAmp;
          uniform vec3 uColor;
          varying vec2 vPos;
          void main() {
            float v = clamp((vPos.y - 92.0) / 650.0, 0.0, 1.0);
            float a = 0.0;
            for (int i = 0; i < 4; i++) {
              float fi = float(i);
              float x = mix(108.0 + 8.0 * fi, 102.0 + 12.0 * fi, v);
              x += uAmp * sin(3.14159 * v) * sin(uTime * (38.0 + 7.0 * fi) + fi * 1.7);
              a = max(a, 1.0 - smoothstep(0.6, 1.9, abs(vPos.x - x)));
            }
            gl_FragColor = vec4(uColor * a, a);
          }`,
      }),
    );
    strings.position.set(120, 417, 0);
    strings.renderOrder = Z.instruments - 19;
    tanpura.add(body, strings);
    scene.add(tanpura);

    return new BaithakHooks(stage, backdrop, layers, wave, tanpura, strings, [petalBack, petalFront, tanpuraBody]);
  },
};
