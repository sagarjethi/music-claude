# SDD ledger - plan: docs/superpowers/plans/2026-12-06-airtaal.md
Spec: docs/superpowers/specs/2026-12-06-gesture-orchestra-design.md
Branch: feat/airtaal (main holds docs commit only)

## Pre-flight scan
| Tasks | Shared file/interface | Finding |
|---|---|---|
| 1 | self | git init already done by lead; .gitignore exists - amend, do not recreate |
| 2 -> 7 | Scheduler, GridPos, next*Time | consistent |
| 3 -> 7,12,13 | Voice, Stroke, Bol, Mixer | consistent; dhol strokes predeclared in Stroke |
| 4 -> 5,6,8 | BodyFrame, Vec2, HandFrame | consistent |
| 4 | self | Step 4 asks to record fixtures from a real camera - impossible for a subagent |
| 5 | self | `resume` intent has no detector rule |
| 6 -> 11 | Template.charts: Chart[] | Chart is defined in Task 11 but used in Task 6 |
| 6 -> 8 | zone ellipses from visual-spec SVG ids | visual spec not finished yet |
| 3 | self | Step 5 sound checkpoint needs human listening |
| 8,11,12,13 | visual spec | depends on docs/design/ output from designer agent |
| 10 -> 11 | window.__airtaal test hook | consistent |
| plan Team section vs skill | parallel tracks | skill forbids parallel implementers |

## Rulings
Ruling: Task 1 skips git init and amends existing .gitignore - repo already initialized - none.
Ruling: Task 4/11 fixtures are generated synthetically by a script (tests/fixtures/make-fixtures.ts) plus the dev ?recordFrames flag for later real captures - subagents have no camera - synthetic motion may differ from real; real-camera feel check stays with Sagar.
Ruling: Task 5 `resume` fires when both hands are open (open > 0.7) for 300 ms after a stop - mirrors stop gesture - threshold tweak if wrong.
Ruling: Chart and ChartNote types live in src/templates/types.ts (Task 6); Task 11 imports them - avoids forward dependency - none.
Ruling: Task 6 uses provisional zone ellipses; Task 8 reconciles them with the designer's SVG zone ids - visual spec pending - small rework in Task 8.
Ruling: Task 3 Step 5 builds the ?soundcheck page; listening and CC0 swap decision deferred to the lead/Sagar at demo time - needs ears - possible later sample swap.
Ruling: tasks run sequentially (skill rule), not as parallel tracks - avoids conflicts - slower wall clock.
Ruling: models - scaffold/mechanical: sonnet; engine/tracking/app: opus; graphics/themes: fable; reviewers: sonnet for small diffs, opus for larger.

## Progress
Task 1: dispatched (base d2930bb, implementer sonnet)
Task 1: complete (commits d2930bb..4319bed, review clean; minors parked: wasm copy staleness in fetch script, postinstall network dep)
Task 2: dispatched (base 4319bed, sonnet)
Task 2: complete (commits 4319bed..92e9a85, review clean; bpm guard fix reviewed by lead)
Note for Task 7: a throwing scheduler callback abandons the rest of that tick - wrap audio callbacks.
Task 3: dispatched (base 92e9a85, opus)
Lead: added quick demo src/demo/demo.ts (commit 253e647) at Sagar's request for a 5-minute demo; outside plan, unreviewed.
Task 3 review: Needs fixes. Ruling: Tirakita is a phrase, not a simultaneous bol - remove it from bolToStrokes (throw RangeError) and expand it in the pattern/chart layer as te,te,ke,te over four sixteenths (Task 6/7) - bolToStrokes models simultaneous strokes only - small rework if a phrase API is wanted later.
Fix round 1 dispatched to Task 3 implementer: Tirakita, clipper trim, noise comment, Object.hasOwn, compressor param test.
Task 3: complete (commits 92e9a85..95164eb, review clean after fix round 1; parked: sample voices not scaled by HEADROOM - level-match when samples land)
Visual design: complete (commit e9f583e). Zone ids: zone-dayan-rim/center/syahi, zone-baya-open/syahi, zone-dhol-bass/treble.
Task 4: dispatched (base 0ea5506, opus)
Task 4 review: Needs fixes (replay stop in callback; swallowed detect failures). Fix round 1 dispatched incl. minors. Carry: wire ?replay=<fixture> in Task 10 app shell.
Task 4: complete (commits cf52ba1, 3cb8d9b, 26e5d86; review clean after fix round 1 + backoff; open: real-camera check of handedness/open/pinch thresholds; wire ?replay in Task 10)
Note: demo session added a public gallery with Vercel Blob upload (d2d5b21) - conflicts with spec no-upload constraint; raised with Sagar, pending decision.
Task 5: dispatched (base e58aa7d, opus)
Task 5 review: Needs fixes (phantom strikes from outliers, spread flicker, intensity flicker on wrist dropout). Ruling: filterUnitsPerScreen kept and owned by lead. Fix round 1 dispatched.
Task 5 re-review 1: 2-6 fixed; strike 2-frame guard regressed real strikes at 20-30 fps. Ruling: confirm-then-emit on raw travel with return ratio, frame-rate independent. Fix round 2 dispatched.
PUSH FREEZE (relayed from Sagar via session 'Music cloud chat history export'): no git push of any kind; GitHub main reset to 0ea5506 (tag pre-7pm); never fast-forward or push main again. Commit locally only.
Ruling: strikeMinSpeed 1.4 (option B) - between-frame speed cannot reach 1.6 for valid strikes at 20 fps phase 0; travel+confirm do the rejecting; 1.2 fails glitch test so 1.4 keeps margin - risk: slightly more sensitive arming on real cameras.
Push freeze lifted (relayed): main == feat/airtaal == af0dfdc on GitHub. Resume push-after-task with fetch/compare first.
Task 5 re-review 2: Needs fixes (multi-seed glitch phantoms, rhythmic strikes rejected by return-ratio, loose t test). Fix round 3 dispatched: 3-sample median pre-filter, snap-back vs rebound check, reviewer experiments become tests.
Task 5: fix round 3/5 (re-review: glitch phantoms fixed; open: 20-24 fps rhythm, 30 fps lock-out after dropout, anchor simplification, report claim; commits af0dfdc..b8df65a)
Task 5: fix round 4 dispatched to fresh implementer (fable) with task-5-round4-findings.md
Task 5: fix round 4 done (06c47a2), all controller acceptance numbers reported met; scoped re-review dispatched.
Task 5: fix round 4/5 (all 4 addressed, 0 open; commits b8df65a..06c47a2)
Task 5: complete (commits d88821c..06c47a2, review clean after 4 fix rounds). Known v1 limits: single bounce tap at 20-24 fps (6/20, 15/20); 0.15 strokes at 20 fps 5/s lock out at 26/100 phases; first 1-2 strokes of a 20-24 fps rhythm missed; rare single phantom from 3 consecutive glitched frames is within design.
Task 5: minor (deferred): add one comment at detectors.ts strict/loose undefined handling (:161/:199).
Task 6: dispatched (base 6ec9110, opus)
Task 6 review: Needs fixes. Ruling (plan signature change): Layout/hitTest in stage pixel space via StageView + toStage cover-fit; computeLayout gains view param defaulting to 1080x1920, 16:9 camera - zones must match drawn art - Task 7/8 must map wrists via toStage.
Ruling: instruments hittable only while alpha >= 0.5.
Task 6: minor (deferred): no smoothing on reacquire/tracker jitter for instrument placement - revisit in Task 8.
Task 6: fix round 1/5 (3 addressed, 0 open; commits 3d5e998..6dfdc82)
Task 6: complete (commits 3d5e998..6dfdc82, review clean). Offsets derived from mockup stand-in figure; tune on camera.
Task 7: dispatched (base d70bc33, opus)
Task 7 review: Needs fixes (lookahead-committed decisions miss grid, tihai stacking, drone doubling, drone not on presence). Rulings: drone starts on presence per spec; strike plays zone stroke (spec line updated); fixed tihai accepted, Template.tihai deferred. Fix round 1 dispatched.
Task 7: minor (deferred): GestureEngine never emits presence true for a person in frame from the start; JamMode works around it (drone also starts on first nod/strike). Consider emitting initial presence in Task 10 wiring or GestureEngine.
Task 7: fix round 1/5 (7 addressed, 1 partially: drone double on resume inside committed stop; + minors B presence timing, C fade-in on Sam; commits d34f416..72d9f82)
Task 7: minor (deferred): GestureEngine should start absent so first present frame emits presence true.
Task 7: fix round 2/5 (3 addressed, 0 open; commits 72d9f82..bfea1db)
Task 7: complete (commits b5f3a76..bfea1db, review clean).
Task 7: minor (deferred): fade-out cancels only from t, a fade-in planned 0.1 s earlier for the same line survives (inaudible today) - cancel from max(at - FADE_IN_LEAD_S, now).
Task 8: dispatched (base 0946c8c, fable). Ruling: art copied to public/stage-art/ (public/art/ belongs to the demo session).
Task 8 review: Needs fixes. Rulings: Stage owns StageView (setView), toStage single mapping; perf budgets binding (<=60 draw calls, <=3 full-screen transparent layers); rung 4 renders low-res target upscaled into 1080x1920; dev fixture removed from public; pop centre x <= 880 (spec updated); Task 11 conjunct words via canvas-shaped textures. Fix round 1 dispatched.
Task 8: fix round 1/5 (findings 1-3 addressed; open: draw calls 61-71 under two-hand play, pop min x, border seam, backdrop orphan on failed load, cached rejected fetch; commits 9f4a17b..b9c0974). Fix round 2 dispatched.
Task 8: open risk: 30 fps unverified on a real 2020 integrated GPU with tracking and recording running; needs a real-hardware check.
Ruling: bol pop clears in 120 ms when the next stroke lands on the same drum (accepted; readable under fast play). Task 8 fix round 2 (9fe7b8c) in re-review.
Task 8: fix round 2/5 (6 addressed, 0 open; commits b9c0974..9fe7b8c)
Task 8: complete (commits 9f4a17b..9fe7b8c, review clean).
Task 8: minor (deferred): atlas label offset for तूं/Tun overlaps.
Shell contract (Task 10): stage.setView(camera aspect); computeLayout(frame, template, prev, stage.view); hitTest(toStage(wrist, stage.view), ...); emit initial presence.
Task 9: dispatched (base 2ee85ce, opus)
Task 9: implemented (5196b96), review dispatched. Task 10 contract: AudioContext must be running before Recorder.start(); first tick after 1 s; one of onStop/onError per clip.
Task 9 review: Needs fixes (data after recorder error discarded; load-dependent tests). Fix round 1 dispatched.
Ruling: bare video/mp4 stays in the mime order - fallback for Safari versions rejecting the explicit codec string - cost: a Chromium build without H.264 may produce an MP4 some apps refuse.
Carry to Task 10: await ctx.resume() and check state === running before Recorder.start(); handle Mixer.recordTap null; disable Share while sharing; record one 30 s clip end to end from the real Stage + Mixer; manual iOS Safari check stays with Sagar.
Task 9: fix round 1/5 (5 addressed, 0 open; commits 5196b96..51616e0)
Task 9: complete (commits 5196b96..51616e0, review clean).
Task 9: minor (deferred): share.ts:22 shadowed name; test capture track never stopped.
