import { afterEach, expect, test } from "vitest";
import { AudioEngine } from "../../src/engine/audioEngine";
import type { Layer, Mixer } from "../../src/engine/mixer";
import type { NoteEvent } from "../../src/engine/noteEvents";
import type { Voice } from "../../src/instruments/voice";
import type { Intent } from "../../src/gestures/intents";
import { DEFAULT_STAGE, type Layout } from "../../src/layout/stageLayout";
import { JamMode } from "../../src/modes/jam";
import { BAITHAK } from "../../src/templates/baithak";
import type { Template } from "../../src/templates";

// 60 bpm teentaal: a sixteenth is 0.25 s, a beat 1 s, a vibhag 4 s, a cycle (Sam to Sam) 16 s.
const TEMPLATE: Template = { ...BAITHAK, bpm: 60 };

interface Played {
  time: number;
  stroke: string;
  velocity: number;
  bus: string;
}

/** A Voice that records what it is asked to play instead of making sound. */
function recordingVoice(log: Played[]): Voice {
  return {
    id: "tabla",
    play(_ctx, out, time, stroke, velocity) {
      log.push({ time, stroke, velocity, bus: (out as unknown as { layer: string }).layer });
    },
  };
}

interface Fade {
  layer: Layer;
  gain: number;
  at: number;
}

/** A Mixer stand-in whose buses remember their layer and record gain automation. */
function fakeMixer(fades: Fade[]): Mixer {
  const buses = new Map<Layer, object>();
  return {
    bus(layer: Layer) {
      let b = buses.get(layer);
      if (!b) {
        const gain = {
          value: 1,
          cancelScheduledValues() {},
          setValueAtTime() {},
          setTargetAtTime: (g: number, at: number) => fades.push({ layer, gain: g, at }),
        };
        buses.set(layer, (b = { layer, gain }));
      }
      return b;
    },
  } as unknown as Mixer;
}

interface Rig {
  engine: AudioEngine;
  jam: JamMode;
  played: Played[];
  fades: Fade[];
  /** Moves the fake audio clock forward in 25 ms scheduler ticks. */
  advance(to: number): void;
  /** Moves the clock straight to `to` with a single tick, as when a hidden tab's timers are throttled. */
  jump(to: number): void;
  now(): number;
}

const engines: AudioEngine[] = [];
afterEach(() => engines.splice(0).forEach((e) => e.dispose()));

/** The dayan head centred on the stage centre, which is where video point (0.5, 0.5) lands. */
const LAYOUT: Layout = { dayan: { center: { x: 540, y: 960 }, scale: 300, alpha: 1 } };
const DAYAN_SYAHI = { x: 0.5, y: 0.5 };
/** Video x offset that puts a strike on the dayan rim: 0.43 head widths right of centre (the rim ring is 0.37 to 0.5), in video units. */
const DAYAN_RIM = { x: 0.5 + (0.43 * 300) / (1920 * (16 / 9)), y: 0.5 };
const NOWHERE = { x: 0.9, y: 0.1 };

function rig(template: Template = TEMPLATE): Rig {
  const clock = { currentTime: 0 };
  const played: Played[] = [];
  const fades: Fade[] = [];
  const engine = new AudioEngine(clock as unknown as AudioContext, template, {
    mixer: fakeMixer(fades),
    voices: { tabla: recordingVoice(played) },
    drone: { start() {}, stop() {} },
    timer: false,
  });
  engines.push(engine);
  const jam = new JamMode(engine, template, () => LAYOUT, DEFAULT_STAGE);
  return {
    engine,
    jam,
    played,
    fades,
    now: () => clock.currentTime,
    advance(to) {
      while (clock.currentTime < to) {
        clock.currentTime = Math.min(to, clock.currentTime + 0.025);
        engine.tick();
      }
    },
    jump(to) {
      clock.currentTime = to;
      engine.tick();
    },
  };
}

const strike = (at = DAYAN_SYAHI, open = true): Intent => ({ type: "strike", hand: "r", at, open, strength: 1, t: 0 });

test("a strike at 1.03 s at 60 bpm plays on the next sixteenth, 1.25 s", () => {
  const r = rig();
  r.advance(1.03);
  r.jam.handle(strike(), r.now());
  expect(r.played).toEqual([{ time: 1.25, stroke: "te", velocity: 1, bus: "player" }]);
});

test("a strike outside every zone plays nothing", () => {
  const r = rig();
  r.advance(1.03);
  r.jam.handle(strike(NOWHERE), r.now());
  r.advance(3);
  expect(r.played).toEqual([]);
});

test("a closed hand on the dayan rim plays te instead of na", () => {
  const r = rig();
  r.jam.handle(strike(DAYAN_RIM, true), 0.1);
  r.jam.handle(strike(DAYAN_RIM, false), 0.6);
  expect(r.played.map((p) => [p.time, p.stroke])).toEqual([
    [0.25, "na"],
    [0.75, "te"],
  ]);
});

test("player strokes are announced on the note bus once the audio clock reaches them", () => {
  const r = rig();
  const seen: NoteEvent[] = [];
  r.engine.notes.on((e) => seen.push(e));
  r.jam.handle(strike(), 1.03);
  r.engine.notes.flush(1.2);
  expect(seen).toEqual([]);
  r.engine.notes.flush(1.25);
  expect(seen).toEqual([
    {
      time: 1.25,
      instrument: "dayan",
      stroke: "te",
      velocity: 1,
      source: "player",
      zoneId: "zone-dayan-syahi",
      grid: { cycle: 0, beat: 1, sixteenth: 1 },
    },
  ]);
});

/** Backing strokes as [time, stroke], in time order, within [from, to). */
function backing(r: Rig, from = 0, to = Infinity): [number, string][] {
  return r.played
    .filter((p) => p.bus === "rhythm" && p.time >= from && p.time < to)
    .sort((a, b) => a.time - b.time)
    .map((p) => [p.time, p.stroke]);
}

test("a nod starts the theka at the next Sam", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(15.5);
  expect(backing(r)).toEqual([]);
  r.advance(20);
  // Teentaal theka, first vibhag: Dha Dhin Dhin Dha. Dha is na + ge, Dhin is tin + ge.
  expect(backing(r, 16, 20)).toEqual([
    [16, "na"],
    [16, "ge"],
    [17, "tin"],
    [17, "ge"],
    [18, "tin"],
    [18, "ge"],
    [19, "na"],
    [19, "ge"],
  ]);
});

test("four strikes within 4 s start the theka at the next Sam", () => {
  const r = rig();
  // Four strikes spread over just over 4 s do not count.
  for (const t of [5, 6, 7, 9.01]) r.jam.handle(strike(), t);
  r.advance(17);
  expect(backing(r)).toEqual([]);
  for (const t of [17.1, 17.2, 17.3, 17.4]) r.jam.handle(strike(), t);
  r.advance(33);
  expect(backing(r, 0, 32.5)).toEqual([
    [32, "na"],
    [32, "ge"],
  ]);
});

test("a Tirakita slot plays te te ke te across its beat's four sixteenths", () => {
  const r = rig();
  r.jam.handle({ type: "intensity", level: 2, t: 0 }, 0.5);
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(32);
  // Level 2, last vibhag: Ta Dhin Tirakita Dha, from beat 12 (28 s).
  expect(backing(r, 28, 32)).toEqual([
    [28, "na"],
    [29, "tin"],
    [29, "ge"],
    [30, "te"],
    [30.25, "te"],
    [30.5, "ke"],
    [30.75, "te"],
    [31, "na"],
    [31, "ge"],
  ]);
});

test("an intensity change mid-vibhag applies at the next vibhag boundary", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(18.5);
  r.jam.handle({ type: "intensity", level: 0, t: 0 }, 18.5);
  r.advance(25);
  // Beat 19 is still the theka's Dha; from 20 s the sparse pattern plays only each vibhag's first beat.
  expect(backing(r, 19, 25)).toEqual([
    [19, "na"],
    [19, "ge"],
    [20, "na"],
    [20, "ge"],
    [24, "na"],
    [24, "ge"],
  ]);
});

/** The tihai Dha - - Dha - - Dha: three Dhas a dotted eighth apart, the last on Sam. */
const tihaiEndingAt = (sam: number): [number, string][] =>
  [sam - 1.5, sam - 0.75, sam].flatMap((t): [number, string][] => [
    [t, "na"],
    [t, "ge"],
  ]);

test("a tihai lands its last Dha on the next Sam when 2 or more beats remain", () => {
  const r = rig();
  r.jam.handle({ type: "tihai", t: 0 }, 3);
  r.advance(20);
  expect(backing(r)).toEqual(tihaiEndingAt(16));
});

test("a tihai with fewer than 2 beats left before Sam lands on the Sam after", () => {
  const r = rig();
  r.jam.handle({ type: "tihai", t: 0 }, 14.5);
  r.advance(36);
  expect(backing(r)).toEqual(tihaiEndingAt(32));
});

test("the theka gives way to the tihai and comes back after its Sam", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(25);
  r.jam.handle({ type: "tihai", t: 0 }, 25);
  r.advance(34);
  expect(backing(r, 28.5, 34)).toEqual([
    [29, "tin"],
    [29, "ge"],
    ...tihaiEndingAt(32),
    [33, "tin"],
    [33, "ge"],
  ]);
});

test("stop silences the backing at the next beat and strikes play nothing until resume", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(18.3);
  r.jam.handle({ type: "stop", t: 0 }, 18.3);
  r.jam.handle(strike(), 18.4);
  r.advance(20);
  r.jam.handle(strike(), 20);
  r.jam.handle({ type: "resume", t: 0 }, 20.1);
  r.jam.handle(strike(), 20.1);
  r.advance(33);
  expect(r.played.filter((p) => p.bus === "player").map((p) => p.time)).toEqual([20.25]);
  expect(backing(r, 18, 33)).toEqual([
    [18, "tin"],
    [18, "ge"],
    [32, "na"],
    [32, "ge"],
  ]);
  expect(r.fades.filter((f) => f.layer === "rhythm" && f.at > 16)).toEqual([
    { layer: "rhythm", gain: 0, at: 19 },
    { layer: "rhythm", gain: 1, at: 32 },
  ]);
});

test("spread on brings the melody layer in at the next Sam", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.jam.handle({ type: "spread", on: true, t: 0 }, 20);
  expect(r.fades.filter((f) => f.layer === "melody")).toContainEqual({ layer: "melody", gain: 1, at: 32 });
});

test("losing the player fades everything but the drone", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(20);
  const before = r.fades.length;
  r.jam.handle({ type: "presence", present: false, t: 0 }, 20);
  r.advance(24);
  expect(r.fades.slice(before)).toEqual([
    { layer: "rhythm", gain: 0, at: 20 },
    { layer: "melody", gain: 0, at: 20 },
    { layer: "drone", gain: 1, at: 20 },
  ]);
  expect(backing(r, 20.5, 24)).toEqual([]);
});

test("a change applied sooner does not cancel a stop already planned for the next beat", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(18.3);
  r.jam.handle({ type: "stop", t: 0 }, 18.3);
  r.jam.handle({ type: "presence", present: false, t: 0 }, 18.6);
  const last = (layer: Layer) => r.fades.filter((f) => f.layer === layer).at(-1);
  expect(last("drone")).toEqual({ layer: "drone", gain: 0, at: 19 });
  expect(last("rhythm")).toEqual({ layer: "rhythm", gain: 0, at: 19 });
});

test("after timers stall the theka carries on along the grid without burst-playing the missed beats", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(18);
  r.jump(40.3);
  r.advance(42.5);
  // Teentaal beats 9 and 10 (41 s and 42 s) are Tin; beat 8 (40 s) has passed and is skipped.
  expect(backing(r, 18.5, 43)).toEqual([
    [41, "tin"],
    [42, "tin"],
  ]);
});
