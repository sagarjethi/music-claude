import {
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type Scene,
  type Texture,
} from "three";
import { PREMULTIPLIED, artMaterial, loadArt, rasterize, type Box } from "../assets";
import { bolLabel } from "../devanagari";
import { TAU, expDecay, rgb } from "../math";
import { disposeText, makeText, setText, setTextScale, type SdfText } from "../text";
import { Z, type FrameState, type Palette } from "../theme";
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
/** Type sizes from the visual spec, section 4: bol in the ring centre 66 to 72, Latin under a bol 34 to 42 at 800. */
const BOL_SIZE = 66;
const LATIN_SIZE = 34;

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
 * Three draws for the art (plaque, petals, playhead) and the two text meshes.
 */
export class TalaRing {
  /** Resolves when the pod shows the current beat's bol; text is laid out off the main thread. */
  settled: Promise<unknown> = Promise.resolve();

  private readonly group = new Group();
  private readonly textures: Texture[] = [];
  private petals!: InstancedBufferAttribute;
  private plaque!: ShaderMaterial;
  private playhead!: Mesh;
  private bol!: SdfText;
  private latin!: SdfText;
  private beats = 16;
  private theka: string[] = [];
  private shownBeat = -1;

  private constructor(
    private readonly scene: Scene,
    private readonly palette: Palette,
  ) {
    this.group.position.set(CX, CY, 0);
    this.group.scale.set(SCALE, SCALE, 1);
    scene.add(this.group);
  }

  static async create(scene: Scene, palette: Palette, t: Template): Promise<TalaRing> {
    const ring = new TalaRing(scene, palette);
    try {
      await ring.build(t);
    } catch (e) {
      ring.dispose();
      throw e;
    }
    return ring;
  }

  private async build(t: Template): Promise<void> {
    const id = `ring-${t.tala}`;
    const art = await loadArt(`tala-${id}`);
    this.beats = TALAS[t.tala].beats;
    this.theka = t.patterns[1].flat();
    const part = (name: string) => `#${id}-${name}`;
    // The pod and its dotted ring lie inside the petals' inner ends, so they are part of the plaque raster.
    const plaqueParts = [part("plaque-disc"), part("beads"), part("vibhags"), part("inner-petals"), part("pod"), `${part("pod")} + circle`];
    const [base, idle, gold, head] = await Promise.all([
      rasterize(art, { select: plaqueParts, box: ART, density: 1, mipmaps: true }),
      rasterize(art, { select: [part("matras")], box: ART, density: 1, mipmaps: true }),
      rasterize(art, { select: [part("matras")], box: ART, density: 1, mipmaps: true, mutate: gild }),
      rasterize(art, { select: [part("playhead")], box: PLAYHEAD, density: 1.5, mipmaps: true, mutate: (el) => el.removeAttribute("style") }),
    ]);
    this.textures.push(base!, idle!, gold!, head!);

    // The plaque's shader also carries the two lights that move: the glow under the lit petal and the
    // current sixteenth's bead, doubled in size.
    this.plaque = new ShaderMaterial({
      ...PREMULTIPLIED,
      uniforms: {
        uMap: { value: base },
        // Ring units: x, y, strength.
        uLit: { value: new Vector3(0, 0, 0) },
        uBead: { value: new Vector3(0, -BEAD_RADIUS, 1) },
        uGlow: { value: [1, 214 / 255, 120 / 255] },
        uBeadColor: { value: rgb(0xfff8dc) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec2 vPos;
        void main() {
          vUv = uv;
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec3 uLit;
        uniform vec3 uBead;
        uniform vec3 uGlow;
        uniform vec3 uBeadColor;
        varying vec2 vUv;
        varying vec2 vPos;
        void main() {
          vec4 c = texture2D(uMap, vUv);
          float r = length(vPos - uLit.xy) / 150.0;
          float glow = r < 0.35 ? mix(1.0, 0.45, r / 0.35) : mix(0.45, 0.0, clamp((r - 0.35) / 0.65, 0.0, 1.0));
          c.rgb += uGlow * glow * 0.75 * uLit.z;
          float bead = 1.0 - smoothstep(8.0, 10.0, length(vPos - uBead.xy));
          c = mix(c, vec4(uBeadColor, 1.0), bead * uBead.z);
          gl_FragColor = c;
        }`,
    });
    const baseMesh = new Mesh(new PlaneGeometry(ART.w, ART.h), this.plaque);
    baseMesh.renderOrder = Z.hud;
    this.group.add(baseMesh);

    const quad = new PlaneGeometry(PETAL.w, PETAL.h);
    quad.translate(PETAL.x + PETAL.w / 2, PETAL.y + PETAL.h / 2, 0);
    const petalGeometry = new InstancedBufferGeometry();
    petalGeometry.index = quad.index;
    petalGeometry.setAttribute("position", quad.getAttribute("position"));
    // Per petal: angle, gold (0 idle, 1 played), flash (1 at the beat, decaying).
    this.petals = new InstancedBufferAttribute(new Float32Array(this.beats * 3), 3).setUsage(DynamicDrawUsage);
    for (let i = 0; i < this.beats; i++) this.petals.array[i * 3] = (i / this.beats) * TAU;
    petalGeometry.setAttribute("aPetal", this.petals);
    petalGeometry.instanceCount = this.beats;
    const petalMesh = new Mesh(
      petalGeometry,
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

    const headGeometry = new PlaneGeometry(PLAYHEAD.w, PLAYHEAD.h);
    headGeometry.translate(PLAYHEAD.x + PLAYHEAD.w / 2, PLAYHEAD.y + PLAYHEAD.h / 2, 0);
    this.playhead = new Mesh(headGeometry, artMaterial(head!));
    this.playhead.renderOrder = Z.hud + 2;
    this.group.add(this.playhead);

    // Ring units are half stage pixels, so the text meshes live outside the scaled group. The bol sits on the
    // dark pod and needs no outline; its Latin name hangs below, over the petals, and carries an ink one.
    this.bol = makeText("", { role: "display", size: BOL_SIZE, color: this.palette.lightHigh, renderOrder: Z.hud + 4 });
    this.bol.position.set(CX, CY + 19, 0);
    this.latin = makeText("", { role: "uiHeavy", size: LATIN_SIZE, color: this.palette.text, outline: 4.5, renderOrder: Z.hud + 5 });
    this.latin.position.set(CX, CY + 70, 0);
    this.scene.add(this.bol, this.latin);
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

    const lit = (beat / this.beats) * TAU;
    (this.plaque.uniforms.uLit!.value as Vector3).set(210 * Math.sin(lit), -210 * Math.cos(lit), flash);
    const bead = ((beat * 4 + f.pos.sixteenth) / (this.beats * 4)) * TAU;
    (this.plaque.uniforms.uBead!.value as Vector3).set(BEAD_RADIUS * Math.sin(bead), -BEAD_RADIUS * Math.cos(bead), 1);
    this.playhead.rotation.z = f.cyclePhase * TAU;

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
    if (this.bol) disposeText(this.bol);
    if (this.latin) disposeText(this.latin);
    for (const t of this.textures) t.dispose();
  }
}
