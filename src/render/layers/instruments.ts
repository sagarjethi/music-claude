import { Group, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector4, type Scene, type Texture } from "three";
import { ADDITIVE, artElement, artMaterial, loadArt, measure, numbers, occluder, rasterize, setOpacity } from "../assets";
import { expDecay, outCubic, rgb } from "../math";
import { BLOOM_LAYER, Z, type FrameState, type Palette } from "../theme";
import type { InstrumentPlacement, Template, Zone } from "../../templates/types";

/** Texture pixels per SVG unit; the drums are drawn near 0.9x, so this stays sharp when the player steps closer. */
const DENSITY = 1.5;
/** The strike light reaches this many head widths from the head centre. */
const FX_REACH = 1.35;
const BOUNCE_UNITS = 9;
/** The drum swells by this much at the moment of a full-strength strike. */
const PUNCH = 0.035;
const RISE_UNITS = 60;
const RISE_S = 0.6;
const RISE_STAGGER_S = 0.12;

interface Drum {
  inst: InstrumentPlacement;
  /** Pinned to the layout: the head centre, scaled so one art pixel is `scale / artUnit` stage pixels. */
  anchor: Group;
  /** Bounces and swells on a strike, about the head centre. */
  reaction: Group;
  art: Mesh;
  /** Keeps light behind the drum from blooming through it. */
  shade: Mesh;
  fx: Mesh;
  texture: Texture;
  strikeAt: number;
  strength: number;
  /** Audio-clock time this drum (re)appeared, or -1 while it is gone. */
  appearedAt: number;
}

/**
 * The instruments: each template instrument's SVG group as one textured quad (the visual spec's fallback
 * build, section 6), pinned to the layout so the painted head sits exactly on the hit zones. A strike bounces
 * the drum 9 units, lights the struck zone and sends three membrane ripples out from it.
 */
export class Instruments {
  private readonly drums = new Map<string, Drum>();
  private order: Drum[] = [];

  constructor(
    private readonly scene: Scene,
    private readonly palette: Palette,
  ) {}

  async setTemplate(t: Template): Promise<void> {
    this.clear();
    const built = await Promise.all(t.instruments.map((inst, i) => this.build(inst, i)));
    for (const d of built) {
      this.drums.set(d.inst.id, d);
      this.scene.add(d.anchor);
    }
    this.order = built;
  }

  private async build(inst: InstrumentPlacement, index: number): Promise<Drum> {
    const [file, id] = inst.art.split("#");
    if (!file || !id) throw new Error(`Instrument art "${inst.art}" must be "<file>#<group id>"`);
    const art = await loadArt(file);
    const selector = `#${id}`;
    const origin = numbers(artElement(art, selector).getAttribute("data-origin"));
    const ox = origin[0] ?? 0;
    const oy = origin[1] ?? 0;
    const box = measure(art, selector, 14);
    const texture = await rasterize(art, { select: [selector], box, density: DENSITY, local: true, mipmaps: true });

    const anchor = new Group();
    const reaction = new Group();
    anchor.add(reaction);
    anchor.visible = false;

    const artMesh = new Mesh(new PlaneGeometry(box.w, box.h), artMaterial(texture));
    artMesh.position.set(box.x + box.w / 2 - ox, box.y + box.h / 2 - oy, 0);
    artMesh.renderOrder = Z.instruments + index * 2;
    const shade = occluder(artMesh.geometry, texture, BLOOM_LAYER, artMesh.renderOrder);
    shade.position.copy(artMesh.position);

    const reach = inst.artUnit * FX_REACH;
    const fx = new Mesh(
      new PlaneGeometry(reach * 2, reach * 2),
      new ShaderMaterial({
        ...ADDITIVE,
        uniforms: {
          uZone: { value: new Vector4(0, 0, 1, 1) },
          uHole: { value: new Vector2(0, 0) },
          uAge: { value: 10 },
          uStrength: { value: 0 },
          uColor: { value: rgb(this.palette.lightHigh) },
        },
        vertexShader: /* glsl */ `
          varying vec2 vPos;
          void main() {
            vPos = position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec4 uZone;
          uniform vec2 uHole;
          uniform float uAge;
          uniform float uStrength;
          uniform vec3 uColor;
          varying vec2 vPos;
          // Signed distance to an ellipse in pixels, from the gradient of its implicit form.
          float ellipse(vec2 p, vec2 r) {
            vec2 d = p / r;
            float l = length(d) + 1e-4;
            return (l - 1.0) * l / length(d / r);
          }
          void main() {
            vec2 p = vPos - uZone.xy;
            float glow = exp(-uAge * 6.0);
            // Zone glow: the struck zone's own shape, peak at the strike, expDecay(6).
            float zone = 1.0 - smoothstep(-1.0, 1.0, ellipse(p, uZone.zw));
            if (uHole.x > 0.0) zone *= smoothstep(-1.0, 1.0, ellipse(p, uHole));
            float a = 0.5 * glow * zone;
            // Membrane ripple: 3 rings 90 ms apart, each growing to about twice the zone over 700 ms.
            for (int i = 0; i < 3; i++) {
              float t = uAge - float(i) * 0.09;
              if (t < 0.0 || t > 0.7) continue;
              float u = t / 0.7;
              float fade = pow(1.0 - u, 3.0);
              float width = 7.0 * (1.0 - u) + 1.0;
              float d = abs(ellipse(p, uZone.zw * (1.0 + t * 1.5)));
              a += 0.9 * fade * (1.0 - smoothstep(width * 0.5 - 1.0, width * 0.5 + 1.0, d));
            }
            // The soft light the mockups use in place of bloom.
            float r = length(p / (uZone.zw * 2.4));
            a += 0.22 * glow * (r < 0.35 ? mix(1.0, 0.45, r / 0.35) : mix(0.45, 0.0, clamp((r - 0.35) / 0.65, 0.0, 1.0)));
            gl_FragColor = vec4(uColor, a * uStrength);
          }`,
      }),
    );
    fx.renderOrder = Z.effects + index;
    fx.layers.enable(BLOOM_LAYER);
    fx.visible = false;
    reaction.add(artMesh, shade, fx);
    return { inst, anchor, reaction, art: artMesh, shade, fx, texture, strikeAt: -10, strength: 0, appearedAt: -1 };
  }

  /** The instrument a note sounds on: its own id, or else the drum of that voice that carries the stroke. */
  resolve(instrument: string, stroke: string, zoneId?: string): { id: string; zone: Zone | undefined } | null {
    const own = this.drums.get(instrument);
    if (own) {
      const zone = own.inst.zones.find((z) => z.id === zoneId) ?? own.inst.zones.find((z) => z.stroke === stroke);
      return { id: instrument, zone };
    }
    let fallback: Drum | undefined;
    for (const d of this.order) {
      if (d.inst.voice !== instrument) continue;
      const zone = d.inst.zones.find((z) => z.stroke === stroke);
      if (zone) return { id: d.inst.id, zone };
      fallback = d;
    }
    return fallback ? { id: fallback.inst.id, zone: undefined } : null;
  }

  /** Bounces the drum and lights `zone` (or the whole head when the stroke has no zone of its own). */
  strike(id: string, zone: Zone | undefined, strength: number, now: number): void {
    const d = this.drums.get(id);
    if (!d) return;
    d.strikeAt = now;
    d.strength = strength;
    const shape = zone?.shape ?? d.inst.zones[0]?.shape;
    if (!shape) return;
    const u = (d.fx.material as ShaderMaterial).uniforms;
    const k = d.inst.artUnit;
    (u.uZone!.value as Vector4).set(shape.cx * k, shape.cy * k, shape.rx * k, shape.ry * k);
    (u.uHole!.value as Vector2).set((shape.hole?.rx ?? 0) * k, (shape.hole?.ry ?? 0) * k);
  }

  update(f: FrameState): void {
    for (let i = 0; i < this.order.length; i++) {
      const d = this.order[i]!;
      const place = f.layout[d.inst.id];
      if (!place || place.alpha <= 0 || place.scale <= 0) {
        d.anchor.visible = false;
        d.appearedAt = -1;
        continue;
      }
      // Person appears: instruments rise 60 units into place over 600 ms, staggered by 120 ms.
      if (d.appearedAt < 0) d.appearedAt = f.now + i * RISE_STAGGER_S;
      const risen = f.reducedMotion ? 1 : outCubic((f.now - d.appearedAt) / RISE_S);
      const k = place.scale / d.inst.artUnit;
      d.anchor.visible = true;
      d.anchor.position.set(place.center.x, place.center.y + RISE_UNITS * (1 - risen), 0);
      d.anchor.scale.set(k, k, 1);
      setOpacity(d.art.material as ShaderMaterial, place.alpha * risen);
      setOpacity(d.shade.material as ShaderMaterial, place.alpha * risen);

      const age = f.now - d.strikeAt;
      const hit = expDecay(9, age) * d.strength;
      d.reaction.position.y = age < 0.35 ? (BOUNCE_UNITS * hit) / k : 0;
      const punch = age < 0.35 ? 1 + PUNCH * hit : 1;
      d.reaction.scale.set(punch, punch, 1);
      const lit = age >= 0 && age < 0.9;
      d.fx.visible = lit;
      if (lit) {
        const u = (d.fx.material as ShaderMaterial).uniforms;
        u.uAge!.value = age;
        u.uStrength!.value = d.strength * place.alpha;
      }
    }
  }

  /** The current swell of an instrument's reaction group; 1 at rest. */
  reactionScale(id: string): number {
    return this.drums.get(id)?.reaction.scale.x ?? 1;
  }

  private clear(): void {
    for (const d of this.drums.values()) {
      d.anchor.removeFromParent();
      d.art.geometry.dispose();
      (d.art.material as ShaderMaterial).dispose();
      (d.shade.material as ShaderMaterial).dispose();
      d.fx.geometry.dispose();
      (d.fx.material as ShaderMaterial).dispose();
      d.texture.dispose();
    }
    this.drums.clear();
    this.order = [];
  }

  dispose(): void {
    this.clear();
  }
}
