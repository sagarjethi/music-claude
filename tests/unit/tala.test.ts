import { expect, test } from "vitest";
import { TALAS, nextSamTime, nextSixteenthTime, nextVibhagTime, posAt, sixteenthDur } from "../../src/engine/tala";

test("teentaal at 90 bpm: sixteenth is 1/6 s", () => expect(sixteenthDur(90)).toBeCloseTo(60 / 90 / 4));

test("posAt wraps cycles", () => {
  const t = TALAS.teentaal;
  const d = sixteenthDur(60);
  expect(posAt(16 * 4 * d + 5 * d, 0, 60, t)).toEqual({ cycle: 1, beat: 1, sixteenth: 1 });
});

test("nextSixteenthTime is strictly later", () => {
  expect(nextSixteenthTime(0.25, 0, 60)).toBeCloseTo(0.5);
  expect(nextSixteenthTime(0.5, 0, 60)).toBeCloseTo(0.75);
});

test("nextSamTime in teentaal at 60 bpm from t=3 is 16", () =>
  expect(nextSamTime(3, 0, 60, TALAS.teentaal)).toBeCloseTo(16));

test("nextVibhagTime keherwa from t=1 is 4", () =>
  expect(nextVibhagTime(1, 0, 60, TALAS.keherwa)).toBeCloseTo(4));

test("tala definitions", () => {
  expect(TALAS.teentaal).toMatchObject({ beats: 16, vibhags: [4, 4, 4, 4], khali: [8], sam: 0 });
  expect(TALAS.keherwa).toMatchObject({ beats: 8, vibhags: [4, 4], khali: [4], sam: 0 });
  expect(TALAS.dadra).toMatchObject({ beats: 6, vibhags: [3, 3], khali: [3], sam: 0 });
});

test("invalid bpm throws instead of hanging", () => {
  for (const bpm of [NaN, 0, -60, Infinity]) {
    expect(() => sixteenthDur(bpm)).toThrow(RangeError);
    expect(() => posAt(1, 0, bpm, TALAS.teentaal)).toThrow(RangeError);
    expect(() => nextSixteenthTime(1, 0, bpm)).toThrow(RangeError);
    expect(() => nextVibhagTime(1, 0, bpm, TALAS.teentaal)).toThrow(RangeError);
    expect(() => nextSamTime(1, 0, bpm, TALAS.teentaal)).toThrow(RangeError);
  }
  expect(() => sixteenthDur(NaN)).toThrow("bpm must be a finite number > 0");
});

test("a time exactly on a Sam line returns the following Sam", () => {
  expect(nextSamTime(16, 0, 60, TALAS.teentaal)).toBeCloseTo(32);
  expect(nextSamTime(0, 0, 60, TALAS.teentaal)).toBeCloseTo(16);
});

test("t before startTime returns startTime", () => {
  expect(nextSixteenthTime(-5, 10, 60)).toBeCloseTo(10);
  expect(nextVibhagTime(-5, 10, 60, TALAS.teentaal)).toBeCloseTo(10);
  expect(nextSamTime(-5, 10, 60, TALAS.teentaal)).toBeCloseTo(10);
});

test("nextVibhagTime teentaal from t=1 at 60 bpm is 4", () =>
  expect(nextVibhagTime(1, 0, 60, TALAS.teentaal)).toBeCloseTo(4));
