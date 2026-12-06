# Task 8 report - Renderer (Three.js stage, Classical Baithak)

Status: DONE_WITH_CONCERNS
Commit: `9f4a17b feat(render): three.js stage with baithak theme` (not pushed).

## What was built

- `src/render/stage.ts`: `Stage` with the brief's interface (`create`, `canvas`, `setTemplate`, `setVideo`, `update`, `onNote`, `setHud`, `destroy`), plus `render()`, `autoRender`, `locate(e)` and a `debug` object for tests and tooling.
  One orthographic scene in stage pixels (1080 x 1920, y down), flat layers ordered by `renderOrder` following the spec's z table, `preserveDrawingBuffer: false`.
  All animation runs on the `now` passed to `update`, so a frame is a pure function of what the stage was fed.
- `src/render/theme.ts`: `Theme`, `ThemeHooks`, `Palette`, the shared `FrameState`, layer order bands, the bloom layer id.
- `src/render/themes/baithak.ts`: the Pichwai pond.
  31 lotuses read from the backdrop SVG and drawn as instanced petals with the openness formula from `lotus.svg`; Sam light ring at 1500 units/s with lotuses snapping open (outBack 700 ms) as it passes; Tali half pulses; Khali dim 42 percent; moon glow, 46 twinkling stars, gold dust 150/600/1500 by intensity; water ripples per stroke; water-line drift and tanpura string shimmer as the drone.
- `src/render/layers/`: `backdrop.ts` (ground shader with an 8-slot ripple ring buffer, parallax depth layers, dimmer, border), `video.ts` (window-mode player), `instruments.ts` (drums pinned to the Layout at `scale / artUnit`, bounce 9 units expDecay(9), zone glow expDecay(6), 3 membrane rings), `talaRing.ts` (16 instanced petals with per-petal state, playhead, sixteenth bead, pod bol), `effects.ts` (glow sprite batches, pool of 8 bol pops), `body.ts` (skeleton glow, head ring, hand marks, hand trails), `hud.ts` (watermark, tala name and tempo, diyas, `HudState`).
- Support: `assets.ts` (SVG loading and rasterizing, materials, bloom occluders), `text.ts` (troika wrappers), `devanagari.ts` (bol and tala labels, shaping fix), `math.ts`, `quality.ts` (quality ladder), `troika.d.ts`.
- `src/dev/stagePreview.ts` and a `?stage` branch in `src/main.ts` (DEV only, existing branches kept).
- Assets: `public/stage-art/*.svg` (5 files copied from `docs/design/svg/`), `public/fonts/` (Rozha One, Anek Devanagari Bold and ExtraBold, both OFL texts, `LICENSES.md`), `public/dev-fixtures/strike-right.json`.
- Dependency added: `troika-three-text ^0.54.0`.

## TDD evidence

RED (browser test, before any render code):

```
FAIL |browser (chromium)| tests/browser/render.test.ts
Error: Failed to import test file .../tests/browser/render.test.ts
```

The test then caught two real bugs on the way to green: a hang in `setTemplate` (troika never calls a `sync` callback unless that call started the sync) and `t.material.dispose is not a function` on `destroy` (troika returns a material pair).

RED (e2e, no baseline): `Error: A snapshot doesn't exist at .../baithak-na-on-sam-chromium-darwin.png, writing actual.`

GREEN:

```
npx vitest run --project browser tests/browser/render.test.ts   -> Tests 1 passed (1)
npx playwright test tests/e2e/visual.spec.ts --repeat-each=2     -> 2 passed (22.3s)
npm test                                                         -> Test Files 29 passed (29), Tests 302 passed (302)
npx eslint src tests                                             -> clean
npm run build                                                    -> built (only the existing fx3d chunk-size warning from src/demo)
```

New tests: `tests/browser/render.test.ts`, `tests/e2e/visual.spec.ts` (baseline `tests/e2e/visual.spec.ts-snapshots/baithak-na-on-sam-chromium-darwin.png`, maxDiffPixelRatio 0.02), `tests/unit/quality.test.ts` (4), `tests/unit/devanagari.test.ts` (4).

## Dev page

`http://localhost:5173/?stage` (live, looping), `?stage&t=10.92` (frozen and deterministic, sets `<html data-stage="ready">`), `&intensity=0..3`, `&novideo`, `&fixedquality`.
The strike-right fixture is framed for 16:9 gesture tests (its shoulders come out 751 stage pixels wide), so the page re-frames it onto the spec's reference player, and draws a plain figure into a canvas that stands in for the camera.
The fake note feed is the teentaal theka as backing strokes plus the fixture's own right-hand Na every 3 beats.

## Screenshots

In `.superpowers/sdd/2026-12-06-airtaal/task-8-evidence/` (gitignored):

- `stage-t10.92.png`: the accepted baseline, 1080 x 1920.
- `mockup-t11.45.png`, `stage-t11.45-before-anusvara-fix.png`: mockup against stage.
- `glyph-sheet-troika-left-browser-right.png`: every Devanagari string the stage shows, troika SDF on the left and the browser's own shaping on the right, after the fix. `glyph-sheet-before-anusvara-fix.png` is the same sheet before it.
The DevTools trace file and a live-page screenshot were saved under `test-results/` and were wiped by the later Playwright runs, so the trace numbers below are from the analysis done at the time and the raw trace is not kept.

## Side by side against mockups.html (frame 1, same t)

Matches: backdrop art, garland, border, tree band, water; lotus positions, petal colours and bloom state; tala ring position and size, Sam X, Khali O, tali ticks, gold fill of played petals, lit petal flash and glow, playhead; drum art, position and scale (heads at (341, 1151) and (767, 1153) for the reference player); Sam light ring; water ripples under the drums; hand marks; head ring and dotted ring; watermark, tala name, tempo line, diyas; Na pop position, tilt and poster treatment.

Deliberate differences:

1. Player: the mockup shows a cut-out with gold outline bands; v1 draws window mode as ruled, a cusped arch with the same gold and ink bands around the opening. Segmentation cut-out is a later task.
2. Bol pops fire for the player's strokes only. The mockup pops Ge and Na on every theka stroke because its figure is "playing" the theka; popping backing strokes would bury the player's own hits. Backing strokes still bounce and light the drums at 0.45 strength.
3. The ring uses the real `tala-ring-teentaal.svg` (inner petals, vibhag arcs, beads); the mockup draws a simpler ring procedurally.
4. Ring Latin transliteration is 26 units, not the mockup's 19, because the spec's minimum text size in a recording is 26. The Devanagari is 62 (spec says 66 to 72) so both fit the pod.
5. The mockup page fell back to a system font for "AirTaal" (Google Fonts did not load there); the stage uses the self-hosted Rozha One.
6. The record button in the mockup is DOM, so it is not in the canvas.

Fixed during review: missing border (duplicate id `bk-border` in the SVG, the selector hit the pattern), lotuses and moonlight blooming through the window and drums (added bloom-pass occluders), dust far too dense, over-bright strike glow, arm glow bowing too far, stale ring bol in frozen frames.

## Performance

Measured with chrome-devtools on `?stage&fixedquality&intensity=3` (worst case: 1500 dust motes, quality ladder held at rung 0), Apple M1 Pro, canvas 1080 x 1920.

| Condition | Result |
|---|---|
| No throttle, rAF probe 5 s | 30.2 fps, `stage.update` 0.93 ms average, 1.5 ms max |
| 4x CPU throttle, rAF probe 10 s | 30.0 to 30.1 fps, `stage.update` 2.3 to 6.5 ms average, 12.5 ms max, quality rung 0 |
| 4x CPU throttle, DevTools trace 6.8 s | 440 main-thread frames, 64.3 fps |

Read these with care: this Chrome window's requestAnimationFrame was capped at 30 Hz with or without rendering (30.1 fps with `autoRender` off), so the probes show the cap, not the renderer's ceiling. The trace ran uncapped and gives 64 fps at 4x. Both meet the 30 fps target.
The 2020-laptop-with-integrated-graphics target was not measured; this machine's GPU is much faster, and CPU throttling does not slow the GPU.

Draw calls: 75 to 85 per frame by `renderer.info`, which counts everything: roughly 50 to 55 scene draws, about 16 for the bloom-layer pass, and about 13 full-screen post passes. That is over the spec's budget of 60 if post passes count. troika draws each outlined text twice, which is about 10 of them.

Quality ladder is implemented (`quality.ts`, applied in `Stage.watchFrameTime`): rung 1 halves dust and drops bloom to 3 mips, rung 2 turns off parallax and water displacement, rung 3 is a no-op for now (v1 is already window mode and textured quads), rung 4 renders at 720 x 1280. It never stepped down in these runs.

## Deviations from the brief and rulings

1. SVGLoader is not used. The art depends on gradients, patterns, `<use>` and CSS classes, which SVGLoader drops, so the browser rasterizes each SVG group once into a texture (the spec's own section 2 says "rasterized once to textures"). Instruments are the spec's textured-quad fallback, not lit lathe meshes.
2. postprocessing's `SelectiveBloomEffect` is not used. It masks with an override depth material, which loses custom shaders and instancing. `LayerBloomEffect` subclasses `BloomEffect` and feeds it a half-resolution render of the objects on a three.js layer; still EffectComposer, still selective, 5 mip levels.
3. troika cannot shape Devanagari fully. It does not reorder the pre-base i-matra, and the anusvara in Dhin and Tin lands hidden under the matra's hook. `devanagari.ts` reorders the matra and `text.ts` places that anusvara as its own SDF mesh. All 15 strings in scope now match the browser (see the glyph sheet).
4. `setVideo` also accepts a canvas (used by the dev page); `Theme.build` returns a Promise; `StageOptions` has optional `adaptiveQuality` and `reducedMotion`.
5. Extra files beyond the brief's list: `assets.ts`, `text.ts`, `devanagari.ts`, `math.ts`, `quality.ts`, `troika.d.ts`.
6. Art lives in `public/stage-art/`, as ruled, not `public/art/`.
7. Anek Devanagari is shipped as two static instances (700, 800) cut from the Google Fonts variable file with fonttools, because troika reads only a variable font's default weight. Recorded in `public/fonts/LICENSES.md`.

## Not implemented (out of scope or no input for it)

Play-along cues, judgments, streak and result card (Task 11; `HudState.playalong` is carried, not drawn). Countdown numerals. Gestures the Stage interface has no signal for: theka lock glow, tihai armed and landed, hands-spread full ensemble, pause desaturation, melody switch. Body ornament overlay at intensity 3 (needs the cut-out). `HudState.recording` is stored and draws nothing, per the spec ("in the canvas while recording: nothing extra").

## Concerns

1. Devanagari beyond simple syllables will break in troika. Task 11's words need half forms and a reph (अच्छा, उस्ताद, शागिर्द), which troika cannot shape and `shape()` does not attempt. Those should be drawn with the browser's shaper (canvas text into a texture) or a real shaping engine.
2. troika draws nothing for text with no outline on three r187; every text keeps at least a 0.5 unit ink outline as a workaround. Root cause not found.
3. troika logs "unsupported GSUB/GPOS table LookupType" lines to the console when it parses the fonts.
4. Draw calls exceed the budget of 60 when post passes are counted (see above).
5. The stage maps tracked points with the video's real aspect ratio. `computeLayout` defaults to 16:9, so the app shell must pass the real `StageView` for a 4:3 camera or drums and hand marks will disagree.
6. Font files were downloaded from the google/fonts GitHub repo and troika from npm on the controller's instruction, without a direct user confirmation.
7. `public/dev-fixtures/strike-right.json` (79 KB) ships in the production build because it sits under `public/`.
8. The e2e baseline is `-chromium-darwin` only and was rendered by headless Chromium's software GL; other platforms need their own baseline.
9. Zero-allocation: the stage's own hot path writes into preallocated buffers, but troika and three internals were not audited, and no heap profile was taken.
10. The watermark's sindoor offset copy reads slightly ragged at 66 units under 2x zoom; the poster treatment on the larger bol pops is clean.

## Self-review

- Completeness: every Baithak jam item in the brief's "Produces" list is drawn; gaps are listed above.
- Tests assert behaviour through the public `Stage` surface (`debug.reactionScale`, `debug.bolLabels`), with expected values that do not restate the implementation.
- Only my own files were staged, by explicit path. `.gitignore` and `.claude/` (the other session's) were left alone. Nothing under `src/demo/**`, `public/art/**`, `api/**` or `src/gallery/**` was touched.
- No em dash in any added file.

---

# Fix report - review round 1

Status: DONE_WITH_CONCERNS
Commit: `b9c0974 fix(render): single stage mapping, budgets, full-res recording, review fixes` (not pushed).

## What changed, by ruling

1. One mapping.
   `stage.setView(view)` and read-only `stage.view` (default `DEFAULT_STAGE`); `setView` rejects a view that is not 1080 x 1920 or has a bad aspect.
   Tracked points go through `toStage` from `src/layout/stageLayout.ts`; the hand-copied mapping and the aspect guessing from the video element are gone.
   The video layer cover-fits with `stage.view` too.
   The shell must call `computeLayout(frame, template, prev, stage.view)` and `hitTest(toStage(wrist, stage.view), ...)`.
2. Budgets.
   Border is one mesh of four edge strips (no full-stage layer).
   Pond depth layers are cropped to their measured art.
   The Sam wave and the moonlight are folded into the ground shader.
   Also: all strike light is one draw (was two per drum), both arms are one ribbon mesh and both trails another, both hand marks are one instanced mesh, the camera picture and its frame are one draw, tanpura body and strings are one draw, the ring's pod is part of the plaque raster and its lit-petal glow and bead are in the plaque shader, far and mid lotuses share one draw, the lamps are two draws.
   Only dust, ribbons and strike light bloom now, all drawn in front of the player and drums, so the bloom-pass occluders and the HUD glow batch are gone.
3. troika outline root cause.
   There is no troika bug. Text with no outline draws correctly on three r187.
   What I saw in round 0 was a frozen frame drawn once before an asynchronous text layout had landed; my "fix" happened to re-render. The forced 0.5 outline and its comment are removed, and texts on a known ground (ring bol, poster shadow copies) now have no outline, which is one draw instead of two.
4. Rung 4 keeps the recording size.
   The renderer and canvas are never resized. Rung 4 shrinks the composer's buffers and passes to 720 x 1280 and the last pass fills the 1080 x 1920 canvas. Layout maths uses `STAGE_W` / `STAGE_H`, never `canvas.width`.
5. Dev fixture.
   `public/dev-fixtures/` deleted; `stagePreview.ts` imports `tests/fixtures/bodyframes/strike-right.json?raw`.
   `dist/` after `npm run build`: no `dev-fixtures`, and no file mentions `strike-right` or `stagePreview`.
6. Pops.
   Pop centre x is clamped to 170..880. The shadow copy has no outline and sits 0.055 em down and right (was 0.075 with a 0.07 em outline); same change on the watermark.
7. Tanpura is drawn under the arch (order below the player window) at 0.62 scale with its gourd centred on (120, 985), above and clear of the baya rim.
8. Diyas: an unlit lamp is a dark bowl with an ink edge and a gold rim.
   I kept three lamps as the visual spec says, so intensity 0..3 reads as 0..3 lit of 3. If you meant four lamps for four levels, that is a spec change I did not make.
9. Sam wave: warm gold, a soft 30-unit Gaussian band at 0.2 peak fading quadratically, drawn in the ground so it passes behind the garland and border.
10. Rise-in: 160 ms plus a 40 ms stagger, 200 ms in all.
11. `devanagari.ts` carries the Task 11 note: conjunct and reph words go through canvas-shaped text textures.

Minor: `Instruments.resolve` and `Stage.locate` return reused objects and a note is resolved once; BolPops shows a slot only when the text that finished laying out is the one wanted; `setTemplate` is re-entrant (last call wins) and failure-safe (parts built so far are disposed, `allSettled` so late parts are not leaked); `destroy()` is safe mid-load and calls `forceContextLoss()`; parallax offsets are rounded to whole pixels; ring bol 66, ring Latin 34 at weight 800.

## Tests

`tests/browser/render.test.ts` now has 5 tests: the original, plus the 4:3 and 16:9 mapping test (wrist on the dayan centre lands on the same pixel `hitTest` is given, and hits `zone-dayan-syahi`), `setView` validation, canvas 1080 x 1920 on rungs 0 to 4, and destroy-during-load with an overtaking `setTemplate`.
The new tests were written together with the API they need, so they were not observed failing first, other than not compiling before `setView` and `debug.setQuality` existed.

```
npx vitest run --project browser tests/browser/render.test.ts -> Tests 5 passed (5)
npm test                                                      -> Test Files 29 passed (29), Tests 306 passed (306)
npx playwright test tests/e2e/visual.spec.ts --repeat-each=2  -> 2 passed (6.6s), new baseline
npx eslint src tests                                          -> clean
npm run build                                                 -> built
```

## Measurements

`?stage&fixedquality&intensity=3` unless noted, canvas 1080 x 1920. Draw calls are `renderer.info` totals for a frame, every pass included.

| Condition | fps | Draw calls | Other |
|---|---|---|---|
| M1 Pro (Metal), no throttle | 120.3 | 50.6 average, 56 max | 4.0 to 4.1 ms per frame with a forced readback; `stage.update` 0.75 ms |
| M1 Pro, 4x CPU throttle, 10 s | 120.0 | same | 0 of 1201 frames over 33 ms; `stage.update` 2.24 ms average, 3.7 max |
| SwiftShader (software GL, GPU-bound), full quality | 5.2 | 50.2 average, 46 to 55 | about 184 ms per frame render-only |
| SwiftShader, intensity 1, full quality | 7.1 | 50.5 average, 48 to 56 | |
| SwiftShader, ladder on, 20 s | 8.4 | 47.1 average, 44 to 55 | ends on rung 4, about 128 ms per frame |

- Draw calls: 44 to 56 against the budget of 60 (was 75 to 85). The worst moment I can construct by counting, a Tin pop with its anusvara meshes while both drums ring, both hands trail and Khali dims, is 60.
- Full-screen transparent layers: one, the Khali dimmer, and only while it is dimming. The ground is opaque; the bloom composite is the opaque final pass.
- The round 0 probes that showed 30 fps were a rAF cap on that Chrome window; it is not capped now and the numbers above replace them.
- SwiftShader rasterizes 2 megapixels on the CPU, so it shows where fill goes rather than what a real GPU does. Per-layer profile there: ground shader was the largest item (its ripple loop ran for every pixel); it now skips non-water pixels and ripples that do not reach the pixel, taking render-only time from about 240 to 184 ms. Remaining cost is spread across the bloom chain, dust and the art layers.
- Still not measured on a 2020 integrated GPU.

## Screenshots

In `.superpowers/sdd/2026-12-06-airtaal/task-8-evidence/`: `stage-t10.92-after-review.png` (the new baseline), `stage-t10.92-rung4-intensity3.png` (rung 4, full-size canvas, three lamps lit), `tanpura-after-review.png`, `pop-after-review.png`.

Against `mockups.html` frame 1: same matches as before. New differences from this round: the Sam light is a soft warm halo instead of the mockup's hard ring; the tanpura is smaller, higher and tucked behind the arch instead of beside the baya; the Na pop sits at x 880 instead of 912 with a thinner sindoor edge; the ring's Latin name is 34 units and hangs below the pod over the lower petals, where the mockup has it at 19 inside the pod.

## Corrections to the first report

- Concern 2 (troika needs an outline) was wrong; see point 3 above.
- Concern 4 (draw calls over budget) and concern 7 (dev fixture in the build) are resolved.

## Remaining concerns

1. No measurement on integrated graphics. Software GL runs at 5 to 8 fps, which bounds nothing useful about a real low-end GPU.
2. Far lotuses now draw in the same call as mid lotuses, so a far lotus can sit over a mid leaf where they overlap. Most of that region is behind the player window.
3. `toStage` allocates one small object per tracked point per frame (five), as ruled; the rest of the stage's own hot path still writes into preallocated buffers. No heap profile taken.
4. The ring's 34-unit Latin name covers part of the lower inner petals. It is what the spec's sizes require in a 96-pixel pod.
5. Diyas are three, not four (see point 8).
6. Still open from round 0: troika console noise on font parse, chromium-darwin-only baseline, Devanagari conjuncts for Task 11, fonts and troika downloaded on controller instruction.

---

# Fix report - review round 2

Status: DONE_WITH_CONCERNS
Commit: `fix(render): instanced bol pops within draw budget, border seam, failure cleanup` (not pushed).

## What changed

1. Bol pops are one draw.
   Every bol label (Devanagari, Latin, poster treatment) is painted once with canvas text into one atlas, so the browser's shaper sets the Devanagari, and the eight live pops are instances of one quad.
   The fonts are registered with the document through `FontFace` for this.
   troika now draws only the HUD and the ring's bol, so the pops' text-swap machinery is gone.
   This is also the path Task 11's conjunct and reph words should take.
2. New behaviour I added while fixing this: a pop is cleared in 120 ms when the next stroke on the same drum pops in its place.
   With the realistic two-hand preview, pops from consecutive strokes stacked on the same spot and were unreadable (Ke under Ge, Te under Na). This is not in the visual spec.
3. `POP_MIN_X = 200`.
4. Border strips are 36 wide. Checked at 100 percent at the left edge across y 150 to 270 and at the bottom-left corner: the inner gold line is continuous, no change in thickness at the join.
5. Baithak theme: `allSettled`, and the backdrop is disposed if lotus or tanpura art fails. Instruments free the drums that did load when one fails.
6. `loadArt` no longer keeps a rejected promise; `forgetArt()` clears the cache.
7. `?stage` plays a scripted two-hand pattern: right hand on the dayan every eighth (the theka's stroke on the beat, Te between), left hand Ge wherever the theka has it, alternating sixteenths in the last vibhag, with the theka as backing. Wrists move to match. The fixture now supplies only the body.
8. Optional `toStage(p, view, out?)`: not done. It needs the signature and both return lines changed, which is more than the one-line change it was allowed as.

## Tests

`tests/browser/render.test.ts`, 8 tests (3 new):

- Draw budget: intensity 3, camera window on, both wrists moving, Khali dimmer on, a stroke every frame alternating drums with backing strokes; asserts all eight pops live (16 strings, तिं among them), `stage.dim > 0.2`, and the worst frame is at most 60 draw calls.
- Failed art: `fetch` for tanpura.svg rejects; `setTemplate` rejects, `scene.children` is back to its empty count, and the next `setTemplate` succeeds.
- `loadArt` retry: first fetch rejects, the next call fetches again and succeeds, a third call does not fetch.

The budget test passed on first run against the new pops, so I did not see it fail; the reviewer's 61 to 71 on the previous commit is the evidence that it would have.

```
npx vitest run --project browser tests/browser/render.test.ts -> Tests 8 passed (8)
npm test                                                      -> Test Files 29 passed (29), Tests 309 passed (309)
npx playwright test tests/e2e/visual.spec.ts --repeat-each=2  -> 2 passed (5.9s), new baseline baithak-dha-on-sam
npx eslint src tests                                          -> clean
npm run build                                                 -> built; dist has no dev-fixtures and no mention of strike-right
```

## Measurements with the two-hand preview

`?stage&fixedquality&intensity=3`, canvas 1080 x 1920, each run longer than two full teentaal cycles so Khali and the busy vibhag are included.

| Condition | fps | Draw calls per frame | Other |
|---|---|---|---|
| M1 Pro, 4x CPU throttle, 22 s | 120.0 | 51.7 average, 54 max | 0 of 2641 frames over 33 ms; `stage.update` 1.66 ms average, 10.7 max; 4.7 ms per frame with forced readback |
| SwiftShader, full quality, 24 s | 5.6 | 51.5 average, 49 to 54 | |
| SwiftShader, ladder on, 24 s | 8.7 | 47.9 average, 45 to 52 | ends on rung 4 |

Still not measured on integrated graphics.

## Screenshots

In `task-8-evidence/`: `stage-t10.92-round2.png` (the new baseline: Dha on Sam, Ge and Na pops), `stage-t11.5-rung4-intensity3-round2.png` (rung 4, replaces the stale one), `pops-round2.png`, `border-seam-left-y150-270-round2.png`, `border-corner-bottom-left-round2.png`.
Against the mockup the frame is now closer: both drums pop their bol as in frame 1.

## Concerns

1. Pop clearing on the same drum (point 2) is my design call, made because the alternative was unreadable. Say if you want a different rule, for example stacking upward.
2. The left pop at x 200 sits over the tanpura's gourd and the arch's left jamb. It is legible, but that corner is busy.
3. Not measured on integrated graphics; `toStage` still allocates five small objects per frame.
4. Earlier open items stand: troika console noise on font parse, chromium-darwin-only baseline, fonts and troika downloaded on controller instruction.
