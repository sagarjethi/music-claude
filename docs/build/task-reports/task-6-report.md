# Task 6 report: templates, instrument layout and hit zones

Status: DONE_WITH_CONCERNS

Commit: `3d5e998 feat(templates): baithak template, stage layout, hit zones`

## What I built

- `src/templates/types.ts`: `Zone` (with the ruled `hole?: { rx, ry }` sharing the centre), `Anchor`, `InstrumentPlacement`, `ChartNote`, `Chart`, `Template`.
  `Template.patterns` carries the doc comment that "Tirakita" takes one beat slot and Task 7's sequencer expands it to TIRAKITA across that beat's four sixteenths.
- `src/templates/baithak.ts`: `BAITHAK` template (teentaal, 90 bpm, keyHz 277.18, voice "tabla", layers rhythm "tabla" / drone "tanpura" / melody [], visual "baithak", charts []).
  Zone geometry is transcribed from `docs/design/svg/tabla-pair.svg` as constants in each drum group's local px (origin = `data-origin`), divided by the drum head width (outermost zone diameter: dayan 266, baya 280) so the head is 1.0 wide.
  Zone ids are the SVG ids; strokes per the ruling (rim na, center tin, dayan syahi te, baya open ge, baya syahi ke).
  Dayan scale 0.8 shoulder widths; baya scale 0.8 x 280/266 so the pair keeps the art's size ratio.
  Baya anchor leftHip offset (-0.35, 0.25), dayan rightHip offset (0.35, 0.25), in shoulder widths.
  Patterns: level 1 the theka verbatim; level 0 keeps beats 1, 5, 9, 13 and rests the rest; level 2 `Ta Dhin Tirakita Dha` and level 3 `Tirakita Dhin Tirakita Dha` on the last vibhag.
- `src/templates/index.ts`: `TEMPLATES = [BAITHAK]`, re-exports the types.
- `src/layout/stageLayout.ts`:
  - `computeLayout(f, t, prev)`: centre = anchor + offset x shoulder width; scale = placement.scale x shoulder width; alpha 1.
    If the anchor or shoulders are missing, the entry keeps prev centre/scale and alpha decays by 0.1 per frame (floored at 0); with no prev the instrument is omitted, so never NaN.
    leftSide/rightSide = midpoint of that side's shoulder and hip.
  - `hitTest(p, layout, t)`: maps p to instrument-local units, skips non-playable or alpha 0 entries, tests zones smallest-area first (syahi, then center, then rim) and respects holes.
    The visual spec's 12 percent hit padding is applied in a second pass only when no exact zone matched, so it catches near misses at the drum edge without moving the borders between zones.

## TDD evidence

RED (first slice, module missing):
```
 Test Files  1 failed (1)
      Tests  no tests
```
GREEN after types/template/computeLayout: `Tests  1 passed (1)`.

The scale and fade tests passed on first run because the first slice already implemented them (I wrote more than the minimum there).
To prove they bite, I mutated the code (decay 0.2, scale not multiplied by shoulder width) and they failed:
```
   x scale tracks shoulder width: stepping back makes the drums smaller
   x missing hips keeps the previous centre at alpha 0.9, then keeps fading
      Tests  2 failed | 2 passed (4)
```
Then restored.

RED for hit testing:
```
TypeError: hitTest is not a function
      Tests  4 failed | 4 passed (8)
```
GREEN: `Tests  8 passed (8)`.

Final: `npm test` 23 files, 247 tests passed; `npx eslint src tests` clean; `npm run build` succeeds.

## Files changed

- src/templates/types.ts (new)
- src/templates/baithak.ts (new)
- src/templates/index.ts (new)
- src/layout/stageLayout.ts (new)
- tests/unit/stageLayout.test.ts (new, 9 tests: dayan right of baya; scale tracks shoulder width; missing hips keeps centre at alpha 0.9 then 0.8; no prev places nothing; dayan center tin / rim na / syahi te; baya syahi ke / open ge; 12 percent near miss; outside returns null; pattern values)

## Self-review

- The baya syahi is off-centre (248, 112) so `zone-baya-open` cannot use the concentric `hole`; it has none and innermost-first ordering gives the even-odd result.
  Documented in a comment in baithak.ts.
- No em dashes; only my five files staged.

## Concerns

- Local units are scaled equally on x and y in normalized frame space, which has no aspect ratio, so on a 16:9 frame the ellipses are flatter in pixels than in the art.
  The renderer must draw with the same mapping (or Layout should gain an aspect correction later) so visuals and hit zones agree.
- Offsets (+-0.35, 0.25) and scale 0.8 are first guesses; tune on camera.
- `npm run build` prints Vite's pre-existing chunk size warning (not from these files, which nothing imports yet).

## Fix report (review round 1)

Commit: `fix(layout): stage-pixel aspect-correct layout, hittable alpha, review fixes`

### Changes

- Important 1, stage pixel space: `src/layout/stageLayout.ts` now exports `StageView`, `DEFAULT_STAGE` (1080 x 1920, videoAspect 16/9) and `toStage(p, view)`.
  `toStage` cover-fits the video: k = max(width / videoAspect, height), video drawn videoAspect * k by k, centred, cropped, so pixels are square.
  `computeLayout(f, t, prev, view = DEFAULT_STAGE)` maps shoulders and anchors through `toStage`; shoulder width is the pixel distance; offsets and scale are in shoulder-width pixels; `Layout.center` is in stage pixels and `Layout.scale` is stage pixels per instrument-local unit.
  `hitTest` takes a stage-pixel point; callers map wrists with `toStage`.
- Important 2: fade snaps to tenths (`Math.round((alpha - 0.1) * 10) / 10`, floored at 0), so 10 lost frames give exactly 0.
  Only instruments with alpha >= 0.5 are hittable.
- Minor:
  - `InstrumentPlacement.artUnit` added: 280 baya, 266 dayan.
  - Placement derived from visual-design.md's Placement table and the mockup's reference player (shoulders (446,800)-(634,800), hips (482,1090)/(598,1090), tabla art at translate(117 1000) scale(0.92)); the derivation is written out as named constants and a comment in baithak.ts.
    Result: baya offset (-0.747, 0.324), dayan offset (0.896, 0.333) shoulder widths; scales 0.92 x 280 / 188 and 0.92 x 266 / 188.
    A test feeds the reference player through `computeLayout` and checks heads land at (341, 1151) and (767, 1153) within 1.6 px.
  - Zones sorted once per placement (WeakMap cache keyed on the placement), not per hit test.
  - New tests: shoulders missing with hips present; non-playable instrument skipped; exact boundary points (shared border goes to the inner zone, outer edge to the rim) using a hand-built layout with 266 px per unit so local coordinates are exact.
  - FILL_1/FILL_2 renamed LEVEL2/LEVEL3.
  - Baithak `layers.melody: []` commented as a known gap until a sitar voice exists (Tasks 12-13).
- Tests reworked to realistic normalized shoulder widths (0.05 to 0.1), since a 16:9 camera cropped to 9:16 only shows x 0.33 to 0.67.
  Added: toStage centre and square pixels (plus a narrow-video case covering by width); tilted shoulders give the same width; wrist mapped from 16:9 video hits the dayan centre zone at local (0, -(ry - 0.001)); 10 lost frames gives alpha 0 and no hit; alpha 0.4 not hittable, 0.5 hittable.

### TDD evidence

RED after rewriting the tests:
```
TypeError: toStage is not a function
AssertionError: expected 0.38537037037037036 to be close to 341 ...
AssertionError: expected 1.3877787807814457e-16 to be +0 // Object.is equality
AssertionError: expected 0.40000000000000013 to be 0.4 // Object.is equality
AssertionError: expected { baya: undefined, dayan: undefined } to deeply equal { baya: 280, dayan: 266 }
      Tests  8 failed | 11 passed (19)
```
GREEN: `Tests  19 passed (19)`.
Full: `npm test` 257 passed; `npx eslint src tests` clean; `npm run build` succeeds (Vite chunk-size warning that was already there before this task).

### Remaining concerns

- The reference skeleton is the mockup's stylized stand-in figure; real MediaPipe shoulder-to-hip proportions may differ, so the derived offsets may need a tune on camera.
