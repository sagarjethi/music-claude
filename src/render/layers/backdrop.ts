import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector4,
  type Scene,
  type Texture,
} from "three";
import { FLAT, artMaterial, loadArt, measure, rasterize, type Box } from "../assets";
import { rgb } from "../math";
import { STAGE_H, STAGE_W, Z, type FrameState, type Palette } from "../theme";

/** What a theme hands the backdrop: which groups of its SVG make the ground, the depth layers and the border. */
export interface BackdropSpec {
  /** File under public/stage-art, without the extension. */
  art: string;
  /** Selectors painted into the opaque ground. */
  ground: string[];
  /** Depth layers, back to front. `parallax` 1 moves with the full head offset. Each is cropped to its own art. */
  layers: Array<{ select: string; strip?: string; parallax: number; order: number }>;
  /** The frame drawn over everything: `frame` runs round the edge `width` units deep, `top` hangs below the top edge. */
  border: { frame: string; width: number; top: string };
  /** Stage y where the water starts; ripples and drift only show below it. */
  waterTop: number;
}

const RIPPLES = 8;
const W = STAGE_W;
const H = STAGE_H;

/** One mesh of axis-aligned rectangles in stage pixels, textured by position, so a frame costs no fill in its middle. */
function strips(boxes: Box[]): BufferGeometry {
  const position = new Float32Array(boxes.length * 12);
  const uv = new Float32Array(boxes.length * 8);
  const index: number[] = [];
  boxes.forEach((b, i) => {
    const corners = [b.x, b.y, b.x + b.w, b.y, b.x + b.w, b.y + b.h, b.x, b.y + b.h];
    for (let c = 0; c < 4; c++) {
      const x = corners[c * 2]!;
      const y = corners[c * 2 + 1]!;
      position.set([x, y, 0], i * 12 + c * 3);
      uv.set([x / W, y / H], i * 8 + c * 2);
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** The part of `box` on stage, on whole pixels so the raster lands 1:1. */
function onStage(box: Box): Box {
  const x = Math.max(0, Math.floor(box.x));
  const y = Math.max(0, Math.floor(box.y));
  return { x, y, w: Math.min(W, Math.ceil(box.x + box.w)) - x, h: Math.min(H, Math.ceil(box.y + box.h)) - y };
}

/**
 * The painted world: an opaque ground whose shader carries the water (drone drift and strike ripples), the
 * moonlight and the light that leaves the moon on Sam; the SVG depth layers with head parallax; a dimmer for
 * the empty beat; and the border on top.
 */
export class Backdrop {
  /** 0..1, how far the scene is dimmed (Khali). */
  dim = 0;
  /** 0..1, how much the water lines drift (the drone). */
  drift = 0;

  private readonly ground: Mesh;
  private readonly groundMaterial: ShaderMaterial;
  private readonly layers: Array<{ mesh: Mesh; parallax: number; x: number; y: number }> = [];
  private readonly dimmer: Mesh;
  private readonly border: Mesh;
  private readonly textures: Texture[] = [];
  private nextRipple = 0;

  static async create(scene: Scene, spec: BackdropSpec, palette: Palette): Promise<Backdrop> {
    const art = await loadArt(spec.art);
    const full: Box = { x: 0, y: 0, w: W, h: H };
    const boxes = spec.layers.map((l) => onStage(measure(art, l.select, 6, l.strip)));
    const hang = onStage(measure(art, spec.border.top, 4));
    const [ground, border, ...layers] = await Promise.all([
      rasterize(art, { select: spec.ground, box: full, density: 1 }),
      rasterize(art, { select: [spec.border.top, spec.border.frame], box: full, density: 1 }),
      ...spec.layers.map((l, i) => rasterize(art, { select: [l.select], strip: l.strip, box: boxes[i]!, density: 1 })),
    ]);
    return new Backdrop(scene, spec, palette, ground!, border!, layers, boxes, hang.y + hang.h);
  }

  private constructor(
    scene: Scene,
    spec: BackdropSpec,
    palette: Palette,
    ground: Texture,
    border: Texture,
    layers: Texture[],
    boxes: Box[],
    hangBottom: number,
  ) {
    this.textures.push(ground, border, ...layers);
    const quad = new PlaneGeometry(W, H);
    this.groundMaterial = new ShaderMaterial({
      ...FLAT,
      transparent: false,
      uniforms: {
        uMap: { value: ground },
        uSize: { value: new Vector2(W, H) },
        uTime: { value: 0 },
        uDrift: { value: 0 },
        uDisplace: { value: 1 },
        uWaterTop: { value: spec.waterTop },
        uLight: { value: rgb(palette.lightHigh) },
        uWarm: { value: rgb(palette.light) },
        uRipples: { value: Array.from({ length: RIPPLES }, () => new Vector4(0, 0, -100, 0)) },
        uMoon: { value: new Vector4(0, 0, 1, 0) },
        uWave: { value: new Vector4(0, 0, 0, 0) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vPos;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vPos = world.xy;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec2 uSize;
        uniform float uTime;
        uniform float uDrift;
        uniform float uDisplace;
        uniform float uWaterTop;
        uniform vec3 uLight;
        uniform vec3 uWarm;
        uniform vec4 uRipples[${RIPPLES}];
        uniform vec4 uMoon;
        uniform vec4 uWave;
        varying vec2 vPos;
        void main() {
          vec2 p = vPos;
          float depth = clamp((p.y - uWaterTop) / (uSize.y - uWaterTop), 0.0, 1.0);
          float water = smoothstep(0.0, 0.04, depth);
          // The drone: water lines sway slowly, more the nearer they are.
          vec2 shift = vec2(water * uDrift * uDisplace * (5.0 + 11.0 * depth) * sin(p.y * 0.045 + uTime * 0.9), 0.0);
          float light = 0.0;
          // Ripples live on the water only, and each is skipped outside its own outer ellipse, so a pixel pays
          // for the one or two ripples that reach it rather than for all of them.
          for (int i = 0; i < ${RIPPLES}; i++) {
            vec4 r = uRipples[i];
            float age = uTime - r.z;
            if (water <= 0.0 || age <= 0.0 || age >= 1.6) continue;
            vec2 reach = (p - r.xy) / (vec2(60.0 + age * 300.0, 18.0 + age * 90.0) + 8.0);
            if (dot(reach, reach) > 1.0) continue;
            float fade = 1.0 - age / 1.6;
            for (int k = 0; k < 2; k++) {
              vec2 radii = vec2(60.0 + age * 300.0, 18.0 + age * 90.0) * (k == 0 ? 1.0 : 0.62);
              vec2 d = (p - r.xy) / radii;
              float l = length(d) + 1e-4;
              // Distance to the ellipse in pixels, from the gradient of its implicit form.
              float px = (l - 1.0) * l / length(d / radii);
              float width = 5.0 * fade + 1.0;
              float line = (1.0 - smoothstep(width * 0.5 - 1.0, width * 0.5 + 1.0, abs(px))) * water;
              light += 0.5 * fade * line * r.w;
              shift += uDisplace * (d / l) * line * 5.0 * fade;
            }
          }
          vec3 c = texture2D(uMap, (p + shift) / uSize).rgb + uLight * light;
          // Moonlight: the soft glow behind the tala ring (x, y, radius, strength).
          float m = length(p - uMoon.xy) / uMoon.z;
          c += uWarm * uMoon.w * (m < 0.35 ? mix(1.0, 0.45, m / 0.35) : mix(0.45, 0.0, clamp((m - 0.35) / 0.65, 0.0, 1.0)));
          // Sam: a soft warm band of light leaving the moon (x, y, radius, strength).
          float w = (length(p - uWave.xy) - uWave.z) / 30.0;
          c += uWarm * uWave.w * exp(-w * w);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.ground = new Mesh(quad, this.groundMaterial);
    this.ground.position.set(W / 2, H / 2, 0);
    this.ground.renderOrder = Z.ground;
    scene.add(this.ground);

    spec.layers.forEach((l, i) => {
      const box = boxes[i]!;
      const mesh = new Mesh(new PlaneGeometry(box.w, box.h), artMaterial(layers[i]!));
      mesh.renderOrder = l.order;
      const x = box.x + box.w / 2;
      const y = box.y + box.h / 2;
      mesh.position.set(x, y, 0);
      scene.add(mesh);
      this.layers.push({ mesh, parallax: l.parallax, x, y });
    });

    const ink = rgb(palette.ground);
    const dimMaterial = new MeshBasicMaterial({ ...FLAT, opacity: 0 });
    dimMaterial.color.setRGB(ink[0] * 0.4, ink[1] * 0.4, ink[2] * 0.4);
    this.dimmer = new Mesh(quad, dimMaterial);
    this.dimmer.position.set(W / 2, H / 2, 0);
    this.dimmer.renderOrder = Z.frontArt + 50;
    this.dimmer.visible = false;
    scene.add(this.dimmer);

    // The border is four strips round the edge, not a full-stage layer, so its empty middle costs nothing.
    const edge = spec.border.width;
    const top = Math.max(edge, Math.ceil(hangBottom));
    this.border = new Mesh(
      strips([
        { x: 0, y: 0, w: W, h: top },
        { x: 0, y: H - edge, w: W, h: edge },
        { x: 0, y: top, w: edge, h: H - edge - top },
        { x: W - edge, y: top, w: edge, h: H - edge - top },
      ]),
      artMaterial(border),
    );
    this.border.renderOrder = Z.border;
    this.border.frustumCulled = false;
    scene.add(this.border);
  }

  /** Two concentric ripples spreading across the water from (x, y). */
  ripple(x: number, y: number, strength: number, now: number): void {
    const slots = this.groundMaterial.uniforms.uRipples!.value as Vector4[];
    slots[this.nextRipple]!.set(x, y, now, strength);
    this.nextRipple = (this.nextRipple + 1) % RIPPLES;
  }

  /** The glow behind the tala ring. */
  moon(x: number, y: number, radius: number, strength: number): void {
    (this.groundMaterial.uniforms.uMoon!.value as Vector4).set(x, y, radius, strength);
  }

  /** The band of light leaving the moon on Sam; strength 0 turns it off. */
  wave(x: number, y: number, radius: number, strength: number): void {
    (this.groundMaterial.uniforms.uWave!.value as Vector4).set(x, y, radius, strength);
  }

  update(f: FrameState): void {
    const u = this.groundMaterial.uniforms;
    u.uTime!.value = f.now;
    u.uDrift!.value = this.drift;
    u.uDisplace!.value = f.quality >= 2 ? 0 : 1;
    // Whole pixels: the layers are rastered 1:1, and a fractional offset would soften them.
    for (const l of this.layers) l.mesh.position.set(l.x + Math.round(f.parallaxX * l.parallax), l.y + Math.round(f.parallaxY * l.parallax), 0);
    const dim = this.dimmer.material as MeshBasicMaterial;
    dim.opacity = this.dim;
    this.dimmer.visible = this.dim > 0.004;
  }

  dispose(): void {
    for (const mesh of [this.ground, this.dimmer, this.border, ...this.layers.map((l) => l.mesh)]) {
      mesh.removeFromParent();
      (mesh.material as MeshBasicMaterial | ShaderMaterial).dispose();
    }
    this.ground.geometry.dispose();
    this.border.geometry.dispose();
    for (const l of this.layers) l.mesh.geometry.dispose();
    for (const t of this.textures) t.dispose();
  }
}
