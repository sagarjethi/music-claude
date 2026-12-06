import { Mesh, PlaneGeometry, type Scene, type ShaderMaterial, type Texture } from "three";
import { artMaterial, canvasTexture } from "../assets";
import { rgb, type Rgb } from "../math";
import { TALA_NAMES } from "../devanagari";
import { disposeText, makeText, type SdfText } from "../text";
import { Z, type FrameState, type Palette } from "../theme";
import type { GlowBatch } from "./effects";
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

const APP_NAME = "AirTaal";
const APP_URL = "airtaal.app";
/** Right edge of the tala block and the diyas (visual spec, section 5). */
const RIGHT = 1014;
const DIYA_Y = 418;
const DIYA_STEP = 52;
/** Texture pixels per stage unit for the small painted lamps. */
const DENSITY = 2;
const FLAME_GLOW: Rgb = [1, 200 / 255, 90 / 255];

const css = (hex: number, alpha = 1): string => {
  const [r, g, b] = rgb(hex);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${alpha})`;
};

function paint(w: number, h: number, ox: number, oy: number, draw: (g: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = w * DENSITY;
  canvas.height = h * DENSITY;
  const g = canvas.getContext("2d")!;
  g.scale(DENSITY, DENSITY);
  g.translate(ox, oy);
  g.lineJoin = "round";
  draw(g);
  return canvasTexture(canvas, true);
}

function bowl(palette: Palette, lit: boolean): Texture {
  return paint(48, 24, 24, 4, (g) => {
    g.fillStyle = lit ? css(palette.light) : css(palette.text, 0.3);
    g.strokeStyle = css(palette.ink);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-20, 0);
    g.quadraticCurveTo(0, 26, 20, 0);
    g.closePath();
    g.fill();
    g.stroke();
  });
}

function flame(palette: Palette): Texture {
  return paint(32, 40, 16, 38, (g) => {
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
 * intensity level. Never bloomed, always inside the platform-safe area.
 */
export class Hud {
  state: HudState = { mode: "jam", intensity: 1, recording: null };

  private readonly texts: SdfText[] = [];
  private readonly meshes: Mesh[] = [];
  private readonly textures: Texture[] = [];
  private readonly lit: Mesh[] = [];
  private readonly unlit: Mesh[] = [];
  private readonly flames: Mesh[] = [];

  constructor(
    private readonly scene: Scene,
    palette: Palette,
    private readonly glow: GlowBatch,
    template: Template,
  ) {
    const order = Z.hud + 20;
    // Watermark, poster treatment: ivory with an ink outline over a sindoor copy set down and right.
    const size = 66;
    const offset = size * 0.075;
    this.text(APP_NAME, 66 + offset, 322 + offset, { role: "display", size, color: palette.accent, align: "left", outline: size * 0.07, renderOrder: order });
    this.text(APP_NAME, 66, 322, { role: "display", size, color: palette.text, align: "left", outline: size * 0.035, renderOrder: order + 1 });
    this.text(APP_URL, 68, 362, { role: "ui", size: 27, color: palette.light, align: "left", outline: 3.5, renderOrder: order + 2 });

    const [devanagari, latin] = TALA_NAMES[template.tala] ?? ["", template.tala];
    this.text(devanagari, RIGHT, 320, { role: "display", size: 56, color: palette.text, align: "right", outline: 56 * 0.08, renderOrder: order + 3 });
    this.text(`${latin}, ${template.bpm} bpm`, RIGHT, 360, { role: "ui", size: 27, color: palette.light, align: "right", outline: 3.5, renderOrder: order + 4 });

    const bowls = [bowl(palette, false), bowl(palette, true)] as const;
    const fire = flame(palette);
    this.textures.push(...bowls, fire);
    for (let i = 0; i < 3; i++) {
      const x = RIGHT - 22 - i * DIYA_STEP;
      this.unlit.push(this.sprite(bowls[0], 48, 24, x, DIYA_Y + 8, order + 5));
      this.lit.push(this.sprite(bowls[1], 48, 24, x, DIYA_Y + 8, order + 5));
      // The flame's geometry hangs from its base so the flicker stretches it upward.
      const f = this.sprite(fire, 32, 40, x, DIYA_Y, order + 6);
      f.geometry.translate(0, -18, 0);
      this.flames.push(f);
    }
  }

  private text(str: string, x: number, y: number, style: Parameters<typeof makeText>[1]): void {
    const t = makeText(str, style);
    t.position.set(x, y, 0);
    this.scene.add(t);
    this.texts.push(t);
  }

  private sprite(map: Texture, w: number, h: number, x: number, y: number, order: number): Mesh {
    const mesh = new Mesh(new PlaneGeometry(w, h), artMaterial(map));
    mesh.position.set(x, y, 0);
    mesh.renderOrder = order;
    this.scene.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  update(f: FrameState): void {
    for (let i = 0; i < 3; i++) {
      // Lamps light from the left, one per intensity level.
      const on = i >= 3 - f.intensity;
      const flame = this.flames[i]!;
      this.lit[i]!.visible = on;
      this.unlit[i]!.visible = !on;
      flame.visible = on;
      if (!on) continue;
      flame.scale.y = f.reducedMotion ? 1 : 1 + 0.12 * Math.sin(f.now * 9 + i * 2);
      this.glow.add(flame.position.x, DIYA_Y - 16, 34, FLAME_GLOW, 0.6);
    }
  }

  dispose(): void {
    for (const t of this.texts) disposeText(t);
    for (const m of this.meshes) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as ShaderMaterial).dispose();
    }
    for (const t of this.textures) t.dispose();
  }
}
