# Task 9 report: Recording and sharing

Status: DONE_WITH_CONCERNS

## Built

- `src/record/recorder.ts`: `pickMimeType`, `recordingUnsupportedReason`, `Recorder`, `RecordingError`, `RecordOptions`.
- `src/record/share.ts`: `shareOrDownload`, returning "shared", "downloaded" or "cancelled".
- `tests/browser/recorder.test.ts` (24 tests), `tests/browser/share.test.ts` (11 tests).

## Contract for Task 10

- Exactly one of `onStop(blob)` and `onError(error)` fires per recording, whether it ended by stop(), the cap or a failure.
  stop() settles with the same blob or error, also after an auto-stop.
- `onTick` first fires after one second (a 30 s cap gives 29 ... 0), so the UI shows the starting value itself.
- `start()` throws when a clip is still recording or finishing, when `maxSeconds` is not positive and finite, or when recording is unsupported.
- The AudioContext must be running before start().
  With a suspended one, Chromium gave an empty WebM (rejected) or a 0.07 s MP4 (accepted as a clip, since it is not empty).
- Stopping within roughly the first 60 ms gives the "empty" error, longer on a cold encoder.
- `blob.type` is the bare container type (video/mp4 or video/webm), matching the gallery API's allowed types.
- Call `shareOrDownload` directly from a click.

## Additions to the brief

- `onStop`: named in the controller ruling.
- `onError`: without it a failure mid-clip would stay unseen until the user pressed stop.
- `RecordingError.partial`: without it the 1000 ms timeslice would save nothing after a failure.
- A 10 s limit on finishing, so stop() cannot hang.
- Any share failure other than AbortError downloads the clip, not only NotAllowedError.

## TDD evidence

RED 1, formats and support (module missing): suite failed to import. GREEN: 6 passed.

RED 2, real recording:
```
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 4 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > a recorded video/mp4 clip plays back with moving picture and sound
TestTimeoutError: Test timed out in 15000ms.
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > a recorded video/webm clip plays back with moving picture and sound
TypeError: recorder.start is not a function
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > stopping ends the canvas capture but leaves the shared audio tap live for the next clip
TypeError: recorder.start is not a function
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > stopping twice gives the same clip and reports it once
TypeError: recorder.start is not a function
 Test Files  1 failed (1)
      Tests  4 failed | 6 passed (10)
```
The MP4 timeout there was test setup (autoplay policy, no user gesture), not the missing method.
GREEN after the implementation and a real click in setup: 10 passed.

RED 3, cap and ticks:
```
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > a capped recording counts down, stops itself and hands over the clip stop() gives
TestTimeoutError: Test timed out in 15000ms.
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > an uncapped recording ticks without a countdown, and ticks end with it
AssertionError: expected [] to deeply equal [ null ]
 Test Files  1 failed (1)
      Tests  2 failed | 10 passed (12)
```
GREEN: 12 passed.

RED 4, failures (a stub RecordingError export was added first so the module would link):
```
⎯⎯⎯⎯⎯⎯ Failed Tests 11 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > stopping before starting is rejected
TypeError: Cannot destructure property 'recorder' of 'this.session' as it is null.
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > starting twice throws and leaves the running recording alone
AssertionError: expected [Function] to throw an error
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > a cap of 0 seconds is refused
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > a cap of -1 seconds is refused
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > a cap of NaN seconds is refused
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > a cap of Infinity seconds is refused
AssertionError: expected [Function] to throw an error
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > starting in a browser that cannot record throws the reason
AssertionError: expected [Function] to throw error including 'This browser has no video format to r…' but got 'Failed to construct \'MediaRecorder\'…'
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > an encoder failure is reported at once with what was recorded, and frees the recorder
AssertionError: expected "vi.fn()" to be called once, but got 0 times
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > an empty recording is an error, not an empty clip
AssertionError: promise resolved "Blob{}" instead of rejecting
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > an encoder that never finishes is an error, not a hang
TestTimeoutError: Test timed out in 15000ms.
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > an encoder that never finishes is an error, not a hang
Error: Promise returned by `expect(actual).rejects.toThrow(expected)` was not awaited. This assertion is asynchronous and must be awaited; otherwise, it is not guaranteed to complete before the test finishes:
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > a recorder that refuses to start throws, releases its tracks and can be retried
AssertionError: expected [ 'live', 'live' ] to deeply equal [ 'ended', 'ended' ]
 Test Files  1 failed (1)
      Tests  11 failed | 13 passed (24)
```
GREEN: 24 passed.
The bitrate and timeslice test passed at once, because slice 2 already set those values.

RED 5, share (module missing):
```
12:31:30 AM [vite] Internal server error: Failed to resolve import "../../src/record/share" from "tests/browser/share.test.ts". Does the file exist?
      at resolveId (file:///Users/sagarjethi/project/hackthon/music-orchestra-team/node_modules/vite/dist/node/chunks/node.js:27769:18)
 FAIL  |browser (chromium)| tests/browser/share.test.ts [ tests/browser/share.test.ts ]
Error: Failed to import test file /Users/sagarjethi/project/hackthon/music-orchestra-team/tests/browser/share.test.ts
Caused by: TypeError: Failed to fetch dynamically imported module: http://localhost:23315/Users/sagarjethi/project/hackthon/music-orchestra-team/tests/browser/share.test.ts?import&browserv=1796583690445
 Test Files  1 failed (1)
      Tests  no tests
```
GREEN: 11 passed.

The cycles were by slice (several tests each), not one test at a time.

## Verification

- `npm test`: 31 files, 344 tests passed. `npx eslint src tests`: clean. `npm run build`: passes, with Vite's chunk size notice.
  After that run only two comments in recorder.ts changed; tsc, eslint and the 35 tests of this task were run again and passed.
- Full size, by a throwaway script, real Google Chrome 158 headless: the real Recorder and Mixer with a plain 1080x1920 WebGL canvas, 5 s cap.
  Result: H.264 1080x1920, 149 frames, 5.01 s, AAC, peak -10.3 dB, ticks 4 3 2 1 0.
- The requested H.264 level (3.0) is too low for 1080x1920 on paper; Chrome and Chromium raised it to 4.0 and 4.2 themselves.

## Test flakiness found and what was done

The recorder tests timed out several times while other work loaded the machine (load average 40 to 69).
- Measured: the click in each test's setup took up to 6.8 s while the full-size canvas repainted. Now one click runs before any drawing.
- Tests that never encode used the heavy sources and some left captures running. They now use empty sources and end what they start.
- The suite records at 540x960, uses no audio output device, and has a 60 s test timeout.
- After these changes: 8 of 8 runs passed at load averages of 16 to 37, then the full suite passed. Not re-tested at 40 to 69, where the earlier failures happened.

## Concerns

- The suite no longer records at 1080x1920; that size was checked only by the one-off script.
- Not tested: the real Stage as the source, Safari, Firefox, iOS, a real share sheet (stubbed), real encoder failures (faked MediaRecorder), a 30 s clip.
- `video/mp4` without codecs, the brief's second choice, gave VP9 + Opus in Playwright's Chromium and H.264 + Opus in Chrome. Some apps may refuse such an MP4. It is used only where H.264 + AAC is unsupported.
- Chrome hands MP4 data over in pieces longer than the 1000 ms asked for, so a partial clip can lose more than the last second.

## Fix round 1

Commit: `fix(record): keep data delivered after a recorder error, load-proof tests`.

1. An `error` event no longer settles the recording.
   It stores the failure, stops the clock and arms the 10 s finish limit; the recording settles with that failure on `stop` or at the limit.
   So `partial` holds everything the encoder delivered, and `onError` fires after `stop`, not at the error itself.
   New real-browser test for MP4 and WebM: a track added to the recorded stream causes the error; `partial` must equal all bytes delivered and play for more than 0.5 s.
   FakeMediaRecorder.fail() now fires error, data, stop.
2. Load-proof tests: exact ticks and the cap use fake timers and FakeMediaRecorder.
   Real recordings have lower bounds only, the test colour follows performance.now(), and fixed sleeps became waits for delivered media pieces (over 10 KB each).
3. share: InvalidStateError returns "cancelled" and does not download; tested.
4. New tests: stop() by hand while the cap's stop is finishing; track release and `partial` after the finish limit, both after stop() and after an error.
5. Comment on the bare `video/mp4` entry; the running-AudioContext precondition is now on start().

This replaces two statements above: failures are no longer reported "at once", and real encoder errors are now tested (one kind, InvalidModificationError).

RED (tests changed, source not):
```
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 5 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > a video/mp4 recording that fails keeps everything the encoder delivered
AssertionError: expected 261646 to be 269527 // Object.is equality
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > a video/webm recording that fails keeps everything the encoder delivered
AssertionError: expected 190507 to be 216172 // Object.is equality
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > an encoder failure is reported with all that was recorded, and frees the recorder
AssertionError: expected 'first second' to be 'first second, last piece' // Object.is equality
 FAIL  |browser (chromium)| tests/browser/recorder.test.ts > an encoder that never finishes after an error is an error, not a hang
AssertionError: expected "vi.fn()" to not be called at all, but actually been called 1 times[90m
      [RecordingError: The recording failed: encoder died],
 FAIL  |browser (chromium)| tests/browser/share.test.ts > asking again while a share is open is a cancel, not a download
AssertionError: expected 'downloaded' to be 'cancelled' // Object.is equality
 Test Files  2 failed (2)
      Tests  5 failed | 36 passed (41)
   Duration  28.59s (tests 98%, worker 2%)
```

GREEN, recorder and share files, 8 runs with the 1, 5 and 15 minute load averages at the start of each:
```
load: 18.35 20.90 27.37
      Tests  41 passed (41)
   Duration  31.10s (tests 96%, worker 4%)
load: 17.39 20.36 26.91
      Tests  41 passed (41)
   Duration  30.83s (tests 93%, worker 6%)
load: 14.35 19.29 26.25
      Tests  41 passed (41)
   Duration  28.68s (tests 96%, worker 4%)
load: 10.89 17.99 25.54
      Tests  41 passed (41)
   Duration  30.65s (tests 96%, worker 4%)
load: 8.92 16.81 24.85
      Tests  41 passed (41)
   Duration  30.95s (tests 95%, worker 5%)
load: 10.60 16.33 24.35
      Tests  41 passed (41)
   Duration  30.96s (tests 93%, worker 6%)
load: 13.05 16.47 24.12
      Tests  41 passed (41)
   Duration  28.50s (tests 98%, worker 2%)
load: 8.84 15.13 23.37
      Tests  41 passed (41)
   Duration  28.82s (tests 92%, worker 8%)
```

Recorder file in a temporary copy, with the page's CPU throttled 8x through CDP. No load was added to the machine and no other process was touched.
First batch of 3:
```
throttled 8x, load: 9.59 14.60 22.84
      Tests  29 passed (29)
   Duration  33.75s (tests 98%, worker 2%)
throttled 8x, load: 11.31 14.42 22.44
Error: Failed to run the test /Users/sagarjethi/project/hackthon/music-orchestra-team/tests/browser/zz_throttled.test.ts.
Caused by: Error: [vitest] Browser connection was closed while running tests. Was the page closed unexpectedly?
Serialized Error: { code: 'VITEST_BROWSER_CONNECTION_CLOSED' }
Caused by: Error: [birpc] rpc is closed, cannot call "createTesters"
      Tests  7 passed (29)
   Duration  8.38s (worker 97%, import 3%)
throttled 8x, load: 10.97 14.24 22.28
      Tests  29 passed (29)
   Duration  31.22s (tests 99%, worker 1%)
```
The failed run lost its browser connection. The machine hibernated at 01:00:39 (battery 1%) and woke at 10:08:01, and this batch ended at 10:08:39, so the sleep fell inside it. That is the likely cause, not a proven one.
Second batch of 8, no sleep during it:
```
10:08:47 throttled load: 121.43 46.80 33.90
      Tests  29 passed (29)
   Duration  31.08s (tests 99%, worker 1%)
10:09:20 throttled load: 102.00 49.40 35.30
      Tests  29 passed (29)
   Duration  33.17s (tests 99%, worker 1%)
10:09:54 throttled load: 91.26 52.47 36.98
      Tests  29 passed (29)
   Duration  33.34s (tests 98%, worker 2%)
10:10:30 throttled load: 86.13 55.51 38.72
      Tests  29 passed (29)
   Duration  31.35s (tests 98%, worker 2%)
10:11:03 throttled load: 71.05 55.29 39.32
      Tests  29 passed (29)
   Duration  30.91s (tests 99%, worker 1%)
10:11:35 throttled load: 58.29 53.62 39.27
      Tests  29 passed (29)
   Duration  37.09s (tests 99%, worker 1%)
10:12:16 throttled load: 51.14 52.18 39.39
      Tests  29 passed (29)
   Duration  36.99s (tests 97%, worker 3%)
10:12:56 throttled load: 42.76 50.26 39.29
      Tests  29 passed (29)
   Duration  31.05s (tests 97%, worker 3%)
done
```
The throttle slows the page's main thread, not the encoder; the load averages are the machine's own.

Full gates at load 33.6: `npm test` 31 files, 350 tests passed; `npx eslint src tests` clean; `npm run build` passes with the same chunk size notice.
The recorder and share files take about 30 s now (12 s before for the recorder file alone), because they wait for real media.
The full-size 1080x1920 script was not run again after this fix.
