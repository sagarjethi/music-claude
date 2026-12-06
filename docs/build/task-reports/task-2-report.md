# Task 2 report: Tala math and scheduler

Built src/engine/tala.ts (TALAS, sixteenthDur, posAt, nextSixteenthTime, nextVibhagTime, nextSamTime) and src/engine/scheduler.ts (Scheduler, 25 ms interval, 100 ms lookahead, 50 ms stale drop, time-ordered queue).
Tests: tests/unit/tala.test.ts, tests/unit/scheduler.test.ts (brief tests verbatim plus tala definitions, ordering, start/stop with fake timers).

RED: `npx vitest run tests/unit/tala.test.ts tests/unit/scheduler.test.ts` failed, modules missing (2 files failed, no tests).
GREEN: `npm test` 4 files / 12 tests passed; `npm run lint` and `npm run build` clean.

Notes: grid math uses a 1e-9 epsilon so exact grid times map to that grid line; "next" functions are strictly after t; t before startTime clamps to index 0 (next* returns startTime).
No co-author line added (per rules).

## Fix report: invalid bpm guard

sixteenthDur now throws RangeError("bpm must be a finite number > 0") for NaN, Infinity, 0 or negative bpm.
posAt and all next* functions call sixteenthDur before any loop, so this one guard covers them and the infinite loop is gone.
New tests: invalid bpm throws on every function; time exactly on Sam returns the following Sam; t < startTime returns startTime; teentaal nextVibhagTime from t=1 at 60 bpm is 4.
npm test, lint, build all clean. Commit: fix(engine): guard tala math against invalid bpm.
