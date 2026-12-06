import {
  CanvasTexture,
  LinearFilter,
  Mesh,
  NoColorSpace,
  PlaneGeometry,
  ShaderMaterial,
  Vector4,
  VideoTexture,
  type Scene,
  type Texture,
} from "three";
import { PREMULTIPLIED, canvasTexture, type Box } from "../assets";
import { outCubic, rgb } from "../math";
import { Z, type FrameState, type Palette } from "../theme";

/**
 * The player, v1: window mode from the visual spec (section 2, "Fallback"). The mirrored camera is shown
 * un-segmented inside a cusped arch cut into the backdrop, graded toward the template, with the template's
 * outline bands drawn around the arch instead of around the body. The segmentation cut-out replaces this in a
 * later task; everything else on the stage is unchanged by the swap.
 */

/** The arch in stage pixels: wide enough for both drums' hands, clear of the right rail (x 930). */
const ARCH = { left: 164, right: 916, bottom: 1596, spring: 880, apex: 520, foils: 9 };
const PAD = 40;
const BOX: Box = {
  x: ARCH.left - PAD,
  y: ARCH.apex - PAD - 30,
  w: ARCH.right - ARCH.left + PAD * 2,
  h: ARCH.bottom - ARCH.apex + PAD * 2 + 30,
};

/** Traces the cusped arch: straight jambs, then foils scalloped along a pointed arch. */
function archPath(g: CanvasRenderingContext2D): void {
  const cx = (ARCH.left + ARCH.right) / 2;
  const half = (ARCH.right - ARCH.left) / 2;
  const rise = ARCH.spring - ARCH.apex;
  const at = (u: number): [number, number] => {
    const a = Math.PI * u;
    // A pointed arch: a half ellipse sharpened toward the crown.
    return [cx - half * Math.cos(a), ARCH.spring - rise * Math.pow(Math.sin(a), 0.82)];
  };
  g.beginPath();
  g.moveTo(ARCH.left, ARCH.bottom);
  g.lineTo(ARCH.left, ARCH.spring);
  for (let i = 0; i < ARCH.foils; i++) {
    const [ax, ay] = at(i / ARCH.foils);
    const [bx, by] = at((i + 1) / ARCH.foils);
    const dx = bx - ax;
    const dy = by - ay;
    // Each foil bulges outward from its chord; the cusps between foils point into the opening.
    const bulge = 0.42;
    g.quadraticCurveTo((ax + bx) / 2 + dy * bulge, (ay + by) / 2 - dx * bulge, bx, by);
  }
  g.lineTo(ARCH.right, ARCH.bottom);
  g.closePath();
}

const css = (hex: number, alpha = 1): string => {
  const [r, g, b] = rgb(hex);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${alpha})`;
};

function archCanvas(draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = BOX.w;
  canvas.height = BOX.h;
  const g = canvas.getContext("2d")!;
  g.translate(-BOX.x, -BOX.y);
  g.lineJoin = "round";
  draw(g);
  return canvas;
}

export class VideoWindow {
  private readonly window: Mesh;
  private readonly material: ShaderMaterial;
  private readonly textures: Texture[] = [];
  private source: HTMLVideoElement | HTMLCanvasElement | null = null;
  private feed: Texture | null = null;
  /** Audio-clock time the first camera frame was shown; the window fades up from it. */
  private shownAt = -1;

  constructor(scene: Scene, palette: Palette) {
    const mask = canvasTexture(
      archCanvas((g) => {
        archPath(g);
        g.fillStyle = "#fff";
        g.fill();
      }),
    );
    // The Pichwai outline: solid gold lines banded with ink, plus a soft inner shade so the room recedes.
    const frame = canvasTexture(
      archCanvas((g) => {
        g.save();
        archPath(g);
        g.clip();
        g.shadowColor = css(palette.ink, 0.9);
        g.shadowBlur = 46;
        g.lineWidth = 30;
        g.strokeStyle = css(palette.ink, 0.85);
        archPath(g);
        g.stroke();
        g.restore();
        const bands: Array<[number, string]> = [
          [34, css(palette.light, 0.22)],
          [24, css(palette.light)],
          [17, css(palette.ink)],
          [11, css(palette.lightHigh)],
          [5, css(palette.ink)],
        ];
        for (const [width, style] of bands) {
          archPath(g);
          g.lineWidth = width;
          g.strokeStyle = style;
          g.stroke();
        }
      }),
    );
    this.textures.push(mask, frame);

    // The picture and its frame are one draw: the frame is composited over the graded camera in the shader.
    this.material = new ShaderMaterial({
      ...PREMULTIPLIED,
      uniforms: {
        uVideo: { value: null },
        uMask: { value: mask },
        uFrame: { value: frame },
        uCover: { value: new Vector4(0, 0, 1, 1) },
        uInk: { value: rgb(palette.ink) },
        uTint: { value: rgb(palette.light) },
        uAlpha: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec2 vPos;
        void main() {
          vUv = uv;
          vec4 world = modelMatrix * vec4(position, 1.0);
          vPos = world.xy;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uVideo;
        uniform sampler2D uMask;
        uniform sampler2D uFrame;
        uniform vec4 uCover;
        uniform vec3 uInk;
        uniform vec3 uTint;
        uniform float uAlpha;
        varying vec2 vUv;
        varying vec2 vPos;
        void main() {
          // Cover-fit and mirrored: the stage view's own mapping, so the picture sits under the tracked points.
          vec2 uv = vec2(1.0 - (vPos.x - uCover.x) / uCover.z, (vPos.y - uCover.y) / uCover.w);
          vec3 c = texture2D(uVideo, uv).rgb;
          // Grade toward the template: lift shadows to the ink colour, then a 15 percent warm tint.
          vec3 lift = uInk * 0.6;
          c = lift + c * (1.0 - lift);
          c *= mix(vec3(1.0), uTint * 1.25, 0.15);
          float inside = texture2D(uMask, vUv).a;
          vec4 frame = texture2D(uFrame, vUv);
          gl_FragColor = (vec4(c * inside, inside) * (1.0 - frame.a) + frame) * uAlpha;
        }`,
    });
    this.window = new Mesh(new PlaneGeometry(BOX.w, BOX.h), this.material);
    this.window.position.set(BOX.x + BOX.w / 2, BOX.y + BOX.h / 2, 0);
    this.window.renderOrder = Z.player;
    this.window.visible = false;
    scene.add(this.window);
  }

  /** The camera, or any canvas standing in for it (the dev page draws one). Passing a new source replaces the old. */
  setSource(source: HTMLVideoElement | HTMLCanvasElement): void {
    this.feed?.dispose();
    this.source = source;
    const feed = source instanceof HTMLVideoElement ? new VideoTexture(source) : new CanvasTexture(source);
    feed.flipY = false;
    feed.colorSpace = NoColorSpace;
    feed.generateMipmaps = false;
    feed.minFilter = LinearFilter;
    feed.magFilter = LinearFilter;
    this.feed = feed;
    this.material.uniforms.uVideo!.value = feed;
    this.shownAt = -1;
  }

  update(f: FrameState): void {
    const src = this.source;
    const live = src instanceof HTMLVideoElement ? src.videoWidth > 0 && src.videoHeight > 0 : !!src && src.width > 0 && src.height > 0;
    this.window.visible = live;
    if (!live) return;
    if (this.feed instanceof CanvasTexture) this.feed.needsUpdate = true;
    if (this.shownAt < 0) this.shownAt = f.now;
    // Cover-fit by the stage view, exactly as toStage places tracked points.
    const { width, height, videoAspect } = f.view;
    const k = Math.max(width / videoAspect, height);
    const w = videoAspect * k;
    (this.material.uniforms.uCover!.value as Vector4).set((width - w) / 2, (height - k) / 2, w, k);
    this.material.uniforms.uAlpha!.value = outCubic((f.now - this.shownAt) / 0.6);
  }

  dispose(): void {
    this.window.removeFromParent();
    this.window.geometry.dispose();
    this.material.dispose();
    this.feed?.dispose();
    for (const t of this.textures) t.dispose();
  }
}
