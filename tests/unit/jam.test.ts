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

/**
 * A Mixer stand-in whose buses remember their layer and keep their gain automation like an AudioParam:
 * cancelScheduledValues(t) drops the events at or after t, so `fades` is the automation in effect.
 */
function fakeMixer(fades: Fade[]): Mixer {
  const buses = new Map<Layer, object>();
  return {
    bus(layer: Layer) {
      let b = buses.get(layer);
      if (!b) {
        const gain = {
          value: 1,
          cancelScheduledValues(t: number) {
            for (let i = fades.length - 1; i >= 0; i--) {
              const f = fades[i]!;
              if (f.layer === layer && f.at >= t) fades.splice(i, 1);
            }
          },
          setValueAtTime() {},
          setTargetAtTime: (g: number, at: number) => fades.push({ layer, gain: g, at }),
        };
        buses.set(layer, (b = { layer, gain }));
      }
      return b;
    },
  } as unknown as Mixer;
}

/** The gain a layer is headed for at time t (buses start at 1). */
function gainAt(fades: Fade[], layer: Layer, t: number): number {
  let g = 1;
  for (const f of [...fades].sort((a, b) => a.at - b.at)) if (f.layer === layer && f.at <= t + 1e-9) g = f.gain;
  return g;
}

interface Rig {
  engine: AudioEngine;
  jam: JamMode;
  played: Played[];
  fades: Fade[];
  /** Drone sources started and stopped, in call order. */
  drone: [string, number][];
  gain(layer: Layer, t: number): number;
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
  const drone: [string, number][] = [];
  const engine = new AudioEngine(clock as unknown as AudioContext, template, {
    mixer: fakeMixer(fades),
    voices: { tabla: recordingVoice(played) },
    drone: {
      start: (_ctx, _out, t) => drone.push(["start", t]),
      stop: (t) => drone.push(["stop", t]),
    },
    timer: false,
  });
  engines.push(engine);
  const jam = new JamMode(engine, template, () => LAYOUT, DEFAULT_STAGE);
  return {
    engine,
    jam,
    played,
    fades,
    drone,
    gain: (layer, t) => gainAt(fades, layer, t),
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
  expect([18.9, 19, 31.85, 31.9].map((t) => r.gain("rhythm", t))).toEqual([1, 0, 0, 1]);
});

test("spread on brings the melody layer in at the next Sam", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.jam.handle({ type: "spread", on: true, t: 0 }, 20);
  expect([31.85, 31.9].map((t) => r.gain("melody", t))).toEqual([0, 1]);
});

test("losing the player fades to the drone alone, and the backing returns at Sam", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(20);
  r.jam.handle({ type: "presence", present: false, t: 0 }, 20);
  r.advance(24);
  // Muted from the first uncommitted beat.
  expect(r.gain("rhythm", 21)).toBe(0);
  expect(r.gain("melody", 21)).toBe(0);
  expect(r.gain("drone", 24)).toBe(1);
  expect(r.drone).toEqual([["start", 1]]);
  expect(backing(r, 20.5, 24)).toEqual([]);
  expect(backing(r, 19.5, 20.5).length).toBe(2);
  r.jam.handle({ type: "presence", present: true, t: 0 }, 24);
  r.advance(33);
  expect(backing(r, 24, 32.5)).toEqual([
    [32, "na"],
    [32, "ge"],
  ]);
  expect(r.gain("rhythm", 32)).toBe(1);
});

test("the drone starts when the person appears, before any nod or strike", () => {
  const r = rig();
  r.advance(2);
  r.jam.handle({ type: "presence", present: true, t: 0 }, 2);
  expect(r.drone).toEqual([["start", 2]]);
  expect(r.gain("drone", 2)).toBe(1);
  r.advance(20);
  expect(backing(r)).toEqual([]);
});

test("a nod or strike after the person appeared does not start the drone again", () => {
  const r = rig();
  r.jam.handle({ type: "presence", present: true, t: 0 }, 1);
  r.jam.handle({ type: "strike", hand: "r", at: { x: 0, y: 0 }, open: true, strength: 1, t: 0 }, 2);
  r.jam.handle({ type: "nod", t: 0 }, 3);
  r.advance(20);
  expect(r.drone).toEqual([["start", 1]]);
  expect(r.gain("drone", 20)).toBe(1);
  expect(backing(r).length).toBeGreaterThan(0);
});

test("stop mutes everything at the first uncommitted beat and resume brings the drone straight back", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(18.3);
  r.jam.handle({ type: "stop", t: 0 }, 18.3);
  r.advance(20);
  expect(r.drone).toEqual([
    ["start", 1],
    ["stop", 19],
  ]);
  expect(["rhythm", "melody", "drone"].map((l) => r.gain(l as Layer, 19))).toEqual([0, 0, 0]);
  r.advance(20.1);
  r.jam.handle({ type: "resume", t: 0 }, 20.1);
  expect(r.drone.at(-1)).toEqual(["start", 20.1]);
  expect(r.gain("drone", 20.1)).toBe(1);
  expect(r.gain("rhythm", 31.85)).toBe(0);
});

test("a change applied sooner does not cancel a stop already planned, and drone sources never overlap", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(18.3);
  r.jam.handle({ type: "stop", t: 0 }, 18.3);
  r.jam.handle({ type: "presence", present: false, t: 0 }, 18.6);
  r.advance(25);
  expect(r.drone).toEqual([
    ["start", 1],
    ["stop", 19],
  ]);
  expect(r.gain("drone", 19)).toBe(0);
  expect(r.gain("rhythm", 19)).toBe(0);
});

// Decisions taken just inside the scheduler's lookahead: the grid line 0.05 s away is already committed, so the
// decision lands cleanly on the following one.

test("an intensity change 0.05 s before a vibhag boundary applies at the next vibhag", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(19.95);
  r.jam.handle({ type: "intensity", level: 0, t: 0 }, 19.95);
  r.advance(29);
  // The vibhag at 20 s plays the whole theka (Dha Dhin Dhin Dha); sparse starts at 24 s.
  expect(backing(r, 20, 29)).toEqual([
    [20, "na"],
    [20, "ge"],
    [21, "tin"],
    [21, "ge"],
    [22, "tin"],
    [22, "ge"],
    [23, "na"],
    [23, "ge"],
    [24, "na"],
    [24, "ge"],
    // Sparse last vibhag: Ta.
    [28, "na"],
  ]);
});

test("a resume 0.05 s before Sam waits for the following Sam and keeps it accented", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(18.3);
  r.jam.handle({ type: "stop", t: 0 }, 18.3);
  r.advance(31.95);
  r.jam.handle({ type: "resume", t: 0 }, 31.95);
  r.advance(48.5);
  expect(backing(r, 19, 48)).toEqual([]);
  expect(r.gain("rhythm", 47.85)).toBe(0);
  expect(r.gain("rhythm", 47.9)).toBe(1);
  const sam = r.played.filter((p) => p.bus === "rhythm" && p.time === 48);
  expect(sam.map((p) => [p.stroke, p.velocity])).toEqual([
    ["na", 0.85],
    ["ge", 0.85],
  ]);
});

test("a stop 0.05 s before a beat lets that beat play and mutes at the one after", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(18.95);
  r.jam.handle({ type: "stop", t: 0 }, 18.95);
  r.advance(22);
  expect(backing(r, 18.5, 22)).toEqual([
    [19, "na"],
    [19, "ge"],
  ]);
  expect(r.gain("rhythm", 19.99)).toBe(1);
  expect(r.gain("rhythm", 20)).toBe(0);
});

test("a spread 0.05 s before Sam brings the melody in at the following Sam", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(31.95);
  r.jam.handle({ type: "spread", on: true, t: 0 }, 31.95);
  expect([47.85, 47.9].map((t) => r.gain("melody", t))).toEqual([0, 1]);
});

test("a tihai asked for 2.05 beats before Sam still lands on that Sam", () => {
  const r = rig();
  // From 13.95 s the next Sam (16 s) is 2.05 beats away, so the tihai still targets 16 s.
  r.jam.handle({ type: "tihai", t: 0 }, 13.95);
  r.advance(20);
  expect(backing(r)).toEqual(tihaiEndingAt(16));
});

test("a second tihai while one is pending is ignored, so each Dha plays once", () => {
  const r = rig();
  r.jam.handle({ type: "tihai", t: 0 }, 3);
  r.jam.handle({ type: "tihai", t: 0 }, 3.2);
  r.jam.handle({ type: "tihai", t: 0 }, 15);
  r.advance(36);
  expect(backing(r)).toEqual(tihaiEndingAt(16));
  // Once its Sam has passed, a new tihai is accepted.
  r.jam.handle({ type: "tihai", t: 0 }, 36);
  r.advance(50);
  expect(backing(r, 36)).toEqual(tihaiEndingAt(48));
});

test("no tihai strokes or backing notes sound while the person is away", () => {
  const r = rig();
  const notes: NoteEvent[] = [];
  r.engine.notes.on((e) => notes.push(e));
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.jam.handle({ type: "tihai", t: 0 }, 3);
  r.jam.handle({ type: "presence", present: false, t: 0 }, 3.5);
  r.advance(20);
  r.engine.notes.flush(20);
  expect(backing(r)).toEqual([]);
  expect(notes.filter((n) => n.source === "backing")).toEqual([]);
});

test("JamMode.stop ends queued beats and tihais and fades every layer", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(29);
  r.jam.handle({ type: "tihai", t: 0 }, 29);
  r.advance(29.05);
  r.jam.stop();
  r.advance(50);
  expect(backing(r, 29.2)).toEqual([]);
  expect(["rhythm", "melody", "drone"].map((l) => r.gain(l as Layer, 29.05))).toEqual([0, 0, 0]);
  expect(r.drone).toEqual([
    ["start", 1],
    ["stop", 29.05],
  ]);
  r.jam.handle(strike(), 30);
  expect(r.played.filter((p) => p.bus === "player")).toEqual([]);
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

test("a resume inside the lookahead of a committed stop starts the drone only after that stop", () => {
  const r = rig();
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(18.3);
  r.jam.handle({ type: "stop", t: 0 }, 18.3);
  r.advance(18.95);
  r.jam.handle({ type: "resume", t: 0 }, 18.95);
  r.advance(25);
  expect(r.drone).toEqual([
    ["start", 1],
    ["stop", 19],
    ["start", 19],
  ]);
});

test("losing the player 0.05 s before a beat lets that committed beat play and mutes at the next", () => {
  const r = rig();
  const notes: NoteEvent[] = [];
  r.engine.notes.on((e) => notes.push(e));
  r.jam.handle({ type: "nod", t: 0 }, 1);
  r.advance(19.95);
  r.jam.handle({ type: "presence", present: false, t: 0 }, 19.95);
  r.advance(20);
  r.engine.notes.flush(20);
  r.advance(23);
  r.engine.notes.flush(23);
  expect(backing(r, 19.5, 23)).toEqual([
    [20, "na"],
    [20, "ge"],
  ]);
  expect(notes.filter((n) => n.source === "backing").map((n) => n.time)).toEqual([20, 20]);
  expect(r.gain("rhythm", 20.99)).toBe(1);
  expect(r.gain("rhythm", 21)).toBe(0);
});

test("fade-ins start 0.1 s before Sam so the Sam stroke sounds at full level", () => {
  const fadeIn = (r: Rig, layer: Layer, sam: number) =>
    r.fades.find((f) => f.layer === layer && f.gain === 1 && f.at > sam - 1 && f.at <= sam)?.at;
  // Backing start.
  const a = rig();
  a.jam.handle({ type: "nod", t: 0 }, 1);
  expect(fadeIn(a, "rhythm", 16)).toBeCloseTo(15.9, 9);
  // Resume.
  const b = rig();
  b.jam.handle({ type: "nod", t: 0 }, 1);
  b.advance(18.3);
  b.jam.handle({ type: "stop", t: 0 }, 18.3);
  b.advance(20.1);
  b.jam.handle({ type: "resume", t: 0 }, 20.1);
  expect(fadeIn(b, "rhythm", 32)).toBeCloseTo(31.9, 9);
  // Presence return.
  const c = rig();
  c.jam.handle({ type: "nod", t: 0 }, 1);
  c.advance(20);
  c.jam.handle({ type: "presence", present: false, t: 0 }, 20);
  c.advance(24);
  c.jam.handle({ type: "presence", present: true, t: 0 }, 24);
  expect(fadeIn(c, "rhythm", 32)).toBeCloseTo(31.9, 9);
});
