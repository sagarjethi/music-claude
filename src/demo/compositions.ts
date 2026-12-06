/**
 * A library of traditional tabla compositions in teentaal (tintal, 16 matras = 4 x 4).
 *
 * Every composition is written as bol strings and expanded into timed stroke
 * events by `bols()`, so the data reads the way a tabla player writes it down.
 *
 * Time: `at` is in sixteenth notes from the composition start. One matra (beat)
 * is 4 sixteenths, one teentaal cycle (avartan) is 64 sixteenths.
 *
 * Sources (traditional bols are public domain; these are the references used):
 * - "Tintal", Wikipedia: theka Dha Dhin Dhin Dha | Dha Dhin Dhin Dha | Dha Tin Tin Ta | Ta Dhin Dhin Dha,
 *   vibhags 4+4+4+4, tali on 1, 5, 13 and khali on 9. https://en.wikipedia.org/wiki/Tintal
 * - "Tihai", Wikipedia: a phrase played three times, usually ending on sam with Dha.
 *   https://en.wikipedia.org/wiki/Tihai
 * - "Tabla", Wikipedia: bols, bhari (open bass) vs khali (closed bass) strokes.
 *   https://en.wikipedia.org/wiki/Tabla
 * - DigiTabla, "Tihai": bedam (no pause) vs damdar (with pause) tihais.
 *   https://digitabla.com/reference/compositional-forms/tihai/
 * - DigiTabla, "Common Tihai Forms in Tintal": sam-to-sam damdar tihai
 *   "tete kata gadi gana dha" (5 matras x 3 + 2 matras of pause = 17) and bedam tihai
 *   "dhage tete kata gadi gana dha" (5.5 matras x 3). https://digitabla.com/common-tihai-forms/tintal/
 * - DigiTabla, "Chakradar": a tukra or tihai played three times so that the last Dha falls on sam.
 *   https://digitabla.com/reference/compositional-forms/chakradar/
 * - Sangtar, "Kaida Teen Taal": Delhi kaida "Dha Dha Ti Te Dha Dha Tu Na", paltas rearrange the
 *   kaida's own bols while the theme stays recognisable. https://sangtar.com/tag/rhythm-practice
 * - Kippen, "Hindustani Tala Garland" (UC Irvine course reading): theka, bhari/khali and tala structure.
 *   https://music.arts.uci.edu/abauer/148_2018/readings/Kippen_Hindustani_Tala_Garland.pdf
 *
 * Kaida construction used here (the standard rule): a kaida variation is a bhari
 * (open) half followed by its khali (closed) mirror. In the khali half the open
 * bass is removed (Dha -> Ta, Dhin -> Tin, Ge -> Ke) until the closing phrase,
 * which returns to bhari and turns the bhari's "Tin Na" into "Dhin Na" to lead
 * back to sam. Paltas only rearrange the theme's own bols. A kaida closes with a
 * tihai whose last Dha lands on sam.
 */

export type Stroke = "na" | "tin" | "tun" | "te" | "ge" | "ke";
export type Form = "theka" | "kaida" | "rela" | "tihai" | "chakradar";

/** One stroke event. `at` is in sixteenth notes from the composition start (teentaal cycle = 64 sixteenths; fractional values allowed for 1/32 or triplet subdivisions). */
export interface Hit {
  at: number;
  strokes: Stroke[];
  bol: string;
  accent?: boolean;
}

export interface Composition {
  id: string;
  name: string;
  nameDeva: string;
  form: Form;
  /** Length in teentaal cycles; hits must satisfy 0 <= at < cycles * 64 unless landsOnSam. */
  cycles: number;
  /** True when the final hit lands on Sam of the following cycle (at === cycles * 64). */
  landsOnSam: boolean;
  difficulty: 1 | 2 | 3;
  hits: Hit[];
  source: string;
}

export const CYCLE = 64;
const BEAT = 4;

/**
 * Bol syllable -> strokes sounded together. Keys are case sensitive.
 *
 * Dayan (right drum): na = rim, tin = open ring between syahi and maidan,
 * tun = open syahi (centre), te = dry closed syahi. Baya (left drum): ge = open
 * resonant bass, ke = closed bass slap.
 *
 * Decisions that matter:
 * - Ta and Na are the same stroke (rim, na), as in the theka "Tin Tin Ta".
 * - Lowercase "ta" is the damped Ta inside fast phrases (kita, taka, kata): te.
 * - Ti, Te, Ra, Re, Di (the finger strokes of tete, tirakita, gadigana) are all te.
 * - Tirakita is a phrase in time, written "Ti Ra Ki ta" = te, te, ke, te.
 * - Ki, Ka, Ke, Kat are the closed baya slap, ke. Ge, Ga, Ghe, Gi are the open bass, ge.
 * - Dha = na + ge, Dhin = tin + ge, Dhi = tun + ge, Dhe (rela "Dhere") = te + ge.
 * - Tu/Tun = tun. Kra/Kre is a flam (ke then te); we sound it as one ke + te event.
 */
export const BOL_STROKES: Record<string, Stroke[]> = {
  Dha: ["na", "ge"],
  Dhin: ["tin", "ge"],
  Dhi: ["tun", "ge"],
  Dhe: ["te", "ge"],
  Na: ["na"],
  Ta: ["na"],
  ta: ["te"],
  Tin: ["tin"],
  Tun: ["tun"],
  Tu: ["tun"],
  Ti: ["te"],
  Te: ["te"],
  Ra: ["te"],
  Re: ["te"],
  Di: ["te"],
  Ge: ["ge"],
  Ga: ["ge"],
  Ghe: ["ge"],
  Gi: ["ge"],
  Ke: ["ke"],
  Ka: ["ke"],
  Ki: ["ke"],
  Kat: ["ke"],
  Kra: ["ke", "te"],
  Kre: ["ke", "te"],
};

/** Display form of a bol key: "ta" (damped) still reads as "Ta". */
function display(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1);
}

interface Parsed {
  hits: Hit[];
  /** Length in sixteenths, rests included. */
  length: number;
}

/**
 * Expand a bol string into hits.
 * - Each whitespace-separated token lasts `unit` sixteenths.
 * - "-" is a rest of one unit; "|" is a visual vibhag marker and takes no time.
 * - "[Ti Ra]" splits one unit evenly among the bols inside the brackets.
 * - A trailing "!" marks an accent, e.g. "Dha!".
 */
export function bols(src: string, unit: number, offset = 0): Parsed {
  const hits: Hit[] = [];
  let t = 0;
  const push = (raw: string, at: number): void => {
    if (raw === "-") return;
    const accent = raw.endsWith("!");
    const key = accent ? raw.slice(0, -1) : raw;
    const strokes = BOL_STROKES[key];
    if (!strokes) throw new Error(`Unknown bol "${key}" in "${src}"`);
    const hit: Hit = { at: offset + at, strokes: [...strokes], bol: display(key) };
    if (accent) hit.accent = true;
    hits.push(hit);
  };
  for (const tok of src.match(/\[[^\]]*\]|[^\s|]+/g) ?? []) {
    if (tok.startsWith("[")) {
      const inner = tok.slice(1, -1).trim().split(/\s+/);
      inner.forEach((b, i) => push(b, t + (unit * i) / inner.length));
    } else {
      push(tok, t);
    }
    t += unit;
  }
  return { hits, length: t };
}

const KHALI: Record<string, string> = { Dha: "Ta", Dhin: "Tin", Dhi: "Tun", Dhe: "Te", Ge: "Ke", Ga: "Ka", Ghe: "Ke", Gi: "Ki" };

function tokens(src: string): string[] {
  return src.match(/\[[^\]]*\]|[^\s|]+/g) ?? [];
}

function mapToken(tok: string, f: (bol: string) => string): string {
  if (!tok.startsWith("[")) return f(tok);
  return `[${tok.slice(1, -1).trim().split(/\s+/).map(f).join(" ")}]`;
}

/**
 * Khali mirror of a bhari phrase: every token except the last `keep` loses its
 * open bass; the kept closing phrase returns to bhari, with Tin -> Dhin and
 * "Ki Na" -> "Ge Na" so it leads back to sam.
 */
export function khaliOf(bhari: string, keep: number): string {
  const toks = tokens(bhari);
  const cut = toks.length - keep;
  return toks
    .map((tok, i) => {
      if (i < cut) return mapToken(tok, (b) => KHALI[b] ?? b);
      if (tok === "Tin") return "Dhin";
      if (tok === "Ki" && toks[i + 1] === "Na") return "Ge";
      return tok;
    })
    .join(" ");
}

/** Concatenate sections, each starting where the previous one ended. */
function sequence(sections: Array<{ src: string; unit: number }>): Parsed {
  const hits: Hit[] = [];
  let t = 0;
  for (const s of sections) {
    const p = bols(s.src, s.unit, t);
    hits.push(...p.hits);
    t += p.length;
  }
  return { hits, length: t };
}

/** One kaida variation: bhari half then its khali mirror, `unit` sixteenths per bol. */
function variation(bhari: string, keep: number, unit: number): Array<{ src: string; unit: number }> {
  return [
    { src: bhari, unit },
    { src: khaliOf(bhari, keep), unit },
  ];
}

function accentSams(hits: Hit[]): Hit[] {
  return hits.map((h) => (h.at % CYCLE === 0 && h.strokes.includes("ge") ? { ...h, accent: true } : h));
}

function compose(
  meta: Omit<Composition, "hits" | "cycles" | "landsOnSam">,
  sections: Array<{ src: string; unit: number }>,
  landsOnSam: boolean,
): Composition {
  const { hits, length } = sequence(sections);
  // A sam-landing piece ends with its final Dha exactly one unit-length before
  // `length`; its cycle count is the time up to that final hit.
  const last = hits[hits.length - 1];
  const end = landsOnSam && last ? last.at : length;
  return { ...meta, cycles: end / CYCLE, landsOnSam, hits: accentSams(hits) };
}

// ---------------------------------------------------------------- thekas

const THEKA_SOURCE = "Traditional teentaal theka (Wikipedia: Tintal; Kippen, Hindustani Tala Garland)";

const THEKAS: readonly [Composition, Composition, Composition, Composition] = [
  compose(
    {
      id: "theka-0",
      name: "Teentaal theka, sparse",
      nameDeva: "तीनताल ठेका (विरल)",
      form: "theka",
      difficulty: 1,
      source: `${THEKA_SOURCE}; reduced to the tali/khali skeleton`,
    },
    [{ src: "Dha - Dhin - | Dha - Dhin - | Ta - Tin - | Ta - Dhin -", unit: BEAT }],
    false,
  ),
  compose(
    { id: "theka-1", name: "Teentaal theka", nameDeva: "तीनताल ठेका", form: "theka", difficulty: 1, source: THEKA_SOURCE },
    [{ src: "Dha Dhin Dhin Dha | Dha Dhin Dhin Dha | Dha Tin Tin Ta | Ta Dhin Dhin Dha", unit: BEAT }],
    false,
  ),
  compose(
    {
      id: "theka-2",
      name: "Teentaal theka with fillers",
      nameDeva: "तीनताल ठेका (भराव सहित)",
      form: "theka",
      difficulty: 2,
      source: `${THEKA_SOURCE}; dugun fillers and a Tirakita lead-in to sam, as played in accompaniment`,
    },
    [
      {
        src:
          "Dha - Dhin Na Dhin - Dha Ge | Dha - Dhin Na Dhin - Dha Ge | " +
          "Dha - Tin Na Tin - Ta Ke | Ta - Dhin Na Dhin - [Ti Ra] [Ki ta]",
        unit: BEAT / 2,
      },
    ],
    false,
  ),
  compose(
    {
      id: "theka-3",
      name: "Teentaal theka, laggi-style",
      nameDeva: "तीनताल ठेका (लग्गी)",
      form: "theka",
      difficulty: 3,
      source: `${THEKA_SOURCE}; chaugun laggi-style fills (Dhin Na Ge Na) keeping tali and khali`,
    },
    [
      {
        src:
          "Dha Ti Dha Ge Dhin Na Ge Na Dhin Na Ge Na Dha Ti Dha Ge | " +
          "Dha Ti Dha Ge Dhin Na Ge Na Dhin Na Ge Na Dha Ti Dha Ge | " +
          "Ta Ti Ta Ke Tin Na Ke Na Tin Na Ke Na Ta Ti Ta Ke | " +
          "Ta Ti Dha Ge Dhin Na Ge Na Dhin Na Ge Na Ti Ra Ki ta",
        unit: 1,
      },
    ],
    false,
  ),
];

// ---------------------------------------------------------------- kaidas

/** Delhi gharana "Dha Dha Ti Te" kaida, dugun (2 bols per matra). */
const DELHI_KAIDA: Composition = (() => {
  const keep = 8;
  const u = 2;
  const theme = "Dha Dha Ti Te Dha Dha Dhin Na | Dha Dha Ti Te Dha Dha Tin Na";
  const paltas = [
    "Dha Dha Ti Te Dha Dha Ti Te | Dha Dha Ti Te Dha Dha Tin Na",
    "Ti Te Dha Dha Ti Te Dha Dha | Dha Dha Ti Te Dha Dha Tin Na",
    "Dha Dha Ti Te Dhin Na Dha Dha | Ti Te Dhin Na Dha Dha Tin Na",
  ];
  // Damdar tihai from the kaida's mukh: 9 bols + 3 rests, x3, last Dha on sam.
  const phrase = "Dha Dha Ti Te Dha Dha Dhin Na Dha";
  const tihai = `${phrase} - - - ${phrase} - - - ${phrase}`;
  return compose(
    {
      id: "kaida-delhi-dhadha-tite",
      name: "Delhi kaida: Dha Dha Ti Te",
      nameDeva: "दिल्ली क़ायदा: धा धा ति टे",
      form: "kaida",
      difficulty: 1,
      source:
        "Traditional Delhi gharana kaida (Dha Dha Ti Te Dha Dha Tin Na / Ta Ta Ti Te Dha Dha Dhin Na) " +
        "as taught in the Delhi baaj; theme, three paltas and a damdar tihai. See Sangtar, Kaida Teen Taal.",
    },
    [
      ...variation(theme, keep, u),
      ...paltas.flatMap((p) => variation(p, keep, u)),
      { src: tihai, unit: u },
    ],
    true,
  );
})();

/** Farukhabad-style "Dhage Tirakita" kaida, dugun with chaugun Tirakita. */
const TIRAKITA_KAIDA: Composition = (() => {
  const keep = 8;
  const u = 2;
  const tail = "Dha Dha [Ti Ra] [Ki ta] Dha Dha Tin Na";
  const theme = `Dha Ge [Ti Ra] [Ki ta] Dha Ge [Ti Ra] [Ki ta] | ${tail}`;
  const paltas = [
    `Dha Ge [Ti Ra] [Ki ta] Dha Ge Dha Ge | ${tail}`,
    `[Ti Ra] [Ki ta] Dha Ge [Ti Ra] [Ki ta] Dha Ge | ${tail}`,
    `Dha Ge Dha Ge [Ti Ra] [Ki ta] [Ti Ra] [Ki ta] | ${tail}`,
  ];
  // Bedam tihai: 11-unit phrase x3 with no pause; 3 * 11 - 1 = 32 units = one cycle.
  const phrase = "Dha Ge [Ti Ra] [Ki ta] Dha Dha [Ti Ra] [Ki ta] Dhin Na Dha";
  const tihai = `${phrase} ${phrase} ${phrase}`;
  return compose(
    {
      id: "kaida-farukhabad-dhage-tirakita",
      name: "Farukhabad kaida: Dhage Tirakita",
      nameDeva: "फ़र्रुख़ाबाद क़ायदा: धागे तिरकिट",
      form: "kaida",
      difficulty: 2,
      source:
        "Traditional Dhage Tirakita kaida as commonly taught in the Farukhabad and Lucknow (purab) syllabus; " +
        "theme, three paltas and a bedam tihai built from its own bols.",
    },
    [
      ...variation(theme, keep, u),
      ...paltas.flatMap((p) => variation(p, keep, u)),
      { src: tihai, unit: u },
    ],
    true,
  );
})();

// ---------------------------------------------------------------- rela

/** Delhi "Dhere Dhere Kita Taka" rela, chaugun (4 bols per matra). */
const DHERE_RELA: Composition = (() => {
  const keep = 16;
  const tail = "Dha Ti Dha Ge Dhe Re Dhe Re Ki ta ta Ka Tin Na Ki Na";
  const theme = `Dhe Re Dhe Re Ki ta ta Ka Dhe Re Dhe Re Ki ta ta Ka | ${tail}`;
  const paltas = [
    `Dhe Re Dhe Re Dhe Re Dhe Re Ki ta ta Ka Dhe Re Dhe Re | ${tail}`,
    `Ki ta ta Ka Dhe Re Dhe Re Ki ta ta Ka Dhe Re Dhe Re | ${tail}`,
  ];
  return compose(
    {
      id: "rela-delhi-dhere-dhere",
      name: "Delhi rela: Dhere Dhere Kita Taka",
      nameDeva: "दिल्ली रेला: धिरे धिरे किट तक",
      form: "rela",
      difficulty: 3,
      source: "Traditional Delhi gharana rela on Dhere Dhere Kita Taka; theme and two paltas with khali mirrors.",
    },
    [variation(theme, keep, 1), ...paltas.map((p) => variation(p, keep, 1))].flat(),
    false,
  );
})();

// ---------------------------------------------------------------- tihais

/** Damdar sam-to-sam tihai: "tete kata gadi gana dha", 5 matras x 3 + 2 matras of pause. */
const DAMDAR_TIHAI: Composition = (() => {
  const phrase = "Ti Te Ka ta Ga Di Ga Na Dha";
  return compose(
    {
      id: "tihai-damdar-tete-katagadigana",
      name: "Damdar tihai: Tete Kata Gadigana Dha",
      nameDeva: "दमदार तिहाई: तिटे कत गदिगन धा",
      form: "tihai",
      difficulty: 2,
      source: "DigiTabla, Common Tihai Forms in Tintal (sam-to-sam damdar tihai, dugun)",
    },
    [{ src: `${phrase} - - - ${phrase} - - - ${phrase}`, unit: 2 }],
    true,
  );
})();

/** Bedam sam-to-sam tihai: "dhage tete kata gadi gana dha", 5.5 matras x 3, no pause. */
const BEDAM_TIHAI: Composition = (() => {
  const phrase = "Dha Ge Ti Te Ka ta Ga Di Ga Na Dha";
  return compose(
    {
      id: "tihai-bedam-dhage-tete",
      name: "Bedam tihai: Dhage Tete Kata Gadigana Dha",
      nameDeva: "बेदम तिहाई: धागे तिटे कत गदिगन धा",
      form: "tihai",
      difficulty: 2,
      source: "DigiTabla, Common Tihai Forms in Tintal (sam-to-sam bedam tihai, dugun)",
    },
    [{ src: `${phrase} ${phrase} ${phrase}`, unit: 2 }],
    true,
  );
})();

// ---------------------------------------------------------------- chakradar

/**
 * Chakradar tukra over two cycles: a 21-unit block (4-unit opening + its own
 * damdar tihai) played three times with one unit of pause between blocks;
 * 3 * 21 + 2 = 65 units, so the ninth Dha falls on sam (unit 64 = 128 sixteenths).
 */
const CHAKRADAR: Composition = (() => {
  const inner = "[Ti Ra] [Ki ta] ta Ka Dha";
  const block = `Dha Ge Tin Na ${inner} - ${inner} - ${inner}`;
  return compose(
    {
      id: "chakradar-dhage-tirakita-taka",
      name: "Chakradar tukra: Dhage Tina Tirakita Taka Dha",
      nameDeva: "चक्रदार टुकड़ा: धागे तिना तिरकिट तक धा",
      form: "chakradar",
      difficulty: 3,
      source:
        "Built on the traditional chakradar rule (tukra with tihai, played three times to land on sam); " +
        "DigiTabla, Chakradar. Bols Dhage Tina Tirakita Taka Dha are standard tukra vocabulary.",
    },
    [{ src: `${block} - ${block} - ${block}`, unit: 2 }],
    true,
  );
})();

export const COMPOSITIONS: Composition[] = [
  ...THEKAS,
  DELHI_KAIDA,
  TIRAKITA_KAIDA,
  DHERE_RELA,
  DAMDAR_TIHAI,
  BEDAM_TIHAI,
  CHAKRADAR,
];

/** Theka variations by intensity: 0 = sparse, 1 = plain teentaal theka, 2 = theka with fillers, 3 = dense laggi-style or rela-flavoured accompaniment. Each 1 cycle. */
export function thekaFor(level: 0 | 1 | 2 | 3): Composition {
  return THEKAS[level];
}

/**
 * A tihai (one cycle, landsOnSam) to play when the player raises the energy.
 * Start it on a Sam: its first bol is at 0 and its last Dha lands on the next
 * Sam (at === 64), so the caller aligns it by scheduling from a cycle boundary.
 */
export function tihaiToSam(): Composition {
  return DAMDAR_TIHAI;
}
