/** The Devanagari the stage shows: bol and tala names, and the shaping fix they need. No rendering here. */

/** Devanagari for each bol and stroke the stage can be asked to show, with its Latin transliteration. */
const BOLS: Record<string, readonly [devanagari: string, latin: string]> = {
  dha: ["धा", "Dha"],
  dhin: ["धिं", "Dhin"],
  na: ["ना", "Na"],
  tin: ["तिं", "Tin"],
  ta: ["ता", "Ta"],
  tun: ["तूं", "Tun"],
  te: ["ते", "Te"],
  ti: ["ती", "Ti"],
  ge: ["गे", "Ge"],
  ke: ["के", "Ke"],
  ka: ["क", "Ka"],
  tirakita: ["तिरकिट", "Tirakita"],
};

/** The Devanagari and Latin label for a bol name or stroke id ("Dha", "na"), or null for a rest or unknown. */
export function bolLabel(name: string | undefined): readonly [devanagari: string, latin: string] | null {
  return (name && BOLS[name.toLowerCase()]) || null;
}

export const TALA_NAMES: Record<string, readonly [devanagari: string, latin: string]> = {
  teentaal: ["तीनताल", "Teentaal"],
  keherwa: ["कहरवा", "Keherwa"],
  dadra: ["दादरा", "Dadra"],
};

const ANUSVARA = "\u0902";
/** A consonant cluster carrying a pre-base i-matra (U+093F), in typed order. */
const I_MATRA_SYLLABLE = /((?:[\u0915-\u0939]\u094D)*[\u0915-\u0939]\u093C?)\u093F/g;

/**
 * Prepares a Devanagari string for troika, which applies the font's ligatures and mark anchors but does not
 * run an Indic shaper. Two things are done by hand, each checked glyph by glyph against the browser's own
 * shaping for every bol and tala name the stage shows:
 *
 * - The pre-base i-matra is moved in front of the consonant cluster it belongs to, where it is drawn.
 * - An anusvara closing such a syllable (as in Dhin and Tin) is split off. Its anchor on the consonant lies
 *   under the matra's hook, so the renderer places the dot itself, just past the end of the hook.
 *
 * Conjuncts that need half forms or a reph are not handled, and must not be added here. Words that have them
 * (the Play-along judgement and grade words such as अच्छा, उस्ताद, शागिर्द) are to be drawn by the browser's own
 * shaper: canvas text into a texture, not SDF text.
 */
export function shape(text: string): { run: string; anusvara: boolean } {
  const run = text.replace(I_MATRA_SYLLABLE, "\u093F$1");
  const anusvara = run !== text && text.endsWith(`\u093F${ANUSVARA}`);
  return { run: anusvara ? run.slice(0, -1) : run, anusvara };
}

/** Every bol label the stage can pop, as [Devanagari, Latin]. */
export const BOL_LABELS: ReadonlyArray<readonly [devanagari: string, latin: string]> = Object.values(BOLS);

/** Every character of the bol and tala labels, for building glyph atlases up front. */
export const BOL_CHARS = Object.values(BOLS).flat().join("");
export const TALA_CHARS = Object.values(TALA_NAMES).flat().join("");
