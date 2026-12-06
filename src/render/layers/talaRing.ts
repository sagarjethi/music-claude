import {
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  type Scene,
  type Texture,
} from "three";
import { PREMULTIPLIED, artMaterial, loadArt, occluder, rasterize, type Box } from "../assets";
import { TAU, expDecay, rgb } from "../math";
import { bolLabel } from "../devanagari";
import { disposeText, makeText, setText, setTextScale, type SdfText } from "../text";
import { BLOOM_LAYER, Z, type FrameState, type Palette } from "../theme";
import type { GlowBatch } from "./effects";
import { TALAS } from "../../engine/tala";
import type { Template } from "../../templates/types";

/** Ring centre and size in stage pixels (visual spec, section 5): the moon of the scene, outer radius 160. */
const CX = 540;
const CY = 404;
const SCALE = 0.5;
/** The ring art's viewBox is 720 units wide, centred on the origin. */
const ART: Box = { x: -360, y: -360, w: 720, h: 720 };
/** One petal's box in ring units before rotation, with room for the Sam petal and its stroke. */
const PETAL: Box = { x: -38, y: -272, w: 76, h: 126 };
const PLAYHEAD: Box = { x: -16, y: -304, w: 32, h: 158 };
const BEAD_RADIUS = 288;

/** Recolours a matra group as "already played": gold fill, solid outline, ink markers. Sam keeps its own red-to-gold. */
function gild(matras: Element): void {
  for (const g of matras.querySelectorAll(".matra:not(.sam)")) {
    const petal = g.querySelector("path");
    if (!petal) continue;
    petal.setAttribute("fill", "url(#ring-teentaal-tali)");
    petal.setAttribute("stroke", "#FFE08A");
    petal.setAttribute("stroke-width", "3");
    petal.removeAttribute("stroke-dasharray");
    petal.removeAttribute("stroke-opacity");
    g.querySelector("circle")?.setAttribute("stroke", "#140B2E");
  }
}

/**
 * The tala ring: a lotus seen from above, one petal per matra, clockwise from Sam at twelve o'clock. Petals
 * already played this cycle stay gold, so the ring fills like a clock and empties on Sam; the current petal
 * swells 1.16x and flashes; the playhead sweeps one turn per cycle; the pod shows the theka's bol.
 */
export class TalaRing {
  private readonly group = new Group();
  private readonly textures: Texture[] = [];
  private petals!: InstancedBufferAttribute;
  private petalGeometry!: InstancedBufferGeometry;
  private playhead!: Mesh;
  private bead!: Mesh;
  private bol!: SdfText;
  private latin!: SdfText;
  private beats = 16;
  private theka: string[] = [];
  private shownBeat = -1;
  /** Resolves when the pod shows the current beat's bol; text is laid out off the main thread. */
  settled: Promise<unknown> = Promise.resolve();

  private constructor(
    scene: Scene,
    private readonly palette: Palette,
    private readonly glow: GlowBatch,
  ) {
    this.group.position.set(CX, CY, 0);
    this.group.scale.set(SCALE, SCALE, 1);
    scene.add(this.group);
  }

  static async create(scene: Scene, palette: Palette, glow: GlowBatch, t: Template): Promise<TalaRing> {
    const ring = new TalaRing(scene, palette, glow);
    await ring.build(t);
    return ring;
  }

  private async build(t: Template): Promise<void> {
    const id = `ring-${t.tala}`;
    const art = await loadArt(`tala-${id}`);
    this.beats = TALAS[t.tala].beats;
    this.theka = t.patterns[1].flat();
    const part = (name: string) => `#${id}-${name}`;
    const [base, idle, gold, head] = await Promise.all([
      rasterize(art, { select: [part("plaque-disc"), part("beads"), part("vibhags"), part("inner-petals")], box: ART, density: 1, mipmaps: true }),
      rasterize(art, { select: [part("matras")], box: ART, density: 1, mipmaps: true }),
      rasterize(art, { select: [part("matras")], box: ART, density: 1, mipmaps: true, mutate: gild }),
      rasterize(art, { select: [part("playhead")], box: PLAYHEAD, density: 1.5, mipmaps: true, mutate: (el) => el.removeAttribute("style") }),
    ]);
    // The pod sits above the petals, so it is drawn from its own raster.
    const podBox: Box = { x: -104, y: -104, w: 208, h: 208 };
    const pod = await rasterize(art, { select: [part("pod"), `${part("pod")} + circle`], box: podBox, density: 1.5, mipmaps: true });
    this.textures.push(base!, idle!, gold!, head!, pod);

    const baseMesh = new Mesh(new PlaneGeometry(ART.w, ART.h), artMaterial(base!));
    baseMesh.renderOrder = Z.hud;
    // The HUD never blooms: the plaque also blocks the moonlight behind it in the bloom pass.
    this.group.add(baseMesh, occluder(baseMesh.geometry, base!, BLOOM_LAYER, Z.hud));

    const quad = new PlaneGeometry(PETAL.w, PETAL.h);
    quad.translate(PETAL.x + PETAL.w / 2, PETAL.y + PETAL.h / 2, 0);
    this.petalGeometry = new InstancedBufferGeometry();
    this.petalGeometry.index = quad.index;
    this.petalGeometry.setAttribute("position", quad.getAttribute("position"));
    // Per petal: angle, gold (0 idle, 1 played), flash (1 at the beat, decaying).
    this.petals = new InstancedBufferAttribute(new Float32Array(this.beats * 3), 3).setUsage(DynamicDrawUsage);
    for (let i = 0; i < this.beats; i++) this.petals.array[i * 3] = (i / this.beats) * TAU;
    this.petalGeometry.setAttribute("aPetal", this.petals);
    this.petalGeometry.instanceCount = this.beats;
    const petalMesh = new Mesh(
      this.petalGeometry,
      new ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms: { uIdle: { value: idle }, uGold: { value: gold }, uFlash: { value: [1, 0.99, 0.9] } },
        vertexShader: /* glsl */ `
          attribute vec3 aPetal;
          varying vec2 vUv;
          varying vec2 vState;
          void main() {
            float c = cos(aPetal.x);
            float s = sin(aPetal.x);
            vec2 p = vec2(c * position.x - s * position.y, s * position.x + c * position.y);
            vUv = (p + ${ART.w / 2}.0) / ${ART.w}.0;
            vState = aPetal.yz;
            // Ring petal: scale 1.16 to 1 about the ring centre.
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p * (1.0 + 0.16 * aPetal.z), 0.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uIdle;
          uniform sampler2D uGold;
          uniform vec3 uFlash;
          varying vec2 vUv;
          varying vec2 vState;
          void main() {
            vec4 c = mix(texture2D(uIdle, vUv), texture2D(uGold, vUv), vState.x);
            c.rgb = mix(c.rgb, uFlash * c.a, 0.55 * vState.y);
            gl_FragColor = c;
          }`,
      }),
    );
    petalMesh.frustumCulled = false;
    petalMesh.renderOrder = Z.hud + 1;
    this.group.add(petalMesh);

    const podMesh = new Mesh(new PlaneGeometry(podBox.w, podBox.h), artMaterial(pod));
    podMesh.renderOrder = Z.hud + 2;
    this.group.add(podMesh);

    const headGeometry = new PlaneGeometry(PLAYHEAD.w, PLAYHEAD.h);
    headGeometry.translate(PLAYHEAD.x + PLAYHEAD.w / 2, PLAYHEAD.y + PLAYHEAD.h / 2, 0);
    this.playhead = new Mesh(headGeometry, artMaterial(head!));
    this.playhead.renderOrder = Z.hud + 4;
    this.group.add(this.playhead);

    // The current sixteenth's bead, doubled in size.
    this.bead = new Mesh(
      new PlaneGeometry(24, 24),
      new ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms: { uColor: { value: rgb(0xfff8dc) } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv * 2.0 - 1.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying vec2 vUv;
          void main() {
            float d = length(vUv) * 12.0;
            float a = 1.0 - smoothstep(8.0, 10.0, d);
            gl_FragColor = vec4(uColor * a, a);
          }`,
      }),
    );
    this.bead.renderOrder = Z.hud + 3;
    this.group.add(this.bead);

    // Ring units are half stage pixels, so the text meshes live outside the scaled group.
    this.bol = makeText("", { role: "display", size: 62, color: this.palette.lightHigh, outline: 2, renderOrder: Z.hud + 5 });
    this.bol.position.set(CX, CY + 10, 0);
    this.latin = makeText("", { role: "ui", size: 26, color: this.palette.text, outline: 2, renderOrder: Z.hud + 5 });
    this.latin.position.set(CX, CY + 37, 0);
    this.group.parent!.add(this.bol, this.latin);
  }

  update(f: FrameState): void {
    const beat = f.pos.beat % this.beats;
    const flash = expDecay(3, f.beatAge);
    const p = this.petals.array;
    for (let i = 0; i < this.beats; i++) {
      p[i * 3 + 1] = i <= beat ? 1 : 0;
      p[i * 3 + 2] = i === beat ? flash : 0;
    }
    this.petals.needsUpdate = true;

    const step = TAU / this.beats;
    const lit = beat * step;
    this.glow.add(CX + SCALE * 210 * Math.sin(lit), CY - SCALE * 210 * Math.cos(lit), SCALE * 150, rgb255, 0.75 * flash);

    this.playhead.rotation.z = f.cyclePhase * TAU;
    const bead = ((beat * 4 + f.pos.sixteenth) / (this.beats * 4)) * TAU;
    this.bead.position.set(BEAD_RADIUS * Math.sin(bead), -BEAD_RADIUS * Math.cos(bead), 0);

    if (beat !== this.shownBeat) {
      this.shownBeat = beat;
      const label = bolLabel(this.theka[beat]);
      this.settled = Promise.all([setText(this.bol, label?.[0] ?? ""), setText(this.latin, label?.[1] ?? "")]);
    }
    // Ring bol: scale 1.22 to 1, expDecay(7).
    setTextScale(this.bol, f.reducedMotion ? 1 : 1 + 0.22 * expDecay(7, f.beatAge));
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        (o.material as ShaderMaterial).dispose();
      }
    });
    disposeText(this.bol);
    disposeText(this.latin);
    for (const t of this.textures) t.dispose();
  }
}

/** The lit petal's glow, the mockups' warm gold. */
const rgb255 = [1, 214 / 255, 120 / 255] as const;
