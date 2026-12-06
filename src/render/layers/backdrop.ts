import { Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, Vector2, Vector4, type Scene, type Texture } from "three";
import { FLAT, artMaterial, loadArt, rasterize, type Box } from "../assets";
import { rgb } from "../math";
import { Z, type FrameState, type Palette } from "../theme";

/** What a theme hands the backdrop: which groups of its SVG make the ground, the depth layers and the border. */
export interface BackdropSpec {
  /** File under public/stage-art, without the extension. */
  art: string;
  /** Selectors painted into the opaque ground. */
  ground: string[];
  /** Depth layers, back to front. `parallax` 1 moves with the full head offset. */
  layers: Array<{ select: string; strip?: string; parallax: number; order: number; box: Box }>;
  /** Selectors of the frame drawn over everything. */
  border: string[];
  /** Stage y where the water starts; ripples and drift only show below it. */
  waterTop: number;
}

const RIPPLES = 8;
const W = 1080;
const H = 1920;

/**
 * The painted world: an opaque ground whose shader carries the water (drone drift and strike ripples), the
 * SVG depth layers with head parallax, a dimmer for the empty beat, and the border on top.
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
    const [ground, border, ...layers] = await Promise.all([
      rasterize(art, { select: spec.ground, box: full, density: 1 }),
      rasterize(art, { select: spec.border, box: full, density: 1 }),
      ...spec.layers.map((l) => rasterize(art, { select: [l.select], strip: l.strip, box: l.box, density: 1 })),
    ]);
    return new Backdrop(scene, spec, palette, ground!, border!, layers);
  }

  private constructor(scene: Scene, spec: BackdropSpec, palette: Palette, ground: Texture, border: Texture, layers: Texture[]) {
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
        uRipples: { value: Array.from({ length: RIPPLES }, () => new Vector4(0, 0, -100, 0)) },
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
        uniform vec4 uRipples[${RIPPLES}];
        varying vec2 vPos;
        void main() {
          vec2 p = vPos;
          float depth = clamp((p.y - uWaterTop) / (uSize.y - uWaterTop), 0.0, 1.0);
          float water = smoothstep(0.0, 0.04, depth);
          // The drone: water lines sway slowly, more the nearer they are.
          vec2 shift = vec2(water * uDrift * uDisplace * (5.0 + 11.0 * depth) * sin(p.y * 0.045 + uTime * 0.9), 0.0);
          float light = 0.0;
          for (int i = 0; i < ${RIPPLES}; i++) {
            vec4 r = uRipples[i];
            float age = uTime - r.z;
            if (age <= 0.0 || age >= 1.6) continue;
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
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.ground = new Mesh(quad, this.groundMaterial);
    this.ground.position.set(W / 2, H / 2, 0);
    this.ground.renderOrder = Z.ground;
    scene.add(this.ground);

    spec.layers.forEach((l, i) => {
      const mesh = new Mesh(
        new PlaneGeometry(l.box.w, l.box.h),
        artMaterial(layers[i]!),
      );
      mesh.renderOrder = l.order;
      const x = l.box.x + l.box.w / 2;
      const y = l.box.y + l.box.h / 2;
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

    this.border = new Mesh(quad, artMaterial(border));
    this.border.position.set(W / 2, H / 2, 0);
    this.border.renderOrder = Z.border;
    scene.add(this.border);
  }

  /** Two concentric ripples spreading across the water from (x, y). */
  ripple(x: number, y: number, strength: number, now: number): void {
    const slots = this.groundMaterial.uniforms.uRipples!.value as Vector4[];
    slots[this.nextRipple]!.set(x, y, now, strength);
    this.nextRipple = (this.nextRipple + 1) % RIPPLES;
  }

  update(f: FrameState): void {
    const u = this.groundMaterial.uniforms;
    u.uTime!.value = f.now;
    u.uDrift!.value = this.drift;
    u.uDisplace!.value = f.quality >= 2 ? 0 : 1;
    for (const l of this.layers) l.mesh.position.set(l.x + f.parallaxX * l.parallax, l.y + f.parallaxY * l.parallax, 0);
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
    for (const l of this.layers) l.mesh.geometry.dispose();
    for (const t of this.textures) t.dispose();
  }
}
