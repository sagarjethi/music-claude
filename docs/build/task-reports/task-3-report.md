# Task 3 report: Voices, bols and mixer

Status: DONE_WITH_CONCERNS
Commit: 5664b0a feat(audio): tabla and tanpura voices, sample loader, mixer (base 92e9a85)

## What was built

- `src/instruments/voice.ts`: `Stroke`, `Voice`, and a shared `velocityGain(v)` (clamped, v^1.3) used by both synth and sample voices so a later swap keeps the same dynamics.
- `src/instruments/bols.ts`: `Bol`, `bolToStrokes` per the brief.
  Tirakita is not mapped in the brief; I mapped it to `["te"]` (its lead slap) and documented that charts spell out sub-strokes when needed.
- `src/instruments/synth/tabla.ts`: `createTablaVoice(keyHz)`.
  - Dayan na/tin/tun/te: sine partials at ratios 1, 2, 3, 4, 5 of keyHz, each with its own amplitude balance; higher partials decay faster (decay / (1 + 0.35 k)); pitch starts 0.8-2% sharp and settles in 40 ms (membrane relaxing); a bandpassed noise strike click; one faint truly inharmonic mode at 2.73x with a short decay for drum character.
  - na: damped fundamental, bright harmonics 2-4, T60 0.6 s. tin: strong fundamental, T60 0.9 s. tun: fundamental-dominant, T60 1.0 s (not specified in brief). te: T60 0.08 s plus a 60 ms noise burst.
  - ge: 90 Hz sine gliding up 15% over 300 ms, T60 0.8 s, plus 2nd and 3rd harmonics following the same glide so the glide reads on laptop and phone speakers, plus a soft palm thump.
  - ke: 60 ms lowpassed noise plus a 140 to 80 Hz sine thump.
  - Decay times are T60 (exponential ramp to -60 dB), then the gain is set to 0 and the oscillators stop.
  - Unknown strokes (dhol_*) and velocity 0 are silent.
- `src/instruments/synth/noise.ts`: one deterministic noise buffer per context, shared.
- `src/instruments/synth/tanpura.ts`: `createTanpuraVoice(keyHz)` returning `{ start, stop }`.
  - Strings Pa (3/8 key), Sa (1/2), Sa (1/2), low Sa (1/4); for keyHz 277.18 that is G#2, C#3, C#3, C#2 (male-range tanpura under a C#4 dayan).
  - Each pluck is Karplus-Strong computed in JS (soft low-passed finger excitation, pluck-position comb, stretched loop filter so highs ring longer, T60 5 s).
  - Plucks are rendered once per (sampleRate, keyHz) into a stereo buffer: a 6 s intro plus a 9.6 s loop region (two cycles with different excitations). Since no pluck outlasts the intro, the loop is exactly periodic, so the drone is sample-accurate and needs no timers. First start costs about 30 ms of JS in Chromium; later starts are cached.
  - Jawari: WaveShaperNode (asymmetric tanh) on a parallel branch, high-passed at 900 Hz and mixed in at 0.3, then a 7 kHz lowpass.
  - `stop(time)` fades with a 0.25 s time constant and stops the source 2 s later.
- `src/instruments/sampleVoice.ts`: `createSampleVoice(id, files)`. `load` fetches and decodes every file; a failed file is warned and left silent instead of rejecting. Missing or unloaded strokes are silent and warned once per stroke.
- `src/engine/mixer.ts`: `Mixer` with four layer buses -> sum -> dry and reverb send (ConvolverNode, recreated on each `setReverb`, send 0.25, off when null) -> DynamicsCompressor (threshold -6, ratio 20, attack 3 ms, knee 0, release 0.25) -> safety waveshaper -> master gain -> destination and `recordTap`. `recordTap` is a MediaStreamAudioDestinationNode only on a real AudioContext, null otherwise.
- `src/dev/soundcheck.ts` + `src/main.ts`: dev-only (`import.meta.env.DEV` plus `?soundcheck`, dynamically imported so it is not in the production bundle). One synth button per stroke, a sample button per stroke that plays `public/samples/tabla/<stroke>.wav` if present (shows "no file" and disables itself otherwise; the dev server answers missing files with index.html, so it checks the content type), a teentaal theka at 90 bpm to judge strokes in context, and tanpura start/stop.
- `public/samples/LICENSES.md`: empty table with the required layout and rules. No samples downloaded.

## Deviation to flag

The 3 ms compressor attack lets the first milliseconds of a stacked transient through: 8 simultaneous Dha rendered a peak of 1.15 with the compressor alone (the test failed RED with exactly that).
I added a WaveShaperNode after the compressor that is the identity below 0.7 and bends with a tanh shoulder to a 0.98 ceiling, so the output can never clip.
This is one node beyond the brief's path; normal playing (below 0.7) is untouched.
Note also that Chromium's compressor applies automatic makeup gain (about +3.4 dB measured on a -26 dB signal), which is spec behavior.

## Interpretation calls

- "4 plucked strings cycling every 1.2 s": I read this as one pluck every 1.2 s (a full Pa-Sa-Sa-low Sa cycle every 4.8 s), which matches real tanpura playing. If the intent was a full cycle in 1.2 s, change `PLUCK_INTERVAL` to 0.3.
- Tirakita -> ["te"] (see above).
- Tests: the brief names `tests/browser/voices.test.ts`; I split mixer, tanpura and sample voice tests into their own files next to it for readability.

## TDD evidence

RED (module missing) then GREEN for each slice:

```
npx vitest run --project unit tests/unit/bols.test.ts      -> Test Files 1 failed, Tests no tests
  after bols.ts                                             -> Tests 6 passed (6)
npx vitest run --project browser tests/browser/voices.test.ts -> Test Files 1 failed, Tests no tests
  after tabla.ts                                            -> Tests 1 passed (1)
npx vitest run --project browser tests/browser/mixer.test.ts  -> Test Files 1 failed, Tests no tests
  after mixer.ts (compressor only)                          -> 3 failed | 1 passed
     AssertionError: expected 1.1517435312271118 to be less than 1   (limiter, real failure)
     two test-fixture issues (compressor warm-up at t=0, test IR too weak) fixed in the tests
  after safety clip                                         -> Tests 4 passed (4)
npx vitest run --project browser tests/browser/sampleVoice.test.ts -> Tests no tests (module missing)
  after sampleVoice.ts                                      -> Tests 3 passed (3)
npx vitest run --project browser tests/browser/tanpura.test.ts -> Tests no tests (module missing)
  after tanpura.ts                                          -> 1 failed | 2 passed
     zero-crossing pitch estimate fooled by the bright string (1542 Hz); added an
     autocorrelation pitch helper to the test helpers
                                                            -> Tests 3 passed (3)
```

Honest note: the stroke-character tests in voices.test.ts (tin rings longer than na, te dry, tun at key, ge glide, ke short, unknown silent) were written after the first tabla implementation and passed on first run, so they are characterization tests rather than RED-first.

Final:

```
npm test   -> Test Files 9 passed (9), Tests 39 passed (39)
npm run lint -> clean
npm run build -> built, dist/assets/index-*.js 0.73 kB (soundcheck tree-shaken out)
```

Manual: ran the dev server, opened `/?soundcheck` in Chromium, clicked synth, sample, theka and tanpura buttons: no console errors; missing sample shows "sample ge: no file".

## Measured stroke levels (velocity 1, OfflineAudioContext, no mixer)

| stroke | peak 0-100 ms | peak 300-400 ms | pitch |
| --- | --- | --- | --- |
| na | 0.45 | 0.012 | bright, harmonic 2 dominant |
| tin | 0.42 | 0.045 | |
| tun | 0.45 | 0.068 | 277.2 Hz |
| te | 0.51 | 0 | |
| ge | 0.57 | 0.050 | 90 to 103.5 Hz |
| ke | 0.54 | 0 | |

## Files

- /Users/sagarjethi/project/hackthon/music-orchestra-team/src/instruments/voice.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/src/instruments/bols.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/src/instruments/synth/tabla.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/src/instruments/synth/tanpura.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/src/instruments/synth/noise.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/src/instruments/sampleVoice.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/src/engine/mixer.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/src/dev/soundcheck.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/src/main.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/public/samples/LICENSES.md
- /Users/sagarjethi/project/hackthon/music-orchestra-team/tests/unit/bols.test.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/tests/browser/audioHelpers.ts (peak, zeroCrossingHz, autocorrelationHz)
- /Users/sagarjethi/project/hackthon/music-orchestra-team/tests/browser/voices.test.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/tests/browser/mixer.test.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/tests/browser/tanpura.test.ts
- /Users/sagarjethi/project/hackthon/music-orchestra-team/tests/browser/sampleVoice.test.ts

## Self-review findings (fixed)

- Removed a pointless `Env` wrapper in tabla.ts.
- Moved the velocity curve into voice.ts so synth and sample voices share it.
- Soundcheck sample buttons silently did nothing for missing files (dev server SPA fallback); they now show "no file".

## Concerns and expected weakest voices (for the listening checkpoint)

1. Weakest expected: `ge`. Pure additive sines with an envelope glide will sound clean and "synthy" next to a real baya, which has a noisy, resonant, slightly inharmonic boom. Prime candidate for a CC0 sample swap.
2. Next: `na`. Real na has a very specific metallic ring from the kinar with strong beating between near-degenerate modes; sine partials at exact integer ratios approximate it but will sound a bit like a tuned bell or marimba.
3. `te` and `ke` are mostly filtered noise and should be acceptable in context; `tin` and `tun` are the most convincing of the dayan strokes.
4. Tanpura should be the strongest of the generated voices; the jawari is a static waveshaper, so it lacks the slowly moving formant ("sweep") of a real jawari. If it sounds static, a slow pluck-synchronous bandpass sweep on the buzz branch is the next step.
5. Pluck interval interpretation (1.2 s per pluck) needs a yes from the lead.
6. Housekeeping: Vitest browser failure screenshots go to `.vitest/` in the repo root, which is not gitignored. I deleted the ones my RED runs created; consider adding `.vitest/` to .gitignore in a later task.

# Fix round 1

Commit: 95164eb fix(audio): tirakita as phrase, limiter trim, review fixes
Did not touch src/demo/ or src/main.ts; public signatures unchanged.

## Fixes

1. Tirakita: `bolToStrokes("Tirakita")` throws `RangeError("Tirakita is a phrase; expand it to te,te,ke,te sixteenths")`. `TIRAKITA: Stroke[] = ["te","te","ke","te"]` exported from bols.ts. "Tirakita" stays in `Bol`; the internal table is typed `Record<Exclude<Bol, "Tirakita">, ...>`. The old test is replaced by two tests (throws, with message; TIRAKITA value).
2. Limiter path is now limiter -> trim (-3.4 dB) -> gain 0.5 -> WaveShaper -> gain 2 -> master. The curve is built over x in [-2, 2] (identity to 0.7, tanh shoulder to a 0.98 ceiling) and divided by 2, so the ceiling is still 0.98 and inputs up to 2.0 are shaped instead of hard-clipped. Doc comment rewritten to describe this. Measured: a constant 0.1 passes as 0.1002.
3. tabla.ts noise offset is now deterministic (`noiseOffset(t, freq)`, a hash of strike time and filter frequency), matching the reproducibility comment in noise.ts.
4. sampleVoice.ts uses `Object.hasOwn(files, stroke)`.
5. `Mixer.limiter` is now a public readonly `DynamicsCompressorNode` (doc: inspection only). New test asserts threshold -6, ratio 20, attack 0.003.
6. Split the double-statement lines in voices.test.ts.

## Two findings while fixing item 2 (please check)

- A single full-velocity Dha used to peak at about 0.92, above the -6 dB (0.5) threshold, so "passes within 2%" could not hold with any trim: the limiter was correctly compressing it (0.92 -> 0.59). I fixed it in gain staging: tabla.ts multiplies every envelope by `HEADROOM = 0.45`, so a Dha now peaks at about 0.42. Measured at t = 0.3 s: dry 0.4210, through mixer 0.4220 (0.2%); 8 stacked Dha 0.7173. Consequence: the tabla is about 7 dB quieter than before in the lead's demo; raise the rhythm bus gain there if it now sits too low under the tanpura.
- Chromium's DynamicsCompressor squashes signal for roughly the first 100 ms after it is created (detector not settled): a Dha at t = 0 through a fresh Mixer came out at 0.28 instead of about 0.42. The new mixer tests therefore strike at t = 0.3 s, with a comment. In the app this only matters if a stroke plays within ~100 ms of constructing the Mixer; creating the Mixer at audio unlock (before the first stroke) avoids it.

## TDD evidence

RED after writing the tests:

```
× Tirakita is a phrase, not a simultaneous stroke   AssertionError: expected function to throw an error, but it didn't
× TIRAKITA expands to te te ke te                    AssertionError: expected undefined to deeply equal [ 'te', 'te', 'ke', 'te' ]
× a single full-velocity Dha passes the master path nearly unchanged   AssertionError: expected 0.467 to be less than 0.02
Tests 3 failed | 40 passed (43)
```

(The limiter-params test passed at runtime even while the field was TS-private; making it public is what lets it typecheck.)
After the trim and widened clip alone, the Dha test still failed (0.64 at t = 0, compressor warm-up plus real compression), which led to the two findings above.

GREEN:

```
npm test              -> Test Files 9 passed (9), Tests 43 passed (43)
npx eslint src tests  -> clean
npm run build         -> built
```
