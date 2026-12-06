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
Task 3: implemented (commit 5664b0a, 39 tests pass); task review was STOPPED mid-run on 2026-12-06 at Sagar's request - re-run the Task 3 review first when resuming.
Visual design pass (Fable 5.2): STOPPED mid-run. docs/design/ holds partial output (SVG assets, mockups.html); docs/design/visual-design.md was not yet written - finish it before Task 8.
Resume point: Task 3 review, then Task 4.
