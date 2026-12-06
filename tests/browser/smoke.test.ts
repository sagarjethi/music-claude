import { describe, expect, it } from "vitest";

describe("browser smoke", () => {
  it("has Web Audio", () => {
    expect(typeof AudioContext).toBe("function");
  });
});
