/** troika-three-text ships typings its package.json does not point at; this is the part the stage uses. */
declare module "troika-three-text" {
  import type { Mesh } from "three";

  export class Text extends Mesh {}

  export function preloadFont(options: { font: string; characters: string; sdfGlyphSize?: number }, done: () => void): void;
}
