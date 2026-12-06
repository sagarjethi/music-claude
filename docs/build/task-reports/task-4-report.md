# Task 4 report: Camera and tracking

Status: DONE_WITH_CONCERNS
Commit: cf52ba1 feat(tracking): camera, pose+hand tracker, replay tracker (base 0ea5506)

## What was built

- `src/tracking/bodyFrame.ts`: `Vec2`, `HandFrame`, `BodyFrame` exactly as the brief specifies, plus `toBodyFrame(t, pose, hands)`.
  - Mirrors x (`x -> 1 - x`) so the user's right hand is on screen right.
  - Pose landmarks with visibility < 0.5 count as missing; `head`, `shoulders` and `hips` are set only when all of their points are visible, so a missing hip leaves `hips` undefined (no NaN).
  - Handedness: MediaPipe "Left" maps to `hands.r`, "Right" to `hands.l`. When two hands share a label the higher score wins.
  - `open`: per finger (index to pinky) wrist-to-tip over wrist-to-MCP ratio, mapped 1.0 -> 0 and 1.8 -> 1, clamped, averaged.
  - `pinch`: thumb tip to index tip distance over palm size (wrist to middle MCP).
  - Wrists come from the pose; when a pose wrist is missing, the hand's wrist landmark fills in.
  - `present` is true when a pose or any hand was detected.
- `src/tracking/tracker.ts`: `Tracker` interface, `createMediaPipeTracker()` and `FpsGovernor`.
  - It lazy-loads `@mediapipe/tasks-vision` through a dynamic import, so the bundle is split. It uses wasm `/mediapipe/wasm`, `pose_landmarker_lite.task` and `hand_landmarker.task`, the GPU delegate, VIDEO mode, 1 pose and 2 hands.
  - It falls back to the CPU delegate if GPU creation fails. Models load once per page.
  - The loop uses `video.requestVideoFrameCallback` when available, else `requestAnimationFrame`.
  - Each frame runs pose first, then hands (hands are skipped in poseOnly), with strictly increasing timestamps.
  - `FpsGovernor`: rolling fps over 1 s. After 1 s of samples, fps < 20 held for 2 s triggers `setMode("poseOnly")`. In poseOnly, frames are drawn to a half-resolution canvas before detection.
  - A `stop()` during model load cancels the pending start. If a frame throws, the error is logged once and the loop continues.
- `src/tracking/replayTracker.ts`: `createReplayTracker(frames)` plays the frames once at their recorded pace, with `t` rebased to the replay start.
  - It uses rAF, or setTimeout(16) when rAF is absent. `setMode` is a no-op. The `video` argument is ignored.
  - It is not wired to `?replay=` yet; that belongs to the app shell task.
- `src/camera/camera.ts`: `openCamera()` and `CameraError` with `kind`.
  - NotAllowedError and SecurityError map to `denied`. NotFoundError and OverconstrainedError map to `notFound`. Anything else maps to `other`.
  - A missing `navigator.mediaDevices` (insecure context) also gives `other`.
  - If `video.play()` fails, the stream's tracks are stopped.
- `src/dev/recordFrames.ts` plus one `else if` branch in `src/main.ts`: the dev-only `?recordFrames` page, gated by `import.meta.env.DEV` the same way as soundcheck.
  - It shows a mirrored preview with the tracked points, a Record / "Stop and download" button, and an fps and frame-count readout.
  - It downloads `bodyframes-<iso>.json` locally and carries the privacy line.
  - The prod build tree-shakes it out. The demo path is unchanged.
- `tests/fixtures/make-fixtures.ts` (run with `npm run fixtures`) generates the committed fixtures.
  - It builds fake raw MediaPipe results (unmirrored coordinates, selfie-style labels) and runs them through the real `toBodyFrame`.
  - `strike-right.json`: 2 s at 30 fps. The right wrist and hand hold at chest (y 0.46) for 500 ms, sweep with ease-in to the right hip (y 0.72, x 0.6) over 150 ms, then rest.
  - `idle.json`: 3 s standing with seeded +/- 0.005 jitter on every landmark.

## Research (handedness)

- The `vision.d.ts` shipped with `@mediapipe/tasks-vision` says the labels refer to the subject's hands and that a horizontally mirrored input image inverts them.
- The legacy Hands docs state that handedness is determined assuming the input is mirrored (selfie), and advise swapping the labels otherwise.
- Sources: https://github.com/google-ai-edge/mediapipe/blob/master/docs/solutions/hands.md and https://developers.google.com/edge/api/mediapipe/python/mp/tasks/vision/HandLandmarkerResult
- We feed the raw, unmirrored `<video>` frame, so "Left" is the user's right hand, which matches the brief.
- Real-camera confirmation is still pending (see concerns).

## TDD evidence

RED, bodyFrame (against a stub returning `present: true` and empty objects):
```
npx vitest run --project unit tests/unit/bodyFrame.test.ts
     × gives present: false for empty or null results
     × mirrors x so the user's right side lands on screen right
     × leaves hips undefined when the hips are not visible
     × maps MediaPipe's 'Left' hand to the user's right hand, mirrored
     × maps MediaPipe's 'Right' hand to the user's left hand
     × keeps the higher-scoring hand when two share a label
     × scores a flat hand as open ~1 and a fist as ~0
     × measures pinch as thumb-index tip distance over palm size
     × falls back to the hand's wrist landmark when the pose wrist is missing
      Tests  9 failed (9)
```
GREEN: `Tests  9 passed (9)`.

RED: tracker.test.ts and camera.test.ts failed with "Cannot find module" before implementation, and fixtures.test.ts failed with ENOENT before the JSON existed.
GREEN: tracker 6/6, camera 6/6, fixtures 3/3.

Full gate, run in a clean temporary worktree at HEAD plus only my files (see concern 1):
```
npm test            -> Test Files 13 passed (13), Tests 67 passed (67)
npx eslint src tests -> clean
npm run build       -> tsc clean, vite built
```

Real-browser check: headless Chromium with a fake camera (`--use-fake-device-for-media-stream`) against the Vite dev server at `?recordFrames`.
- MediaPipe loaded both graphs on the WebGL (GPU) delegate.
- The rVFC loop emitted frames, and Record then Stop downloaded `bodyframes-*.json` (18 frames, `present: false` because the fake feed has no person).
- The preview was mirrored correctly.
- A layout gap (rows stretched over the full-height `#app`) was found in the screenshot and fixed with `align-content:start`.

## Files changed

- Added: src/camera/camera.ts, src/tracking/bodyFrame.ts, src/tracking/tracker.ts, src/tracking/replayTracker.ts, src/dev/recordFrames.ts, tests/fixtures/make-fixtures.ts, tests/fixtures/bodyframes/strike-right.json, tests/fixtures/bodyframes/idle.json, tests/unit/bodyFrame.test.ts, tests/unit/tracker.test.ts, tests/unit/camera.test.ts, tests/unit/fixtures.test.ts.
- Modified: src/main.ts (`?recordFrames` branch only), package.json (`fixtures` script), tsconfig.json (`allowImportingTsExtensions: true`, so Node 26 can run make-fixtures.ts with native type stripping; it is valid because `noEmit` is true).

## Self-review findings

- Fixed: `start()` racing `stop()` during model load; a GPU-then-CPU load failure can now be retried; the recorder layout gap.
- Extras beyond the brief's single test file: tracker.test.ts (fps governor and replay pacing), camera.test.ts (error kinds, a review-focus item) and fixtures.test.ts (fixtures stay in sync with the generator, plus strike and idle shape checks).
- Thresholds chosen by me: pose visibility 0.5, open ratio 1.0 to 1.8, and the 1 s warm-up before judging fps.
- poseOnly never switches back to full automatically. The brief does not ask for recovery, and callers can call `setMode("full")`.

## Concerns

1. In the shared tree, `npm run lint` and `npm run build` currently fail on the other session's uncommitted `src/demo/demo.ts` (`'nextSamTime' is declared but its value is never read`). I did not touch it. My commit passes all gates on a clean checkout.
2. Fixtures are synthetic, and the open/pinch thresholds and handedness mapping are not yet checked against a real camera. Sagar should record with `?recordFrames` and confirm that the right hand lands in `hands.r` and that `open` reads near 1 and 0.
3. `?replay=<fixture>` wiring and fixture serving to the browser are left for the app shell or e2e task.

## Fix round 1

Commit: 3cb8d9b fix(tracking): replay stop, failure surfacing, governor and review fixes

### Fixes

1. Replay stop from inside onFrame: `createReplayTracker` has a per-start `running` flag that is checked before every emit and before rescheduling.
   - Test: stopping inside the first callback, with three frames due in the same tick, emits exactly 1 frame.
2. Detection failures no longer look healthy.
   - The governor ticks only on successful frames.
   - After 30 consecutive failures on GPU, the tracker closes the GPU detectors and re-creates them once on CPU. While the switch is in progress, detection pauses.
   - After 30 more failures on CPU, it stops, emits a final `present: false` frame and calls `onError` once.
   - `Tracker.start` gained an optional third param, `onError?: (e: Error) => void`. The replay tracker ignores it. The `?recordFrames` page shows the error.
   - New seam: `createMediaPipeTracker(deps?: { loadLandmarkers?: (delegate) => Promise<Detectors> })`, where `Detectors` is the minimal pose/hands `detectForVideo` + `close` slice.
   - Tests (node, fake loader and pumped fake video):
     - Normal frames are counted.
     - A failed GPU load falls back to CPU.
     - 29 failures do not trigger a switch; the 30th switches to CPU, both GPU detectors are closed, and frames resume.
     - CPU failures give one error, one `present: false` frame and no rescheduling.
3. The governor now judges on inference time (the detect duration), not callback rate.
   - "slow" when mean inference over 1 s stays above 50 ms (20 fps budget) for 2 s; this switches to poseOnly.
   - "fast" when it stays under 30 ms for 5 s; this switches back to full.
   - Judgement starts only after 1 s of samples and resets on every mode change. The fps reading is kept.
   - Tests: a 15 fps camera with 12 ms inference never degrades; slow timing and reset; the warm-up period; fast after 5 s; resetJudgement.
4. Half-succeeded GPU creation: the new `createPair` helper creates pose and hands together and closes whichever one succeeded if the other failed. It is unit-tested.
5. poseOnly mode is covered by a Chromium browser test (`tests/browser/tracker.test.ts`). It checks that the hands detector is skipped, that pose gets a 320x240 canvas from a 640x480 source, and that switching back to full restores the video source and hand detection.
6. Hand landmarks are clamped to 0..1 in `toHandFrame`. A test covers points outside the frame.
7. The `make-fixtures.ts` guard now uses `pathToFileURL(process.argv[1]).href`. `npm run fixtures` regenerates byte-identical JSON.
8. Added a camera test that a `video.play()` failure stops the stream tracks. It passed on first run because the behavior already existed, so it is a regression guard.
- Added a comment that the landmarkers are a module-level shared cache per delegate, so only one tracker may run at a time. Closing a detector evicts its cache entry.

### Evidence

RED before the fixes:
```
Tests  12 failed | 21 passed (33)
  × clamps hand landmarks ... expected { x: 1.2, y: 1.3 } to deeply equal { x: 1, y: 1 }
  × reports slow only after inference stays slower than 20 fps ... / × first second / × fast after 5 s
  × judges afresh after resetJudgement (resetJudgement is not a function)
  × the 4 seam tracker tests (ReferenceError: document is not defined, the real loader was used)
  × createPair (not a function)
  × stops immediately when stop() is called from inside onFrame (expected length 1, got 4)
  × [browser] poseOnly half-size frame
```
GREEN, in the shared tree and in a clean worktree at HEAD plus my files: `Test Files 14 passed (14), Tests 79 passed (79)`.
`npx eslint src tests` is clean.
`npm run build` passes on the clean worktree.
In the shared tree, tsc currently fails only in another session's untracked `api/_meta.ts`, which is not mine. My files type-check.

Real browser: `?recordFrames` with Chromium's fake camera and real MediaPipe still loads on GPU, tracks and downloads frames.

### Remaining notes

- Degrade/recover could oscillate if poseOnly inference sits under 30 ms while full inference sits above 50 ms. The 5 s hold limits this to one flip per roughly 7 s at worst. Add a cooldown if that shows up on real hardware.
- The concerns from the first round still stand: real-camera checks of handedness and the open/pinch thresholds, and `?replay=` wiring.

## Fix round 2: governor flap backoff

Commit: 26e5d86 fix(tracking): back off governor recovery to avoid flapping

- `FpsGovernor` now remembers its last issued verdict.
  - A "slow" verdict that follows a "fast" one doubles the fast hold: 5 s, 10 s, 20 s, 40 s, then a 60 s cap.
  - Repeated "slow" verdicts in a row do not double it again.
  - `reset()` restores the 5 s hold. `resetJudgement()`, which runs on every mode change, keeps the backoff.
- Tests:
  - Seven recover/degrade cycles driven like the tracker (with resetJudgement after each verdict) measure fast holds of 5, 10, 20, 40, 60, 60 and 60 s, each within one frame.
  - Repeated slow verdicts back off only once, so the second recovery takes 10 s, and `reset()` brings it back to 5 s.
  - RED before the change: `expected 4966.67 to be less than 70` and an unexpected early "fast".
- GREEN: the full suite passes (15 files, 92 tests; the count includes other sessions' new tests).
- `npx eslint src tests` is clean.
- tsc errors in the shared tree come only from another session's untracked `api/_meta.ts`; my files type-check.
