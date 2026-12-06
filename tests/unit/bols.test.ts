import { expect, test } from "vitest";
import { TIRAKITA, bolToStrokes } from "../../src/instruments/bols";

test("Dha is na + ge", () => expect(bolToStrokes("Dha").sort()).toEqual(["ge", "na"]));
test("Dhin is tin + ge", () => expect(bolToStrokes("Dhin").sort()).toEqual(["ge", "tin"]));
test("open dayan bols", () => {
  expect(bolToStrokes("Ta")).toEqual(["na"]);
  expect(bolToStrokes("Na")).toEqual(["na"]);
  expect(bolToStrokes("Tin")).toEqual(["tin"]);
  expect(bolToStrokes("Tun")).toEqual(["tun"]);
});
test("baya bols", () => {
  expect(bolToStrokes("Ge")).toEqual(["ge"]);
  expect(bolToStrokes("Ke")).toEqual(["ke"]);
  expect(bolToStrokes("Ka")).toEqual(["ke"]);
});
test("rest is silent", () => expect(bolToStrokes("-")).toEqual([]));
test("Tirakita is a phrase, not a simultaneous stroke", () => {
  expect(() => bolToStrokes("Tirakita")).toThrow(RangeError);
  expect(() => bolToStrokes("Tirakita")).toThrow("Tirakita is a phrase; expand it to te,te,ke,te sixteenths");
});
test("TIRAKITA expands to te te ke te", () => expect(TIRAKITA).toEqual(["te", "te", "ke", "te"]));
