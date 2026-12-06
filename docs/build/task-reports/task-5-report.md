# Task 5 report: Gestures to intent events

Status: DONE_WITH_CONCERNS
Commit: d88821c feat(gestures): intent detection from body frames (branch feat/airtaal, not pushed)

## What was built

- `src/gestures/intents.ts`: `Hand` and the `Intent` union exactly as in the brief; `t` is BodyFrame.t (ms).
- `src/gestures/config.ts`: `GestureConfig` + `DEFAULT_GESTURE_CONFIG` holding every threshold (brief values verbatim, plus the rulings: strike end ratio 0.3, full-strength speed 4, open > 0.5, resume open > 0.7 held 300 ms, filter dCutoff 1.0).
- `src/gestures/oneEuro.ts`: scalar `OneEuroFilter` (time in seconds, ignores non-increasing timestamps, `reset()`).
- `src/gestures/detectors.ts`: `GestureEngine` with `update(f): Intent[]`.
  Every used point (wrists, shoulders, hips, nose, ears) is one-euro filtered before detection; a filter resets when its point goes missing, so a wrist reappearing elsewhere is never read as a strike.
  - strike: downward speed on the filtered wrist >= 1.6/s arms it; emitted when speed falls below 30% of peak, at the filtered wrist position; strength = peak/4 clamped; open = hand.open > 0.5; 120 ms per-hand cooldown.
  - intensity: mean wrist y vs hips / mid-torso / shoulders, 0.05 hysteresis, emitted on change (the first level is emitted once).
  - spread: wrist distance > 2.2 x shoulder width, emitted on change.
  - presence: false once after 2000 ms without a person (from the last present frame), true once on return.
  - stop: both hands open < 0.3 (fist) held 1000 ms, once; resume: after a stop, both open > 0.7 held 300 ms, once.
  - tihai: either hand pinch < 0.25 held 300 ms, once per hold.
  - nod: zigzag on head pitch (nose y minus ear-line y): a dip and return each >= 0.015, with dip-start to return within 250-900 ms.
  - tilt: ear-line roll > 12 degrees held 400 ms, once per hold; dir 1 = toward the user's right (screen right).
- `tests/unit/detectors.test.ts`: 21 tests at the `GestureEngine.update` seam, synthetic sequences plus the Task 4 fixtures.

## TDD evidence

Slice 1 (strikes), RED:
```
npx vitest run --project unit tests/unit/detectors.test.ts
Error: Failed to resolve import "../../src/gestures/detectors" ...  Test Files 1 failed (1)  Tests no tests
```
GREEN: `Test Files 1 passed (1)  Tests 6 passed (6)`

Slice 2 (intensity, spread, presence, stop/resume, tihai, nod, tilt, idle fixture), RED against the strike-only engine:
```
Tests  10 failed | 11 passed (21)
```
(the 11 passing are the 6 strike tests and the negative "does not fire" tests, which pass trivially before implementation.)
GREEN after implementation: one failure was my own wrong expectation (absence timed from 2500 ms instead of 2 s after the last present frame at 466.7 ms); test bound corrected, then:
```
npm test        -> Test Files 17 passed (17)  Tests 118 passed (118)
npx eslint src tests -> clean
npm run build   -> built, no warnings
```

Cooldown test is meaningful: the same two-sweeps-80-ms-apart motion yields 2 strikes with `strikeCooldownMs: 0` (asserted) and 1 with the default.
Fixtures: strike-right.json yields exactly one strike, hand "r", at y ~0.72; idle.json yields no intents except the initial intensity level.

## Files changed

- src/gestures/oneEuro.ts, src/gestures/intents.ts, src/gestures/detectors.ts, src/gestures/config.ts (new)
- tests/unit/detectors.test.ts (new)

## Self-review findings

- Removed an unused constant flagged by lint/tsc.
- Duplicate or out-of-order timestamps are ignored by the engine (no divide by zero).
- Missing points reset filters and per-detector state; no NaN paths.

## Concerns (decisions the controller should confirm)

1. One-euro units. Taken literally on 0-1 coordinates, beta 0.02 barely moves the cutoff from 1 Hz: the strike-right fixture (raw peak ~3.5/s) filters to a peak of 1.08/s, below the 1.6/s threshold, so no strike could ever fire, with ~150 ms lag. One-euro beta is conventionally tuned in pixels, so the filter runs in a 1000-units-per-screen reference space (`filterUnitsPerScreen: 1000` in config); minCutoff 1.0 / beta 0.02 / dCutoff 1.0 are kept verbatim. Filtered peak is then 2.75/s, strike fires ~50 ms after the hand stops, end position 0.718 vs raw 0.72. All detection thresholds remain in normalized screen units/s as ruled.
2. Fist threshold not specified: chose open < 0.3 (`fistOpenMax`). A pinch also requires open >= 0.3 so making a fist does not trigger a tihai.
3. Spread has no hysteresis (none specified); a wrist hovering right at 2.2x shoulder width could toggle spread on/off.
4. Nod "period" interpreted as time from the start of the dip to the head coming back up by the minimum amplitude.
5. Intensity emits its first level once when shoulders, hips and a wrist are first seen; consumers should treat that as the initial state.

## Fix round 1

Commit: 30d50d6 fix(gestures): glitch-proof strikes, spread and intensity hysteresis, review fixes (not pushed; staged only src/gestures/config.ts, src/gestures/detectors.ts, src/tracking/bodyFrame.ts, tests/unit/detectors.test.ts).

Changes:
1. Strikes: armed only after `strikeMinFastFrames` (2) consecutive filtered frames above 1.6/s, and emitted only if net downward travel from the wrist position before the first fast frame to the strike frame is >= `strikeMinTravel` (0.06).
2. Spread hysteresis: on > 2.2x, off < 2.0x shoulder width (`spreadOffRatio`).
3. Intensity: a dropped wrist keeps its last filtered position for `wristGraceMs` (500), then the present wrist is used alone.
4. Tilt: roll uses atan2(dy, abs(dx)); skipped when ear distance < `tiltMinEarDistance` (0.02).
5. On presence false, spread is reset and `spread off` emitted if it was on (after the presence event).
6. Docs: BodyFrame.t is milliseconds (one doc line in src/tracking/bodyFrame.ts); filterUnitsPerScreen ruling documented in config.ts; shared pinch hold and first-intensity emission documented in detectors.ts.

TDD evidence:
- RED: 10 new tests added, `Tests 9 failed | 22 passed (31)` (the long-dropout fallback test passed already, as it should).
- After implementation, one failure was a test artifact (the dropout pattern dropped frames 0-2, and mean wrist y 0.5 sat inside the hysteresis band of mid-torso); the pattern now drops frames 7-9 of every 10 with right wrist y 0.15.
- GREEN: `npm test` -> 128 passed; `npx eslint src tests` clean; `npm run build` clean.
- Guard check: temporarily setting strikeMinFastFrames 1, strikeMinTravel 0, spreadOffRatio 2.2, wristGraceMs 0 makes 7 of the new tests fail (all outlier, glitch, spread-hover and dropout tests); restored, 31/31 pass.
- strike-right fixture still yields exactly one right-hand strike; idle still yields only the initial intensity.

Concerns: none new. Note the working tree has other sessions' unstaged edits (.gitignore, vercel.json, vite.config.ts, .claude/), left untouched.

## Fix round 2 (NEEDS_CONTEXT, not committed)

Implemented in the working tree (uncommitted: src/gestures/config.ts, src/gestures/detectors.ts, tests/unit/detectors.test.ts):
- strikeMinFastFrames removed; one filtered frame >= strikeMinSpeed arms.
- Net travel (>= 0.06) measured on the RAW wrist, from where the raw wrist began its current descent (its last local high point) to the end frame. Measuring from the arming frame instead failed the cooldown test: filter lag means arming happens when the raw wrist is already most of the way down (0.61 of 0.65, travel 0.04).
- Confirm-then-emit: the candidate is checked on the next frame with a wrist and dropped if the raw wrist came back up by more than strikeMaxReturnRatio (0.5) of its travel. If the wrist stays missing (motion blur), it is emitted once strikeConfirmMs (60) has passed. It is emitted with the original end position and time. A strict "drop after 60 ms" would reject every strike at 15 fps (66 ms frame gap).
- Cooldown 120 ms is checked at candidate time; lastStrikeT is set on emission.
- New tests: phase sweeps (10 offsets) for 0.15/100, 0.20/100, 0.25/120, 0.30/33 at 30/24/20 fps and 0.20/100 at 15 fps; end position/time; two-frame snap-back outliers (0.12/0.2/0.3) dropped by confirmation.

Result: 141/143 pass. The round 1 outlier, jitter and glitch tests still give 0 strikes, and strike-right still gives exactly 1. Two required cases cannot pass with strikeMinSpeed 1.6:
- 20 fps, 0.15 in 100 ms: 7/10. At phase 0 the samples land at 0, 50 and 100 ms, so the largest raw frame-to-frame speed is 1.50/s. No frame-difference estimator, filtered or raw, can reach 1.6 there; the 2.36/s true peak falls between samples. Phases 8 and 9 (raw 1.89 and 1.72) miss because the filtered speed lags the raw one.
- 15 fps, 0.20 in 100 ms: 9/10. Phase 7 has a raw peak of 1.66/s, and the filtered peak is below 1.6.

Options measured (scratch copies, full detectors suite of 46 tests):
- A. Arm on max(filtered, raw frame speed) >= 1.6: 15 fps 10/10, 20 fps 0.15/100 9/10 (phase 0 is impossible), and the glitch test fails (phantom strikes from raw glitches). Not viable.
- B. Keep filtered arming and lower strikeMinSpeed: 1.4 -> 46/46 pass, including all outlier/jitter/glitch tests (travel + confirmation now do the outlier rejection); 1.3 -> 46/46; 1.2 -> the glitch test fails. Recommended: 1.4.
- C. Keep 1.6 and relax the two required cases (20 fps 0.15/100 is below the speed definition at that sampling rate).

Scripts: /private/tmp/claude-501/s/258299569870/scratchpad/sweep_r2.ts (per-phase registration and max raw frame speed), /private/tmp/claude-501/s/258299569870/scratchpad/r2alt/ (option experiments).

### Fix round 2 resolution

Ruling: option B. strikeMinSpeed set to 1.4 and documented in config.ts. Both deviations were accepted: travel is measured from where the raw wrist started going down, and the confirm window applies only to frames with the wrist missing.
Commit: af0dfdc fix(gestures): frame-rate independent strike confirmation (local only, not pushed; staged only src/gestures/config.ts, src/gestures/detectors.ts, tests/unit/detectors.test.ts).
Verification: `npm test` -> 143 passed (all required phase sweeps at 10/10, outlier/jitter/glitch tests 0 strikes, strike-right exactly 1); `npx eslint src tests` clean; `npm run build` clean.

## Fix round 3

Commit: b8df65a fix(gestures): median-filtered strike detection robust to glitches and rhythm (local only, not pushed; staged only src/gestures/config.ts, src/gestures/detectors.ts, tests/unit/detectors.test.ts).

### Design (and why it departs from the suggested "median before the strike logic")

I tried the suggested approach first: a 3-sample median of raw y feeding the strike speed and travel.
It fails the rhythm requirement by construction.
At 30 fps a 5/s stroke has 6 samples and its bottom lasts one frame, so the median halves the waveform (filtered speed peaks at 1.3/s, below 1.4) and rhythm scored 1/15.
At 20 fps (4 samples per stroke: .35 .45 .55 .45) the 3-sample median is a constant 0.45, so the motion disappears entirely.
A one-frame rhythmic top is also indistinguishable, sample by sample, from a one-frame upward glitch.
So the median is used only where a glitch does damage, the descent anchor, and context separates rhythm from glitches.

Strike pipeline (all thresholds in GestureConfig, all frame-rate independent):
1. Arm: one-euro filtered wrist speed >= strikeMinSpeed 1.4 (unchanged).
2. Start (anchor): the highest 5-sample median of raw y within strikeStartWindowMs (60 ms) before arming. One- and two-frame upward glitches cannot become the anchor (a two-frame up-glitch was the main 5% +/-0.10 phantom source; a 3-sample median anchor still let it through, verified by mutation). Exception: within strikeRhythmMs (500 ms) of this hand's last strike, the raw local high is the anchor, because mid-rhythm a one-frame top is real motion.
3. End: filtered speed below strikeEndRatio (0.3) of its peak; the strike keeps the end frame's t and position. If the wrist is lost while armed (motion blur at the bottom), the last frame that had the wrist is the end frame (the reviewer's E6/M showed such strikes were silently lost).
4. Travel: end-frame raw y minus the anchor, minus the downward drift the 5-sample median already had over strikeDriftWindowMs (300 ms) before the anchor, must be >= strikeMinTravel. A one-frame down spike has already returned on the end frame (the frame after the filtered peak).
5. Confirmation (replaces "return > 50% of travel"): only for one-jump descents, where one raw frame-to-frame jump carries >= strikeJumpRatio (0.7) of the descent. The next frame with a wrist must still be more than strikeSnapBackTolerance (0.02) below the anchor; a two-frame outlier snapping back fails. Real motion spreads its descent over frames, so a natural rebound between rhythmic strikes is never checked; a one-jump strike at 15 fps stays down. If the wrist stays missing, it is emitted after strikeConfirmMs (60 ms).
6. Cooldown 120 ms, unchanged.

Value changes, with evidence:
- strikeMinTravel 0.06 -> 0.08: +/-0.03 jitter alone spans 0.06, so slow lowering with that jitter produced 0.06-0.10 apparent jumps. All genuine strikes tested travel >= 0.15; 20 fps rhythm travels 0.10. At 0.07, 2% glitches gave 1 phantom in 180 runs.
- strikeStartWindowMs 60, strikeDriftWindowMs 300: sweep over 150/200/300/400 ms drift windows; 300 is the shortest with 0 slow-lowering phantoms over 600 runs.
- strikeJumpRatio 0.7: every value in 0.6-0.8 passes everything; 0.5 breaks 20 fps rhythm (0/12); 0.7 is mid-range.
- Removed during self-review: an end-frame stay-down check (redundant: its mutation survived and margins were identical without it) and an end-frame 3-sample median for travel (identical metrics with raw end y).

### TDD evidence

- RED (against af0dfdc): rhythm 5/s fails (0/15), 2% +/-0.08 glitch fails (9 and 7 phantoms at 30/20 fps), 5% +/-0.10 fails, slow lowering fails. Later added RED: cosine slow lowering (2 phantoms) and wrist lost on arrival (no strike).
- GREEN: `npm test` -> 22 files, 228 tests passed (including other sessions' untracked looper/tempo/accompanist tests, which pass); `npx eslint src tests` clean; `npm run build` clean.

New or changed permanent tests in tests/unit/detectors.test.ts (deterministic seeds):
- Genuine phase sweeps (E1): 0.15/100, 0.20/100, 0.25/120, 0.30/33 at 30/24/20 fps and 0.20/100 at 15 fps, all 10/10.
- Rhythm 5/s (0.2 down in 100 ms, up in 100 ms): 15/15 at 30 fps (>= 14 required), 12/12 at 20 fps (>= 11 required).
  Correction (fix round 4): these counts hold only at sampling phase 0; over 20 phases that commit scored 300/300 at 30 fps, 152/300 at 24 fps and 109/300 at 20 fps.
- 2% +/-0.08 glitches over 20 seeds at 30, 20 and 15 fps: 0 each. 5% +/-0.10 over 10 seeds: 0 (<= 1 required).
- Slow 0.3/1 s lowering with +/-0.03 jitter, linear and cosine, 20 runs each: 0.
- Exact t: the strike's t equals the timestamp of the frame before the one it is emitted on (the end frame), replacing the loose `<= 700` bound.
- Missing wrist: lost right after the end frame -> emitted 60-93 ms later with the end frame's t; returns still down within the window -> emitted; one-jump teleport lost and back at rest -> dropped; wrist lost the moment the hand arrives (40/100/200 ms) -> one strike stamped with the last frame that had the wrist.
- Round 1 outlier/jitter/glitch tests still 0; strike-right fixture exactly 1; idle only the initial intensity.

Mutation check (/private/tmp/claude-501/s/258299569870/scratchpad/mutate_r3.py; the reviewer's mutate.sh was not in the scratchpad, so M1/M6 were reconstructed from the description), all KILLED:
M1 emit with confirm-frame t; M6a drop when wrist missing; M6b emit at once when missing; M6c never time out; no snap-back confirmation; no rhythm anchor; raw anchor always; no drift subtraction; no end on wrist loss; 3-sample median anchor; no cooldown.

Larger-sample margins (/private/tmp/claude-501/s/258299569870/scratchpad/margin_r3.ts, plus the reviewer's zz_exp/zz_exp2 run against this code):
- Slow lowering 100 runs x {linear, cosine} x {30, 20, 15 fps}: 0 everywhere.
- 2% +/-0.08: 0 in 180 runs (60 seeds x 3 fps); reviewer's G (100 seeds at 30 fps): 1 strike on 1 seed (was 36/100).
- 5% +/-0.10: 3 over 50 seeds at 30 fps (about 0.6 per 10 seeds); reviewer's E3/E4 10x20 s: 0 at 30/20/15 fps, except 2 (30 fps) and 1 (20 fps) when +/-0.03 jitter is added on top.
- Genuine with +/-0.01 jitter (E1b, not required): 30 fps 50/50; 20 fps 0.15/100 45/50, 0.20 50/50; 15 fps 0.15/100 33/50, 0.20 48/50.
- Other rhythms (not required): 4/s 0.2 at 30 and 20 fps 12/12; 30 fps 0.15 at 5/s 15/15; 20 fps 0.15 at 5/s (80/120 ms) 0/15. At 20 fps with 4 samples per stroke, a 0.15 stroke measures below 0.08 travel; the threshold needed against slow-lowering jitter wins here.
- Three-frame (100 ms) down-and-back outliers register as strikes; at 30 fps that is the same signal as a real 100 ms tap.

Concerns: 20 fps rhythm with small (0.15) strokes is not registered (see above); a rare double glitch can still slip through (1 in 100 seeds at 2%).

## Fix round 4

Commit: 06c47a2 fix(gestures): frame-rate robust strike detection with rhythm re-acquisition (local only, not pushed; staged only src/gestures/config.ts, src/gestures/detectors.ts, tests/unit/detectors.test.ts, tests/unit/strikeSignals.ts).
New owner for this round; the strike detector was restructured, not patched.
src/gestures: 165 lines added, 180 removed.
The Intent type and the GestureEngine API are unchanged.

### Design

The strike detector is now one small class per hand, `HandStrikes` in src/gestures/detectors.ts, working on the raw wrist.
The one-euro filter still feeds intensity, spread, nod and tilt, but no longer strikes: any smoothing strong enough to hide jitter also erases a 5 per second rhythm at 20 fps, where a stroke is 4 samples.
The filtered speed, the 5-sample median anchor, the 60 ms start-window search, the jump ratio and the snap-back tolerance are all gone (finding 3).

The idea: motion is measured in screen units and seconds, outliers are counted in frames.
A tracking outlier lasts a frame or two at any frame rate, so "how many frames back this up" is the frame-rate independent test for it.

1. Descent: starts on a raw frame-to-frame step of strikeMinSpeed (1.4/s) or more, ends when the step speed falls below strikeEndRatio (0.3) of its peak.
   The end frame gives the strike its time and its (raw) position.
2. Top evidence: `need` consecutive frames at least strikeMinTravel (0.08) above the end frame.
   The lower part of the descent is skipped to reach them.
   An upward outlier of fewer frames cannot be the top.
3. Drift: a frame that is older must be higher still, by drift x age, where drift is the wrist's own downward speed over strikeDriftWindowMs (300 ms) before the descent (never negative).
   This is what rejects a slow lowering plus jitter.
4. Bottom evidence: `need` frames, from the descent on, more than half of strikeMinTravel below the lowest of the top frames.
   A downward outlier of fewer frames comes back first and is dropped.
   One frame fewer is enough when the descent took more than one step, because the wrist was seen on its way down.
5. `need` is 3, so outliers of one or two frames never strike.
   It is 2 once a rhythm is established: the two descents before this one had 2-frame evidence and each followed within strikeRhythmMs (500 ms).
   The rhythm is read off the descents and not off the emitted strikes, which is what fixes the lock-out (findings 1 and 2): a missed stroke or a dropout no longer ends it.
6. Lost wrist: a gap shorter than strikeConfirmMs (60 ms) is a dropped frame.
   After that an open descent ends at the last frame that had the wrist and strikes on its top evidence alone (motion blur at the bottom), and the history is cleared so a wrist reappearing elsewhere is never motion.
7. Cooldown 120 ms, unchanged.

State per hand, and why each field exists:
- `hist`: raw samples, 300 ms of them while idle and everything since then while a descent is open. Evidence and drift are read from it.
- `descent`: the one open descent (`from`, `end` once it has ended, `peak` for strength, `drift`).
- `pulses`: end times of the last two descents with 2-frame evidence. This is the rhythm.
- `lastStrikeT`: the cooldown.

Config: removed strikeStartWindowMs, strikeJumpRatio and strikeSnapBackTolerance.
strikeMinSpeed and strikeFullSpeed now apply to the raw frame-to-frame speed; strikeConfirmMs is the time after which a missing wrist is lost.
No value was changed.

Emission latency: one frame after the end frame for a descent of two or more steps, up to two frames for a single jump (it needs three frames at the bottom).
The strike's `t` is always the end frame.

### Why each part is there (ablation, 20 phases or 100 seeds each)

- No step credit (point 4, last line): 24 fps rhythm 223/300 and three 20 fps phases at 0.
- No drift: slow cosine lowering 14/200 phantoms (budget 1/50).
- No rhythm: 20 fps rhythm 5/300.
- Rhythm after one earlier descent in place of two: 5 percent glitches 1.0 per 10 seeds, on the limit (0.5 with two).
- Bottom threshold of the full travel in place of half: 20 fps rhythm 195/300 with phases at 0; a quarter: fine on the required numbers but 7.2 phantoms per 10 seeds at +/-0.03 jitter.
- Start frame not skippable when it is not high enough: 0.15 in 150 ms at 30 fps 17/20 (20/20 with).
- Config sensitivity: drift window 200-400 ms equal (150 ms loses genuine 0.15 strikes at 20 fps); rhythm window 350-500 ms equal; min travel 0.06 gives 2-3 percent slow-lowering phantoms and 0.10 locks out three 20 fps phases; min speed 1.6 loses 1/20 of 0.15-in-100 ms at 20 fps.

Tried and dropped: back-dating the start of the descent to where the raw wrist began to go down (jitter made rest frames count as part of the descent: 6.1 phantoms per 10 seeds), a least-squares drift (a previous strike's dwell in the window reads as drift), and a second top window before the descent (single bounce taps at 20 fps 5/20 -> 10/20, no change in any required number, not worth the extra loop).

### Acceptance numbers (measured on 06c47a2)

Rhythm, 5/s, 0.2 travel, 100 ms down / 100 ms up, 20 phases x 15 strokes:
- 30 fps 300/300 (floor 295).
- 24 fps 282/300 (floor 240), per phase 13-15.
- 20 fps 265/300 (floor 180), per phase 13-14.
- No lock-out: over 100 phases the worst phase is 15/15 at 30 fps, 13/15 at 24 and 25 fps, 13/15 at 20 fps.
  A 20-phase sweep was not enough to see this: an earlier version of this round passed it and still had one phase in 100 with a single strike (a mid-descent frame 0.079 above the end, neither "high" nor "down"); that is why the lock-on test sweeps 100 phases.
- At 20-24 fps the misses are the first one or two strokes while the rhythm is being established.

Lock-out, wrist lost 2000-2600 ms, 10 phases:
- 30 fps 5/s: first strike after the gap is on stroke 1 at nine phases and on stroke 2 at one (the wrist comes back mid-descent); strikes between 3 s and 6 s 150/150.
- 24 fps 4/s (100 down, 150 up): 120/120 between 3 s and 6 s (floor 45/60, tested as 90/120).
- Not required: 24 fps 5/s 147/150, 20 fps 5/s 146/150, 20 fps 4/s 112/120.

Phantoms (20 s, both wrists, +/-0.01 jitter):
- 2 percent +/-0.08, 100 seeds: 0 at 30 fps, 0 at 20 fps, 0 at 15 fps.
- 5 percent +/-0.10, 100 seeds at 30 fps: 5 strikes, 0.5 per 10 seeds (budget 1.0).
- Six more seed families of 100: 2 percent at 30 fps 0, 1, 0, 0, 0, 0; 5 percent 5, 6, 5, 1, 5, 3.
- Every phantom found is one of three patterns: three glitched frames in a row down, three in a row up (both are three-frame outliers, which at 30 fps is the same signal as a real 100 ms tap), or up, clean, down, down.
- Slow 0.3 lowering over 1 s with +/-0.03 jitter at 30 fps: linear 0/200, cosine 0/200 (budget 1/50), and the same 0/200 in six more seed families.

Genuine single strikes, 20 phases: 0.15/100, 0.20/100, 0.25/120 and 0.30/33 at 30, 24 and 20 fps all 20/20; 0.20/100 at 15 fps 20/20.
All existing genuine-strike sweeps, exact-t, missing-wrist, cooldown, outlier and strike-right tests pass unchanged.

The reviewer's own harnesses (r4zz/zz_v, zz_f, zz_h, their generator) against this commit: G 2 percent 0/100 seeds, 5 percent 3/100 seeds; slow 0.3/1 s 0/50 in all four variants; J rhythm 30 fps 300/300, 24 fps 282/300, 20 fps 265/300.
Faster lowerings that are not required also improved against b8df65a (0.4 in 700 ms cosine, +/-0.03: 13/50, was 40/50).

### Tests

tests/unit/strikeSignals.ts (new helper): signal builders and a seeded generator.
The generator runs the seed through a splitmix32 scramble, so neighbouring seeds give unrelated streams; a test checks that (1000 consecutive seeds, mean first value 1/2, mean neighbour distance 1/3, all distinct).

New or changed permanent tests in tests/unit/detectors.test.ts (67 tests, all deterministic):
- Rhythm floors at 30, 24 and 20 fps over 20 phases (295, 240, 180 of 300), never more than one strike per stroke.
- Lock-on at every one of 100 phases at 20 fps (at least 12 of 15).
- Dropout: 30 fps 5/s resumes within two strokes and then registers 15 of 15, at 10 phases; 24 fps 4/s at least 90/120 after the gap.
- Phantom budgets: 2 percent over 100 seeds at 30, 20 and 15 fps equal 0; 5 percent over 100 seeds at most 10.
- Slow lowering, 50 runs each linear and cosine, at most 1 (now after 2 s of rest, so the drift window matters).
- Two two-frame outliers 200 ms apart do not strike; a third does (the documented cost of following a 20 fps rhythm).
- The strike ends where the hand slows even if it keeps sinking; a strike that starts with a slow step registers at every phase; a one-frame descent whose wrist stays lost is emitted.
- Replaced: the phase-0-only rhythm test (finding 1) and the multiplicative generator in the robustness tests.

Mutation check (/private/tmp/claude-501/s/258299569870/scratchpad/r5/mut.sh), 19 mutants, all KILLED:
no step credit, no drift, no rhythm, rhythm after one descent, 2-frame evidence always, any frame below the top counts as down, full-travel down threshold, highest top frame as reference, no cooldown, lost wrist drops the strike, lost wrist keeps history, start frame not skippable, lost at once (no 60 ms), rhythm from emitted strikes only, emit with the current frame's time, end only when the wrist stops, lost needs bottom evidence, any downward step starts a descent, history never trimmed, top frames need not be high.

### Commands and output

```
npm test             -> Test Files 22 passed (22), Tests 238 passed (238)
npx eslint src tests -> clean (no output)
npm run build        -> built in 337 ms; only the existing chunk-size warning for the demo's fx3d bundle (not my file)
```
Experiment harness (scratch): /private/tmp/claude-501/s/258299569870/scratchpad/r5 (x.sh for the tables above, abl.sh for ablations, mut.sh for mutations).

### Concerns

1. 20 fps, 5/s, small strokes (0.15 travel): 26 of 100 phases still lock out (0 or 1 of 15).
   A 0.15 stroke sampled 4 times per cycle measures under 0.08 of travel at those phases, as round 3 already reported; lowering the travel threshold brings back the slow-lowering phantoms.
   20 fps with an 80 ms descent locks out at 4 of 100 phases (1 of 100 with strikeEndRatio 0.2, which I did not change because 0.3 is a ruling and meets every required number).
2. A single tap with an immediate bounce is 20/20 at 30 fps but 15/20 at 24 fps and 5/20 at 20 fps (not required): alone it is a two-frame excursion, the same signal as the two-frame outliers the tests require to be dropped.
3. Three glitched frames in a row still strike, by definition; with the up, clean, down, down pattern that is the whole remaining 5 percent phantom rate, and the one 2 percent phantom seen in 700 seed-runs was three down in a row.
   So "0 over 100 fresh seeds" at 2 percent holds for the committed seeds and for six of seven families tried, not for every possible family.
4. Strike `at` is now the raw wrist on the end frame, not the one-euro filtered one, and strength comes from the raw step speed (a little higher than the filtered speed for the same motion).
   The brief asks for one-euro filtering before detectors; strikes are the deliberate exception, documented in config.ts and detectors.ts.
5. A one-frame descent followed by the wrist staying lost is emitted without bottom evidence, so a single downward glitch immediately followed by a tracking loss would be a phantom.

