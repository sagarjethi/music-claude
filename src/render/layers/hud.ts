import { BufferAttribute, BufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, type Scene, type Texture } from "three";
import { APP_HOST, APP_NAME } from "../../brand";
import { PREMULTIPLIED, artMaterial, canvasTexture } from "../assets";
import { TALA_NAMES } from "../devanagari";
import { rgb } from "../math";
import { disposeText, makeText, type SdfText } from "../text";
import { Z, type FrameState, type Palette } from "../theme";
import type { Template } from "../../templates/types";

/** How the player did on one Play-along note. Drawn by the Play-along task; the stage only carries it. */
export type Judgment = "perfect" | "good" | "miss";

export interface HudState {
  mode: "jam" | "playalong";
  intensity: 0 | 1 | 2 | 3;
  /** Set while recording. The timer is a DOM element; nothing extra is drawn into the clip. */
  recording: { secondsLeft: number } | null;
  /** Play-along numbers; not drawn yet. */
  playalong?: { streak: number; accuracy: number; judgments: Judgment[] };
}

/** The address under the wordmark. One too long for the watermark's 270 units breaks at its first dot. */
const ADDRESS = APP_HOST.length > 20 ? [APP_HOST.slice(0, APP_HOST.indexOf(".")), APP_HOST.slice(APP_HOST.indexOf("."))] : [APP_HOST];
const ADDRESS_SIZE = 26;
/** Right edge of the tala block and the diyas (visual spec, section 5). */
const RIGHT = 1014;
const DIYA_Y = 418;
const DIYA_STEP = 52;
const DIYAS = 3;
/** Texture pixels per stage unit for the small painted lamps. */
const DENSITY = 2;
/** The lamp row's box: three bowls, 4 units of air around them. */
const ROW = { x: RIGHT - 22 - (DIYAS - 1) * DIYA_STEP - 26, y: DIYA_Y - 6, w: (DIYAS - 1) * DIYA_STEP + 52, h: 26 };
/** A flame and its halo, around the wick at the origin. */
const FLAME = { w: 76, h: 84, originY: 64 };

const css = (hex: number, alpha = 1): string => {
  const [r, g, b] = rgb(hex);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${alpha})`;
};

function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = w * DENSITY;
  canvas.height = h * DENSITY;
  const g = canvas.getContext("2d")!;
  g.scale(DENSITY, DENSITY);
  g.lineJoin = "round";
  draw(g);
  return canvasTexture(canvas, true);
}

/**
 * The row of three bowls with `lit` of them burning, counted from the left. An unlit bowl is a dark bowl with
 * a gold rim, so the empty lamps still read against the trees and the row always shows how far there is to go.
 */
function lampRow(palette: Palette, lit: number): Texture {
  return paint(ROW.w, ROW.h, (g) => {
    for (let i = 0; i < DIYAS; i++) {
      const on = i >= DIYAS - lit;
      g.save();
      g.translate(RIGHT - 22 - i * DIYA_STEP - ROW.x, DIYA_Y - ROW.y);
      g.beginPath();
      g.moveTo(-20, 0);
      g.quadraticCurveTo(0, 26, 20, 0);
      g.closePath();
      // Ink first, wider, so the bowl separates from any ground; then the bowl and its rim.
      g.strokeStyle = css(palette.ink);
      g.lineWidth = 7;
      g.stroke();
      g.fillStyle = on ? css(palette.light) : css(palette.ink, 0.82);
      g.fill();
      g.strokeStyle = on ? css(palette.lightHigh) : css(palette.light, 0.9);
      g.lineWidth = 2.5;
      g.stroke();
      g.restore();
    }
  });
}

function flame(palette: Palette): Texture {
  return paint(FLAME.w, FLAME.h, (g) => {
    g.translate(FLAME.w / 2, FLAME.originY);
    const halo = g.createRadialGradient(0, -16, 0, 0, -16, 34);
    halo.addColorStop(0, "rgba(255,200,90,.6)");
    halo.addColorStop(0.35, "rgba(255,200,90,.27)");
    halo.addColorStop(1, "rgba(255,200,90,0)");
    g.fillStyle = halo;
    g.fillRect(-FLAME.w / 2, -FLAME.originY, FLAME.w, FLAME.h);
    g.fillStyle = "#FFF3C4";
    g.strokeStyle = css(palette.accent);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, -2);
    g.bezierCurveTo(-12, -12, -4, -26, 0, -34);
    g.bezierCurveTo(4, -26, 12, -12, 0, -2);
    g.fill();
    g.stroke();
  });
}

/**
 * The in-canvas HUD: the watermark that is in every recording, the tala name and tempo, and one diya per
 * intensity level. Never bloomed, always inside the platform-safe area. The lamps are two draws: the row of
 * bowls, and every flame in one mesh.
 */
export class Hud {
  state: HudState = { mode: "jam", intensity: 1, recording: null };

  private readonly texts: SdfText[] = [];
  private readonly rows: Texture[];
  private readonly fire: Texture;
  private readonly row: Mesh;
  private readonly flames: Mesh;
  private shownLit = -1;

  constructor(
    private readonly scene: Scene,
    palette: Palette,
    template: Template,
  ) {
    const order = Z.hud + 20;
    // Watermark, poster treatment kept light: ivory with an ink outline over a plain sindoor copy set a little
    // down and right, so it still reads at thumbnail size.
    const size = 66;
    const offset = size * 0.055;
    this.text(APP_NAME, 66 + offset, 313 + offset, { role: "display", size, color: palette.accent, align: "left", renderOrder: order });
    this.text(APP_NAME, 66, 313, { role: "display", size, color: palette.text, align: "left", outline: size * 0.04, renderOrder: order + 1 });
    ADDRESS.forEach((line, i) => {
      const y = 339 + i * ADDRESS_SIZE;
      this.text(line, 68, y, { role: "ui", size: ADDRESS_SIZE, color: palette.light, align: "left", outline: 3.5, renderOrder: order + 2 });
    });

    const [devanagari, latin] = TALA_NAMES[template.tala] ?? ["", template.tala];
    this.text(devanagari, RIGHT, 320, { role: "display", size: 56, color: palette.text, align: "right", outline: 56 * 0.08, renderOrder: order + 3 });
    this.text(`${latin}, ${template.bpm} bpm`, RIGHT, 360, { role: "ui", size: 27, color: palette.light, align: "right", outline: 3.5, renderOrder: order + 4 });

    this.rows = [0, 1, 2, 3].map((lit) => lampRow(palette, lit));
    this.row = new Mesh(new PlaneGeometry(ROW.w, ROW.h), artMaterial(this.rows[0]!));
    this.row.position.set(ROW.x + ROW.w / 2, ROW.y + ROW.h / 2, 0);
    this.row.renderOrder = order + 5;
    scene.add(this.row);

    // One quad per lamp, leftmost first. The vertex shader stretches each flame upward from its wick to
    // flicker, and folds away the flames past uLit.
    this.fire = flame(palette);
    const position = new Float32Array(DIYAS * 12);
    const uv = new Float32Array(DIYAS * 8);
    const lamp = new Float32Array(DIYAS * 4 * 3);
    const index: number[] = [];
    for (let n = 0; n < DIYAS; n++) {
      const x = RIGHT - 22 - (DIYAS - 1 - n) * DIYA_STEP;
      for (let c = 0; c < 4; c++) {
        const right = c === 1 || c === 2;
        const bottom = c >= 2;
        position.set([right ? FLAME.w / 2 : -FLAME.w / 2, bottom ? FLAME.h - FLAME.originY : -FLAME.originY, 0], n * 12 + c * 3);
        uv.set([right ? 1 : 0, bottom ? 1 : 0], n * 8 + c * 2);
        lamp.set([x, DIYA_Y, n], (n * 4 + c) * 3);
      }
      index.push(n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("uv", new BufferAttribute(uv, 2));
    geometry.setAttribute("aLamp", new BufferAttribute(lamp, 3));
    geometry.setIndex(index);
    this.flames = new Mesh(
      geometry,
      new ShaderMaterial({
        ...PREMULTIPLIED,
        uniforms: { uMap: { value: this.fire }, uTime: { value: 0 }, uLit: { value: 0 } },
        vertexShader: /* glsl */ `
          attribute vec3 aLamp;
          uniform float uTime;
          uniform float uLit;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            float on = step(aLamp.z, uLit - 0.5);
            float stretch = 1.0 + 0.12 * sin(uTime * 9.0 + aLamp.z * 2.0);
            vec2 p = aLamp.xy + vec2(position.x, position.y * (position.y < 0.0 ? stretch : 1.0)) * on;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          varying vec2 vUv;
          void main() {
            gl_FragColor = texture2D(uMap, vUv);
          }`,
      }),
    );
    this.flames.renderOrder = order + 6;
    this.flames.frustumCulled = false;
    scene.add(this.flames);
  }

  private text(str: string, x: number, y: number, style: Parameters<typeof makeText>[1]): void {
    const t = makeText(str, style);
    t.position.set(x, y, 0);
    this.scene.add(t);
    this.texts.push(t);
  }

  update(f: FrameState): void {
    if (f.intensity !== this.shownLit) {
      this.shownLit = f.intensity;
      (this.row.material as ShaderMaterial).uniforms.uMap!.value = this.rows[f.intensity]!;
    }
    this.flames.visible = f.intensity > 0;
    const u = (this.flames.material as ShaderMaterial).uniforms;
    u.uLit!.value = f.intensity;
    u.uTime!.value = f.reducedMotion ? 0 : f.now;
  }

  dispose(): void {
    for (const t of this.texts) disposeText(t);
    for (const m of [this.row, this.flames]) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as ShaderMaterial).dispose();
    }
    for (const t of [...this.rows, this.fire]) t.dispose();
  }
}
