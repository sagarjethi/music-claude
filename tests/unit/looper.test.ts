import { describe, expect, it } from "vitest";
import { Looper } from "../../src/demo/looper";

const NA = { instrument: "tabla", stroke: "Na", vel: 0.8 };
const GE = { instrument: "tabla", stroke: "Ge", vel: 0.7 };

describe("Looper state machine", () => {
  it("arms, records exactly one cycle, then plays it back", () => {
    const l = new Looper(64);
    expect(l.state).toBe("off");
    l.arm();
    expect(l.state).toBe("armed");
    l.onCycleStart(2);
    expect(l.state).toBe("recording");
    l.record(128 + 4, NA);
    l.onCycleStart(3);
    expect(l.state).toBe("playing");
    expect(l.layerCount).toBe(1);
    expect(l.eventsBetween(192, 256)).toEqual([{ pos: 4, abs: 196, ...NA }]);
  });
});

/** A looper that recorded `hits` (abs positions) in cycle 0 and is now playing from cycle 1. */
function playing(hits: [number, typeof NA][]): Looper {
  const l = new Looper(64);
  l.arm();
  l.onCycleStart(0);
  for (const [abs, e] of hits) l.record(abs, e);
  l.onCycleStart(1);
  return l;
}

describe("Looper recording", () => {
  it("ignores hits while off or armed, and plays nothing until playing", () => {
    const l = new Looper(64);
    l.record(3, NA);
    l.arm();
    l.record(10, NA);
    l.onCycleStart(1);
    expect(l.eventsBetween(64, 128)).toEqual([]);
    l.onCycleStart(2);
    expect(l.layerCount).toBe(1);
    expect(l.eventsBetween(128, 256)).toEqual([]);
  });

  it("quantizes to the nearest half sixteenth", () => {
    const l = playing([
      [10.2, NA],
      [20.3, GE],
    ]);
    expect(l.eventsBetween(64, 128).map((e) => e.pos)).toEqual([10, 20.5]);
  });

  it("a hit just before the end of the recorded cycle wraps to Sam", () => {
    const l = playing([[63.9, NA]]);
    expect(l.eventsBetween(64, 128)).toEqual([{ pos: 0, abs: 64, ...NA }]);
  });

  it("keeps a slightly early Sam played just before recording starts", () => {
    const l = new Looper(64);
    l.arm();
    l.record(63.9, NA);
    l.onCycleStart(1);
    l.onCycleStart(2);
    expect(l.eventsBetween(128, 192)).toEqual([{ pos: 0, abs: 128, ...NA }]);
  });

  it("ignores a duplicate of the same stroke within a quarter sixteenth (no flams)", () => {
    const l = playing([
      [8, NA],
      [8.1, NA],
      [8.1, GE],
    ]);
    expect(l.eventsBetween(64, 128).map((e) => e.stroke)).toEqual(["Na", "Ge"]);
  });
});

describe("Looper playback", () => {
  it("returns absolute positions across cycle wraps, sorted, in [from, to)", () => {
    const l = playing([
      [2, NA],
      [60, GE],
    ]);
    expect(l.eventsBetween(120, 194).map((e) => e.abs)).toEqual([124, 130, 188]);
    expect(l.eventsBetween(124, 124)).toEqual([]);
    expect(l.eventsBetween(125, 130)).toEqual([]);
  });

  it("follows the loop for many cycles", () => {
    const l = playing([[5, NA]]);
    expect(l.eventsBetween(64 * 100, 64 * 101)).toEqual([{ pos: 5, abs: 6405, ...NA }]);
  });
});

describe("Looper overdub", () => {
  it("plain hits while playing are not recorded until arm() turns overdub on", () => {
    const l = playing([[0, NA]]);
    l.record(64 + 8, GE);
    expect(l.layerCount).toBe(1);
    l.arm();
    expect(l.state).toBe("playing");
    expect(l.overdubbing).toBe(true);
    l.record(64 + 8, GE);
    expect(l.layerCount).toBe(2);
  });

  it("adds one layer per cycle pass with hits, audible from the next pass", () => {
    const l = playing([[0, NA]]);
    l.arm();
    l.record(64 + 8, GE);
    l.record(64 + 16, GE);
    expect(l.layerCount).toBe(2);
    // Not echoed back in the pass it was played in.
    expect(l.eventsBetween(64, 128).map((e) => e.pos)).toEqual([0]);
    l.onCycleStart(2);
    expect(l.eventsBetween(128, 192).map((e) => e.pos)).toEqual([0, 8, 16]);
    // An empty pass adds no layer.
    l.onCycleStart(3);
    l.onCycleStart(4);
    l.record(256 + 32, GE);
    expect(l.layerCount).toBe(3);
  });

  it("does not re-record a stroke the loop already plays", () => {
    const l = playing([[8, NA]]);
    l.arm();
    l.record(64 + 8.1, NA);
    expect(l.layerCount).toBe(1);
  });
});

describe("Looper undo and clear", () => {
  it("undoLayer removes the newest layer, then the base turns the looper off", () => {
    const l = playing([[0, NA]]);
    l.arm();
    l.record(64 + 8, GE);
    l.onCycleStart(2);
    l.undoLayer();
    expect(l.layerCount).toBe(1);
    expect(l.state).toBe("playing");
    expect(l.eventsBetween(128, 192).map((e) => e.pos)).toEqual([0]);
    l.undoLayer();
    expect(l.layerCount).toBe(0);
    expect(l.state).toBe("off");
  });

  it("clear turns everything off and the looper can record again", () => {
    const l = playing([[0, NA]]);
    l.clear();
    expect(l.state).toBe("off");
    expect(l.layerCount).toBe(0);
    expect(l.eventsBetween(0, 640)).toEqual([]);
    l.arm();
    l.onCycleStart(20);
    l.record(20 * 64 + 4, GE);
    l.onCycleStart(21);
    expect(l.eventsBetween(21 * 64, 22 * 64)).toEqual([{ pos: 4, abs: 21 * 64 + 4, ...GE }]);
  });
});
