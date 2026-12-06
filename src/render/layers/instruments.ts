import { Group, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector4, type Scene, type Texture } from "three";
import { ADDITIVE, artElement, artMaterial, loadArt, measure, numbers, rasterize, setOpacity } from "../assets";
import { expDecay, outCubic, rgb } from "../math";
import { BLOOM_LAYER, Z, type FrameState, type Palette } from "../theme";
import type { InstrumentPlacement, Template, Zone } from "../../templates/types";

/** Texture pixels per SVG unit; the drums are drawn near 0.9x, so this stays sharp when the player steps closer. */
const DENSITY = 1.5;
const BOUNCE_UNITS = 9;
/** The drum swells by this much at the moment of a full-strength strike. */
const PUNCH = 0.035;
/**
 * Person appears: instruments rise into place. The layout makes a drum hittable the moment it has an anchor,
 * so the rise is short enough (200 ms in all) that the drum is drawn where it can be hit almost at once.
 */
const RISE_UNITS = 60;
const RISE_S = 0.16;
const RISE_STAGGER_S = 0.04;
/** Strikes lit at once: one slot per instrument. */
const LIGHTS = 4;
/** A strike's light is gone after this long. */
const LIGHT_S = 0.9;
/** The soft light reaches 2.4 zone radii; the quad is fitted to that. */
const LIGHT_REACH = 2.5;

interface Drum {
  inst: InstrumentPlacement;
  /** Pinned to the layout: the head centre, scaled so one art pixel is `scale / artUnit` stage pixels. */
  anchor: Group;
  /** Bounces and swells on a strike, about the head centre. */
  reaction: Group;
  art: Mesh;
  texture: Texture;
  strikeAt: number;
  strength: number;
  /** The struck zone, or null for the whole head. */
  zone: Zone | null;
  /** Audio-clock time this drum (re)appeared, or -1 while it is gone. */
  appearedAt: number;
}

/** Which instrument and zone a note sounds on. One object, reused for every note. */
export interface Hit {
  id: string;
  zone: Zone | null;
}

/**
 * The instruments: each template instrument's SVG group as one textured quad (the visual spec's fallback
 * build, section 6), pinned to the layout so the painted head sits exactly on the hit zones. A strike bounces
 * the drum 9 units, lights the struck zone and sends three membrane ripples out from it. All the strike
 * light on stage is one draw.
 */
export class Instruments {
  private readonly drums = new Map<string, Drum>();
  private order: Drum[] = [];
  private readonly hit: Hit = { id: "", zone: null };
  private readonly light: Mesh;
  private readonly lightMaterial: ShaderMaterial;

  constructor(
    private readonly scene: Scene,
    palette: Palette,
  ) {
    this.lightMaterial = new ShaderMaterial({
      ...ADDITIVE,
      uniforms: {
        // Per slot, in stage pixels: zone centre and radii; hole radii; age in seconds and strength.
        uZone: { value: Array.from({ length: LIGHTS }, () => new Vector4(0, 0, 1, 1)) },
        uHole: { value: Array.from({ length: LIGHTS }, () => new Vector2(0, 0)) },
        uStrike: { value: Array.from({ length: LIGHTS }, () => new Vector2(10, 0)) },
        uColor: { value: rgb(palette.lightHigh) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vPos;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vPos = world.xy;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec4 uZone[${LIGHTS}];
        uniform vec2 uHole[${LIGHTS}];
        uniform vec2 uStrike[${LIGHTS}];
        uniform vec3 uColor;
        varying vec2 vPos;
        // Signed distance to an ellipse in pixels, from the gradient of its implicit form.
        float ellipse(vec2 p, vec2 r) {
          vec2 d = p / r;
          float l = length(d) + 1e-4;
          return (l - 1.0) * l / length(d / r);
        }
        void main() {
          float total = 0.0;
          for (int s = 0; s < ${LIGHTS}; s++) {
            float age = uStrike[s].x;
            float strength = uStrike[s].y;
            if (strength <= 0.0) continue;
            vec2 p = vPos - uZone[s].xy;
            vec2 radii = uZone[s].zw;
            float glow = exp(-age * 6.0);
            // Zone glow: the struck zone's own shape, peak at the strike, expDecay(6).
            float zone = 1.0 - smoothstep(-1.0, 1.0, ellipse(p, radii));
            if (uHole[s].x > 0.0) zone *= smoothstep(-1.0, 1.0, ellipse(p, uHole[s]));
            float a = 0.5 * glow * zone;
            // Membrane ripple: 3 rings 90 ms apart, each growing to about twice the zone over 700 ms.
            for (int i = 0; i < 3; i++) {
              float t = age - float(i) * 0.09;
              if (t < 0.0 || t > 0.7) continue;
              float u = t / 0.7;
              float width = 7.0 * (1.0 - u) + 1.0;
              float d = abs(ellipse(p, radii * (1.0 + t * 1.5)));
              a += 0.9 * pow(1.0 - u, 3.0) * (1.0 - smoothstep(width * 0.5 - 1.0, width * 0.5 + 1.0, d));
            }
            // The soft light the mockups use in place of bloom.
            float r = length(p / (radii * 2.4));
            a += 0.22 * glow * (r < 0.35 ? mix(1.0, 0.45, r / 0.35) : mix(0.45, 0.0, clamp((r - 0.35) / 0.65, 0.0, 1.0)));
            total += a * strength;
          }
          gl_FragColor = vec4(uColor, total);
        }`,
    });
    this.light = new Mesh(new PlaneGeometry(1, 1), this.lightMaterial);
    this.light.renderOrder = Z.effects;
    this.light.layers.enable(BLOOM_LAYER);
    this.light.frustumCulled = false;
    this.light.visible = false;
    scene.add(this.light);
  }

  async setTemplate(t: Template): Promise<void> {
    this.clear();
    const results = await Promise.allSettled(t.instruments.map((inst, i) => this.build(inst, i)));
    const built = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const failed = results.find((r) => r.status === "rejected");
    if (failed) {
      // Free the drums that did load before passing the failure on.
      for (const d of built) this.free(d);
      throw failed.reason;
    }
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
    artMesh.renderOrder = Z.instruments + index;
    reaction.add(artMesh);
    return { inst, anchor, reaction, art: artMesh, texture, strikeAt: -10, strength: 0, zone: null, appearedAt: -1 };
  }

  /**
   * The instrument a note sounds on: its own id, or else the drum of that voice that carries the stroke.
   * Returns one shared object, valid until the next call; null when no instrument on stage matches.
   */
  resolve(instrument: string, stroke: string, zoneId?: string): Hit | null {
    const hit = this.hit;
    const own = this.drums.get(instrument);
    if (own) {
      hit.id = instrument;
      hit.zone = findZone(own.inst.zones, zoneId, stroke);
      return hit;
    }
    let fallback: Drum | undefined;
    for (const d of this.order) {
      if (d.inst.voice !== instrument) continue;
      const zone = findZone(d.inst.zones, undefined, stroke);
      if (zone) {
        hit.id = d.inst.id;
        hit.zone = zone;
        return hit;
      }
      fallback = d;
    }
    if (!fallback) return null;
    hit.id = fallback.inst.id;
    hit.zone = null;
    return hit;
  }

  /** Bounces the drum and lights `zone` (or the whole head when the stroke has no zone of its own). */
  strike(id: string, zone: Zone | null, strength: number, now: number): void {
    const d = this.drums.get(id);
    if (!d) return;
    d.strikeAt = now;
    d.strength = strength;
    d.zone = zone ?? d.inst.zones[0] ?? null;
  }

  update(f: FrameState): void {
    const u = this.lightMaterial.uniforms;
    const zones = u.uZone!.value as Vector4[];
    const holes = u.uHole!.value as Vector2[];
    const strikes = u.uStrike!.value as Vector2[];
    for (let s = 0; s < LIGHTS; s++) strikes[s]!.set(10, 0);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;

    for (let i = 0; i < this.order.length; i++) {
      const d = this.order[i]!;
      const place = f.layout[d.inst.id];
      if (!place || place.alpha <= 0 || place.scale <= 0) {
        d.anchor.visible = false;
        d.appearedAt = -1;
        continue;
      }
      if (d.appearedAt < 0) d.appearedAt = f.now + i * RISE_STAGGER_S;
      const risen = f.reducedMotion ? 1 : outCubic((f.now - d.appearedAt) / RISE_S);
      const k = place.scale / d.inst.artUnit;
      const rise = RISE_UNITS * (1 - risen);
      d.anchor.visible = true;
      d.anchor.position.set(place.center.x, place.center.y + rise, 0);
      d.anchor.scale.set(k, k, 1);
      setOpacity(d.art.material as ShaderMaterial, place.alpha * risen);

      const age = f.now - d.strikeAt;
      const hit = age < 0.35 ? expDecay(9, age) * d.strength : 0;
      const bounce = BOUNCE_UNITS * hit;
      d.reaction.position.y = bounce / k;
      const punch = 1 + PUNCH * hit;
      d.reaction.scale.set(punch, punch, 1);

      const shape = d.zone?.shape;
      if (!shape || age < 0 || age >= LIGHT_S) continue;
      const s = i % LIGHTS;
      const cx = place.center.x + shape.cx * place.scale;
      const cy = place.center.y + rise + bounce + shape.cy * place.scale;
      const rx = shape.rx * place.scale;
      const ry = shape.ry * place.scale;
      zones[s]!.set(cx, cy, rx, ry);
      holes[s]!.set((shape.hole?.rx ?? 0) * place.scale, (shape.hole?.ry ?? 0) * place.scale);
      strikes[s]!.set(age, d.strength * place.alpha);
      x0 = Math.min(x0, cx - rx * LIGHT_REACH);
      x1 = Math.max(x1, cx + rx * LIGHT_REACH);
      y0 = Math.min(y0, cy - ry * LIGHT_REACH);
      y1 = Math.max(y1, cy + ry * LIGHT_REACH);
    }

    // The light quad is fitted to the strikes it carries, so it never becomes a full-stage layer.
    this.light.visible = x1 > x0;
    if (this.light.visible) {
      this.light.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0);
      this.light.scale.set(x1 - x0, y1 - y0, 1);
    }
  }

  /** The current swell of an instrument's reaction group; 1 at rest. */
  reactionScale(id: string): number {
    return this.drums.get(id)?.reaction.scale.x ?? 1;
  }

  private clear(): void {
    for (const d of this.drums.values()) this.free(d);
    this.drums.clear();
    this.order = [];
  }

  private free(d: Drum): void {
    d.anchor.removeFromParent();
    d.art.geometry.dispose();
    (d.art.material as ShaderMaterial).dispose();
    d.texture.dispose();
  }

  dispose(): void {
    this.clear();
    this.light.removeFromParent();
    this.light.geometry.dispose();
    this.lightMaterial.dispose();
  }
}

/** The zone with this id, else the first that carries the stroke. A plain loop: this runs on every note. */
function findZone(zones: Zone[], zoneId: string | undefined, stroke: string): Zone | null {
  let byStroke: Zone | null = null;
  for (const z of zones) {
    if (zoneId !== undefined && z.id === zoneId) return z;
    if (!byStroke && z.stroke === stroke) byStroke = z;
  }
  return byStroke;
}
