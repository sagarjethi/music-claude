import { describe, expect, it } from "vitest";
import { shape } from "../../src/render/devanagari";

describe("shape", () => {
  it("moves the pre-base i-matra in front of its consonant", () => {
    expect(shape("तिरकिट")).toEqual({ run: "\u093F\u0924\u0930\u093F\u0915\u091F", anusvara: false });
  });

  it("carries a conjunct's whole cluster", () => {
    expect(shape("स्थि").run).toBe("\u093F\u0938\u094D\u0925");
  });

  it("splits off the anusvara that closes an i-matra syllable, to be placed past the matra's hook", () => {
    expect(shape("धिं")).toEqual({ run: "\u093F\u0927", anusvara: true });
    expect(shape("तिं")).toEqual({ run: "\u093F\u0924", anusvara: true });
  });

  it("leaves other strings alone, including an anusvara the font can anchor itself", () => {
    for (const s of ["धा", "ना", "ती", "गे", "तूं", "तीनताल", "Dhin", ""]) expect(shape(s)).toEqual({ run: s, anusvara: false });
  });
});
