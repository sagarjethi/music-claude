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
Ruling: Task 10 mounts at /studio (studio.html, src/studio.ts), not from src/main.ts - / is the landing page and /play the live demo owned by the demo session - cost: two playable apps until Sagar picks one.
Task 10: dispatched (base 6f27757, opus)
Ruling: watermark and share URL use the live host music-orchestra-team.vercel.app from one constant (src/brand.ts) - ownership of airtaal.app is unconfirmed - cost: regenerate baseline if Sagar buys or owns the domain.
INCIDENT: Task 10 implementer ran 'pkill -f "playwright test"' (matches all projects) around 10:33 on 2026-12-07; may have killed a run in agenticHackthon. Told Sagar; rule 12 added.
Task 10: implemented (51a2ec6), review dispatched.
Task 10 review: Needs fixes (drums unreachable at normal laptop distance; audio interruption while recording; preview plays while hidden). Fix round 1 dispatched.
Ruling: layout keeps playable instruments fully on stage (scale cap + clamped centres) and estimates hips from shoulders when missing - spec says instruments stay reachable whatever the distance - cost: drums sit in front of the torso, not at the hips, when the player is close.
Open question for the real-camera check: strikes use the wrist position, not the palm or fingertips; decide after Sagar plays it.
Task 10: fix round 1 done (fbf6b99), scoped re-review dispatched.
Task 10: fix round 1/5 (6 of 8 addressed; open: ordinary strikes silent beyond ~2 m laptop / ~1.3 m phone, preview plays hidden after native play; commits 51a2ec6..fbf6b99). Fix round 2 dispatched.
Ruling: keep strike thresholds in screen units for v1 and have the framing guide state the working range - thresholds were tuned on synthetic glitch noise and need real recordings to retune safely - cost: full-body framing from 3 m needs very hard strikes until then.
Follow-up after real-camera data: scale strikeMinSpeed/strikeMinTravel by shoulder width with a noise floor (reviewer trial 0.8/0.05 gave 100% at 3 m, false strikes unchecked).
Task 10: fix round 2 done (6e117d1), scoped re-review dispatched.
Task 10: fix round 2/5 (preview addressed, range addressed; open: guide says step back when far too far, rejects playable high-camera/leaning poses, flickers at the edge; commits fbf6b99..6e117d1). Fix round 3 dispatched.
Ruling: CLOSE_REACH 0.7 accepted on reviewer evidence. Guide principle: silence over wrong advice.
Known limit: at 20 fps the working range is shorter (needs about 460-495 px shoulders); 1.90 m players lose strikes in the last 10% of the range.
Task 10: fix round 3 done (6af8404), scoped re-review dispatched.
Task 10: fix round 3/5 (5 addressed, 0 blocking; commits 6e117d1..6af8404)
Task 10: complete (commits 51a2ec6..6af8404, review clean). MINIMUM DEMO reached at /studio.
Task 10: minor (deferred): sideways sway within 0.9 m laptop / 0.5 m phone alternates back and middle (standing.ts:119); Raise line may misfire for wide hips + short trunk (standing.ts:116, check on real camera); hip flicker can cause 10-13 changes a minute.
Still open: real person on a real camera, Safari, iOS, older laptop with tracking + recording.
Live demo (/play), 2026-12-24: the stage is fluid. src/demo/stageSpec.ts picks a tall or a wide composition from the space available (9:16 to 2.7:1) and caps the pixels at 1080x1920 worth, so a wide screen costs no more to draw than a reel.
Ruling: the stage shape is frozen while recording, and a clip has the shape that was on screen - Reel view gives 9:16 on any screen - cost: clips from laptops are landscape unless Reel view is on.
Ruling: early hits wait at most half a sixteenth for the beat and late hits sound at once (src/demo/snap.ts) - a late hit held to the next slot feels like lag - cost: late hits are not corrected.
Drum skins: src/demo/membrane.ts draws the vibration modes of a round skin (whole-number overtones for the tabla, Bessel ratios for the dhol) in slow motion; strike position and speed also set the brightness of the sound.
The Playwright config uses the Mac GPU and 2 workers; software WebGL with 4 workers overloaded the machine.
Checks: 518 unit and browser tests, 37 e2e tests (8 screen sizes in tests/e2e/play-views.spec.ts), lint, types and build pass. The camera test uses a fake camera.
Still open for /play: a real person on a real camera, Safari, iOS, and landscape clips submitted to the gallery.
Security pass, 2026-12-24: vercel.json sends a Content-Security-Policy, nosniff, no framing, a referrer policy and a permissions policy (camera only for this site). The Vite dev server sends the same headers, and tests/e2e/security.spec.ts fails if a page breaks them.
Upload tokens are only given to pages on this site, and API errors no longer return internal messages. @vercel/blob 3.0.1 clears the zod advisory and needs Node 22.
Ruling: the site cannot be embedded in another site's iframe (frame-ancestors 'none') - it asks for the camera, so clickjacking matters - cost: no embeds.
Gallery approval, 2026-12-25: submitted clips go to a private Blob store and wait in pending/ until approved at /review (api/review.ts, src/gallery/review.ts). Videos are only linked through signed links that last 6 hours.
Ruling: the gallery stays closed (503) until BLOB_STORE_ID, BLOB_WEBHOOK_PUBLIC_KEY and GALLERY_ADMIN_PASSWORD (16+ characters) are set - a gallery nobody can review must not take uploads - cost: one more setting; steps are in README.md.
Ruling: uploads stop at 50 unreviewed videos - uploads need no account, so this bounds what a script can store - cost: a flood blocks real submissions until the queue is cleared.
Still open: a real upload, approval and playback against a real private store, which only exists once Sagar creates it.
