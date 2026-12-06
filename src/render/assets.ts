import {
  CanvasTexture,
  AdditiveBlending,
  CustomBlending,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoColorSpace,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  type BufferGeometry,
  type Texture,
} from "three";

/**
 * Stage art: the SVGs under public/stage-art, drawn by the browser's own SVG renderer into textures, once, at
 * load. The art leans on gradients, patterns, <use> and CSS classes, none of which three's SVGLoader keeps, so
 * the browser rasterizes it and the scene draws textured quads (visual spec, section 2: "rasterized once to
 * textures").
 */
export interface SvgArt {
  doc: XMLDocument;
  /** The serialized <defs> and <style> of the file, which every extracted group still needs. */
  defs: string;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const cache = new Map<string, Promise<SvgArt>>();

export const assetUrl = (path: string): string => `${import.meta.env.BASE_URL}${path}`;

/** Loads `public/stage-art/<name>.svg`. Each file is fetched and parsed once. */
export function loadArt(name: string): Promise<SvgArt> {
  let art = cache.get(name);
  if (!art) {
    art = (async () => {
      const res = await fetch(assetUrl(`stage-art/${name}.svg`));
      if (!res.ok) throw new Error(`Stage art ${name}.svg failed to load (${res.status})`);
      const doc = new DOMParser().parseFromString(await res.text(), "image/svg+xml");
      const ser = new XMLSerializer();
      const defs = [...doc.querySelectorAll("defs, svg > style")].map((el) => ser.serializeToString(el)).join("");
      return { doc, defs };
    })();
    cache.set(name, art);
  }
  return art;
}

export function artElement(art: SvgArt, selector: string): Element {
  const el = art.doc.querySelector(selector);
  if (!el) throw new Error(`Stage art has no element ${selector}`);
  return el;
}

/** The transforms of the element's ancestors, outermost first, as nested <g> openers. */
function ancestorTransforms(el: Element): string[] {
  const out: string[] = [];
  for (let n = el.parentElement; n; n = n.parentElement) {
    const t = n.getAttribute("transform");
    if (t) out.unshift(t);
  }
  return out;
}

export interface RasterOptions {
  /** Elements to draw, in document order. */
  select: string[];
  /** Descendants matching this selector are left out. */
  strip?: string;
  /** The region to capture in SVG user units. With `local` it is in the first element's own coordinates. */
  box: Box;
  /** Texture pixels per SVG user unit. */
  density: number;
  /** Drop the element's own transform and its ancestors', so the art is captured in its local coordinates. */
  local?: boolean;
  /** Edits the detached copy before it is drawn, e.g. to recolour a state. */
  mutate?: (copy: Element) => void;
  /** Build mipmaps; for art that is drawn smaller than it was captured. */
  mipmaps?: boolean;
}

function markup(art: SvgArt, o: RasterOptions): string {
  const ser = new XMLSerializer();
  let body = "";
  for (const selector of o.select) {
    const el = artElement(art, selector);
    const copy = el.cloneNode(true) as Element;
    if (o.strip) copy.querySelectorAll(o.strip).forEach((n) => n.remove());
    if (o.local) copy.removeAttribute("transform");
    o.mutate?.(copy);
    const wraps = o.local ? [] : ancestorTransforms(el);
    body += wraps.map((t) => `<g transform="${t}">`).join("") + ser.serializeToString(copy) + "</g>".repeat(wraps.length);
  }
  const { x, y, w, h } = o.box;
  const pw = Math.ceil(w * o.density);
  const ph = Math.ceil(h * o.density);
  return `<svg xmlns="${SVG_NS}" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${x} ${y} ${w} ${h}" width="${pw}" height="${ph}">${art.defs}${body}</svg>`;
}

/** Draws part of an SVG into a texture. Image row 0 is the top of the box (flipY off, for the y-down stage). */
export async function rasterize(art: SvgArt, o: RasterOptions): Promise<Texture> {
  const url = URL.createObjectURL(new Blob([markup(art, o)], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(o.box.w * o.density);
    canvas.height = Math.ceil(o.box.h * o.density);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvasTexture(canvas, o.mipmaps ?? false);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * A texture from a canvas with the stage's conventions: unflipped, display-space colour, premultiplied alpha
 * (so soft edges filter without dark fringes). Draw it with `artMaterial`.
 */
export function canvasTexture(canvas: HTMLCanvasElement, mipmaps = false): Texture {
  const tex = new CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = NoColorSpace;
  tex.premultiplyAlpha = true;
  tex.generateMipmaps = mipmaps;
  tex.minFilter = mipmaps ? LinearMipmapLinearFilter : LinearFilter;
  tex.magFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The element's bounding box in its own coordinates, padded for strokes. Measured by attaching a copy to the
 * page for a moment, since a detached SVG has no geometry.
 */
export function measure(art: SvgArt, selector: string, pad: number): Box {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("style", "position:absolute;left:-9999px;top:0;width:10px;height:10px;visibility:hidden");
  const copy = document.importNode(artElement(art, selector), true) as SVGGraphicsElement;
  copy.removeAttribute("transform");
  svg.append(copy);
  document.body.append(svg);
  const b = copy.getBBox();
  svg.remove();
  return { x: b.x - pad, y: b.y - pad, w: b.width + pad * 2, h: b.height + pad * 2 };
}

/** "x y" pairs and "translate(x y)" style attributes. */
export function numbers(s: string | null): number[] {
  return (s?.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
}

/**
 * Material state every stage object shares. The stage is flat and ordered by renderOrder, so depth is off;
 * its y axis points down, which mirrors triangle winding, so both faces are drawn.
 */
export const FLAT = { transparent: true, depthTest: false, depthWrite: false, side: DoubleSide } as const;

/** Light that adds to what is behind it. Outputs straight colour and alpha. */
export const ADDITIVE = { ...FLAT, blending: AdditiveBlending } as const;

/** Blend state for anything that outputs premultiplied colour. */
export const PREMULTIPLIED = {
  ...FLAT,
  blending: CustomBlending,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
  blendSrcAlpha: OneFactor,
  blendDstAlpha: OneMinusSrcAlphaFactor,
} as const;

/** Draws a `canvasTexture` on a plane, with an opacity. */
export function artMaterial(map: Texture): ShaderMaterial {
  return new ShaderMaterial({
    ...PREMULTIPLIED,
    uniforms: { uMap: { value: map }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        gl_FragColor = texture2D(uMap, vUv) * uOpacity;
      }`,
  });
}

export const setOpacity = (m: ShaderMaterial, opacity: number): void => {
  m.uniforms.uOpacity!.value = opacity;
};

/**
 * A black copy of a textured shape that exists only in the bloom pass (pass BLOOM_LAYER as `layer`), so light
 * behind an opaque thing, such as lotuses behind a drum, does not bloom through it. Invisible in the picture
 * itself.
 */
export function occluder(geometry: BufferGeometry, alphaMap: Texture, layer: number, renderOrder: number): Mesh {
  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      ...PREMULTIPLIED,
      uniforms: { uMap: { value: alphaMap }, uOpacity: { value: 1 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          gl_FragColor = vec4(0.0, 0.0, 0.0, texture2D(uMap, vUv).a * uOpacity);
        }`,
    }),
  );
  mesh.layers.set(layer);
  mesh.renderOrder = renderOrder;
  return mesh;
}
