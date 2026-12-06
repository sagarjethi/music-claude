# Task 7 report: Jam mode and note events

Status: DONE_WITH_CONCERNS
Commits:
- b5f3a76 feat(jam): quantized jam mode with theka, intensity, tihai
- d34f416 fix(jam): theka keeps the grid after stalled timers instead of dying

## What I built

- `src/engine/noteEvents.ts`: `NoteEvent` and `NoteBus` (`on` returns unsubscribe, `emitAt` keeps events in time order, `flush(now)` delivers every event with `time <= now`, `clear`).
- `src/engine/audioEngine.ts`: `AudioEngine(ctx, template, deps?)`.
  - Builds the `Mixer` in the constructor, before any stroke.
  - `startTime` is `ctx.currentTime` at construction; it is the grid origin.
  - Owns a private `Scheduler` and its own 25 ms timer (stopped by `dispose`). Each `tick()` first runs the functions registered with `onTick(fn)`, then `scheduler.tick()`. `schedule(time, fn)` wraps each callback in try/catch that logs once per key, so one bad callback cannot abandon the rest of a tick; `onTick` functions are guarded the same way.
  - `playStroke` resolves a template instrument id to its voice id (or takes a voice id directly), plays on the `player` bus or, for `source: "backing"`, the `rhythm` bus, and emits a `NoteEvent` with `grid = posAt(time)`.
  - `setLayer(layer, on, at)` automates the bus gain from `max(at, now)` (setTargetAtTime, 30 ms time constant); for `drone` it also starts or stops the tanpura. Unknown layers throw RangeError.
  - Voices from the template: tabla for `tabla`, tanpura drone. Melody voices do not exist, so melody layers are silent for Baithak (documented gap, as the template already notes).
- `src/modes/jam.ts`: `JamMode(engine, template, layoutRef, view = DEFAULT_STAGE)`.
  - Strike: `hitTest(toStage(at, view), layoutRef(), template)`; hit plays at `nextSixteenthTime(now)` with velocity `0.3 + 0.7 * strength`; a closed hand on the dayan `na` zone plays `te`. Uses `now` (ctx seconds), never `Intent.t`.
  - Backing starts at the next Sam on the first `nod` or on 4 played strikes within 4 s. An `onTick` pump queues the theka beats that start within one beat of now, never the whole song; beats already in the past after a stalled timer are skipped, not burst-played. A `Tirakita` slot plays `te te ke te` on its four sixteenths; other bols play `bolToStrokes` on the beat. Sam is accented (0.85 vs 0.7).
  - `intensity` applies at `nextVibhagTime(now)`; `spread` (on and off) at the next Sam.
  - `tihai`: lands its last Dha on the next Sam, or the Sam after if fewer than 2 beats remain. The theka gives way from the beat containing the tihai's start through its Sam.
  - `stop` gesture: strikes are ignored immediately; theka, melody and drone fall silent at the next beat (gain automation, so strokes already handed to Web Audio are muted too). `resume` re-enables strikes at once and brings the backing back at the next Sam.
  - `presence false` fades rhythm and melody now, leaving the drone; `presence true` brings them back at the next Sam.
  - Time-dependent state lives in small `Timeline`s (value changes at a time), so beat callbacks evaluate the state at their own beat time.
  - `JamMode.stop()` ends the mode: queued beats and tihai strokes do nothing and every backing layer fades out now.

## TDD evidence

Seams under test (from the brief): `JamMode.handle` with a fake clock driving `engine.scheduler.tick()`, a recording fake Voice, and a fake Mixer recording layer gain automation; plus `AudioEngine` + `JamMode` rendered through a real `OfflineAudioContext`.

Slice 1 (strike quantization, miss, closed-hand na->te, note bus). RED:

```
 ❯ tests/unit/jam.test.ts:2:1
      2| import { AudioEngine } from "../../src/engine/audioEngine";
 Test Files  1 failed (1)
      Tests  no tests
```

GREEN: `Tests  4 passed (4)`.

Slice 2 (nod starts theka at Sam, 4 strikes in 4 s, Tirakita expansion, intensity at the vibhag boundary). RED:

```
   × a nod starts the theka at the next Sam
   × four strikes within 4 s start the theka at the next Sam
   × a Tirakita slot plays te te ke te across its beat's four sixteenths
   × an intensity change mid-vibhag applies at the next vibhag boundary
      Tests  4 failed | 4 passed (8)
```

GREEN: `Tests  8 passed (8)`.

Slice 3 (tihai on next Sam, tihai with < 2 beats lands on the Sam after, theka yields to tihai, stop/resume, spread, presence). RED:

```
   × a tihai lands its last Dha on the next Sam when 2 or more beats remain
   × a tihai with fewer than 2 beats left before Sam lands on the Sam after
   × the theka gives way to the tihai and comes back after its Sam
   × stop silences the backing at the next beat and strikes play nothing until resume
   × spread on brings the melody layer in at the next Sam
   × losing the player fades everything but the drone
      Tests  6 failed | 8 passed (14)
```

GREEN: `Tests  14 passed (14)`.

Slice 4 (bug found in self-review, see below). RED:

```
   × a change applied sooner does not cancel a stop already planned for the next beat
      Tests  1 failed | 14 passed (15)
```

GREEN: `Tests  15 passed (15)`.

Slice 5 (risk found while writing this report, see below). RED: every test failed (`engine.tick` and the `timer` seam did not exist yet; the new test needs the clock-jump driver). GREEN: `Tests  16 passed (16)`.

Browser test `tests/browser/audioEngine.test.ts` (OfflineAudioContext, 240 bpm Baithak level 3, nod at 0, Sam at 4 s, scheduler driven from `ctx.suspend` every 25 ms):
- With a silent drone: silent before Sam, peak > 0.1 at the first beat of each of the first three vibhags.
- With the real drone: peak > 0.1 after Sam and never above 0.98.
- It passed on first run, so I checked it can fail: with the nod removed it fails (`expected 0 to be greater than 0.1`); with the manual `tick()` removed the silent-drone test fails. The first version only checked total output and still passed without ticks because the tanpura alone was loud enough; that is why the theka is now checked with the drone silenced, and the engine runs with `timer: false` in the test so only the render-synchronous ticks drive it.

Final gate:

```
npm test            Test Files  25 passed (25)   Tests  275 passed (275)
npx eslint src tests  (clean)
npm run build       ✓ built in 226ms
```

`npm run build` prints a pre-existing "chunks larger than 500 kB" warning from existing entries; none of the new modules is imported by an entry yet.

## Files

- Created: `src/engine/audioEngine.ts`, `src/engine/noteEvents.ts`, `src/modes/jam.ts`, `tests/unit/jam.test.ts`, `tests/browser/audioEngine.test.ts`.
- Nothing else touched; staged by explicit path; not pushed.

## Self-review findings (fixed)

- `setLayer` cancels later automation on that bus, so a decision taking effect sooner (presence lost at 18.6 after a stop planned for 19) wiped the planned drone fade at 19 and the drone kept playing through the stop. Fixed: `applyLayers` re-applies the state at every already-planned change time after `at`. Regression test added.
- A `tihai` gesture while stopped is now ignored, consistent with strikes.
- Hidden tab: the first version queued each beat from the previous beat's callback. Chromium throttles timers in a hidden tab, the scheduler then drops the late callback as stale, and the chain died for good. Fixed in d34f416 with the `onTick` pump; test "after timers stall the theka carries on along the grid without burst-playing the missed beats" jumps the clock from 18 s to 40.3 s and expects only beats 41 and 42.
- Browser test strengthened (see above).

## Deviations and decisions for the controller

1. Interface additions beyond the plan signature:
   - `AudioEngine` constructor takes `BaseAudioContext` (widened from `AudioContext`, so OfflineAudioContext works) and an optional third `deps: { mixer?, voices?, drone? }` test seam.
   - `AudioEngine` also exposes `tick()`, `onTick(fn)`, `get now()` and `schedule(time, fn)`; JamMode uses them, tests drive `tick()` with `deps.timer: false`.
   - `NoteBus` has `flush(now)` (named in the brief) and `clear()` (used by `dispose`).
   - `JamMode` constructor has the 4th `view: StageView` parameter per the controller ruling.
2. The template's tihai: `Template` has no tihai field and the brief limits files to the three above, so `jam.ts` holds one tihai for every template: `Dha - - Dha - - Dha` in sixteenths (a dam tihai, 1.5 beats long). Its length fits the brief's "fewer than 2 beats remain" rule, so it always starts at least half a beat in the future. If templates should carry their own tihai, add `tihai: Bol[]` to `Template` later and read it here.
3. Drone timing: the drone starts with the theka on Sam, not when Jam mode opens. "Presence false fades to drone only" therefore leaves the drone only once the backing has started.
4. Stop gesture silences rhythm, melody and drone at the next beat; resume brings all back at the next Sam (strikes work immediately). The brief only says "silences at the next beat"; restoring at Sam keeps the backing on the grid.
5. `spread off` is handled symmetrically (melody out at the next Sam); the brief only names `spread on`.
6. The 4-strikes rule counts strikes that hit a zone, timed by `now`.
7. `tilt` intents are ignored (no behavior in the brief).

## Concerns

- The tihai is a fixed, simple phrase (decision 2); musically fine, but not per template.
- Backing note events are emitted even when the rhythm bus is muted by a stop for strokes already scheduled inside the last lookahead window (at most one beat); visuals may pulse once while silent.
- Tihai strokes are queued individually up front; if timers stall during a tihai, its late strokes are dropped (no burst), which is the intended behavior.
- `AudioContext` suspend/resume on tab return is still the app's job (Task 10); the engine resumes on the grid by itself once ticks resume.

## Fix round 1

Commit: 72d9f82 fix(jam): lookahead-safe decisions, single tihai, timeline drone, review fixes

### Changes

1. Lookahead-safe decisions (`src/modes/jam.ts`).
   Grid lines before `now + LOOKAHEAD_S` are already committed to Web Audio, so these decisions now wait for the first boundary strictly after that time: intensity (vibhag), spread (Sam), stop (beat), resume (backing at Sam), tihai (Sam), and starting the backing (Sam).
   Stop blocks strikes at once and mutes rhythm, melody and drone at that first uncommitted beat, so the committed beat plays whole.
   Resume brings the drone back at once and the backing at the first uncommitted Sam, so that Sam's accented Dha plays.
2. Single tihai: a tihai intent is ignored while one is pending (its Sam is after now). The list of tihai spans is now a single span.
3. Drone follows a timeline (`src/engine/audioEngine.ts`): `setLayer("drone", on, at)` replaces the planned transitions at or after `at` and keeps them in a plan. They go to the voice only when they fall within the lookahead, as time-ordered start/stop transitions. A transition that would not change the state is skipped. Once a start or stop is handed to the voice it is committed, as with strokes. A second start never happens while a source plays.
4. Drone on presence (per the ruling): the drone starts when the person appears. That is a `presence true` intent, or the first nod or strike, because the gesture detector starts as "present" and only reports changes. The drone keeps playing alone while the backing is off. `presence false`, which the detector already debounces by 2 s (`absenceMs`), fades rhythm and melody at once and leaves the drone. `presence true` brings the backing back at the next uncommitted Sam. Stop mutes everything including the drone.
5. `NoteBus.flush` drops events more than 250 ms late. Pending events are capped at 1024, and the oldest are dropped first. A `size` getter was added for the test.
6. Tihai strokes and theka beats require both backing-active and present, so no strokes or backing note events occur while the person is away.
7. `logOnce` is now per engine instance.
8. Tests: new `tests/unit/noteEvents.test.ts` covers ordering of out-of-order `emitAt`, unsubscribe, clear, the 250 ms stale drop and the bounded pending queue. A new JamMode test checks that `stop()` ends queued beats and tihais, fades every layer and stops the drone.

The test fake mixer now models `cancelScheduledValues`. Layer assertions read the gain in effect at a time (`gain(layer, t)`) instead of the raw call list. The fake drone records start/stop.

### TDD evidence

RED after writing the new tests:

```
   × events more than 250 ms late are dropped, not burst out after a stall
   × pending events stay bounded when nobody flushes
   × losing the player fades to the drone alone, and the backing returns at Sam
   × the drone starts when the person appears, before any nod or strike
   × stop mutes everything at the first uncommitted beat and resume brings the drone straight back
   × a change applied sooner does not cancel a stop already planned, and drone sources never overlap
   × an intensity change 0.05 s before a vibhag boundary applies at the next vibhag
   × a resume 0.05 s before Sam waits for the following Sam and keeps it accented
   × a stop 0.05 s before a beat lets that beat play and mutes at the one after
   × a spread 0.05 s before Sam brings the melody in at the following Sam
   × a second tihai while one is pending is ignored, so each Dha plays once
   × no tihai strokes or backing notes sound while the person is away
   × JamMode.stop ends queued beats and tihais and fades every layer
      Tests  13 failed | 18 passed (31)
```

After implementing, 4 failures remained, all mistakes in my own tests:
- The NoteBus ordering test flushed events 0.6 s late, which the new 250 ms rule drops.
- `99.99` float drift.
- Resume was called before the fake clock reached 20.1.
- The sparse level's beat 28 is "Ta" (na only).

I fixed those tests; the code was unchanged. GREEN: `Tests  31 passed (31)`.

Reviewer race scenarios (`race.test.ts`, run as-is) now log:
- Intensity at 19.95 s: the full theka vibhag plays at 20 s, and sparse starts at 24 s.
- Resume at 31.95 s: nothing before 48 s.
- Double tihai: each Dha plays once.
- Tihai at exactly 2 beats: lands on 16 s. A tihai asked for at 16 s lands on 32 s.
- Intensity 1 to 3 at 27.95 s: waits for 32 s. The 27.5 s control applies at 28 s.

Each of these scenarios is now an assertion in `tests/unit/jam.test.ts`.

Final gate:

```
npm test              Test Files  26 passed (26)   Tests  290 passed (290)
npx eslint src tests  (clean)
npm run build         ✓ built in 243ms
```

### Notes

- The drone also starts on the first nod or strike, not only on `presence true`, because the detector never emits `presence true` for a person who is there from the start. Without this the drone would never start in the common case.
- An intent's `now` is expected to be `ctx.currentTime`. Drone transitions planned for less than 0.1 s ahead are handed to the voice at once; later ones are handed over on the tick that brings them inside the lookahead.

## Fix round 2

Commit: bfea1db fix(jam): clamp drone plan after handed transitions, beat-aligned presence, pre-Sam fade-in

### Changes

- A (`src/engine/audioEngine.ts`): the engine remembers the time of the last drone transition handed to the voice (`droneHandedAt`).
  New plan entries are clamped to at least that time, so a resume inside the lookahead of a committed stop starts the drone at the stop time (19 s), never before it.
- B (`src/modes/jam.ts`): `presence false` now applies at the first uncommitted beat (`nextBeat(now + LOOKAHEAD_S)`), so a committed beat is heard whole and its note events stay consistent with the audio.
- C (`src/engine/audioEngine.ts`): every fade-in starts 0.1 s (`FADE_IN_LEAD_S`) before its time, clamped to now, so the Sam stroke sounds at full level on resume, backing start and presence return.
  Fade-outs are unchanged (they start on the boundary).

### TDD evidence

RED with the three new tests:

```
   × a resume inside the lookahead of a committed stop starts the drone only after that stop
   × losing the player 0.05 s before a beat lets that committed beat play and mutes at the next
   × fade-ins start 0.1 s before Sam so the Sam stroke sounds at full level
      Tests  3 failed | 26 passed (29)
```

After implementing, 8 existing assertions failed as expected.
They probed gain at X.9 s, which now lies inside the intended fade-in lead, or assumed presence false mutes at once.
I moved those probes to X.85 s / the next beat (expected behavior change, no code change).
My new note-bus check also flushed 3 s late, which the 250 ms stale rule drops; it now flushes at 20 s.
GREEN: `Tests  29 passed (29)` in `tests/unit/jam.test.ts`.

Reviewer probes (`race2.test.ts`):

```
RESUME_IN_LOOKAHEAD drone [["start",1],["stop",19],["start",19]]
JAMSTOP [["start",1],["stop",5]]
PRESENCE_FALSE played [[20,"na"],[20,"ge"]], rhythm gains [1@0.9, 1@15.9, 0@21]
```

Final gate:

```
npm test              Test Files  26 passed (26)   Tests  293 passed (293)
npx eslint src tests  (clean)
npm run build         ✓ built in 250ms
```

### Notes

- For the resume-in-lookahead case the drone bus gain stays at 1 (the resume's fade-in replaces the planned fade-out), while the tanpura source itself stops at 19 s with its own release and a fresh source starts at 19 s.
