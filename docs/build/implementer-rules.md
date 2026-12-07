# Rules for every AirTaal implementer

Repo: /Users/sagarjethi/project/hackthon/music-orchestra-team (branch feat/airtaal). Stack already scaffolded: Vite 8, TypeScript 6 strict (noUncheckedIndexedAccess), Vitest 5 with projects `unit` (node, tests/unit/**) and `browser` (Playwright Chromium, tests/browser/**), Playwright e2e in tests/e2e, ESLint flat config. Commands: `npm test`, `npm run lint`, `npm run build`, `npm run e2e`.
Also binding: global-constraints.md in this folder.

1. If anything is unclear, ask before starting (status NEEDS_CONTEXT).
2. Follow TDD: write the failing tests from the brief, run them and see them fail (RED), implement, run them and see them pass (GREEN).
3. Implement exactly what the brief specifies; follow the file layout it names; no extras.
4. Before committing: `npm test && npm run lint && npm run build` must all pass with pristine output.
5. Commit with the message from the brief. Never add a co-author line. Never use the em dash character anywhere.
6. Do not dispatch subagents or reviewers. Review is scheduled by the controller.
7. If in over your head, stop and report BLOCKED with specifics.
8. Self-review your own diff (completeness, names, YAGNI, tests verify real behavior) and fix issues before reporting.
9. Write the full report to the report path given (what you built, TDD evidence RED and GREEN with command output, files changed, self-review findings, concerns). Then reply with ONLY, under 15 lines: Status (DONE | DONE_WITH_CONCERNS | BLOCKED | NEEDS_CONTEXT), commits (short SHA + subject), one-line test summary, concerns, report path.
10. If resumed with review findings: fix, re-run covering tests, append a fix report to the same report file, reply with the same short contract.
11. Shared working tree: another session edits src/demo/**, public/art/**, .claude/ and .gitignore. Stage ONLY your own files by explicit path; never `git add -A` or `git add .`. Do not push; the lead pushes. Lint with `npx eslint src tests` (an untracked nested clone music-claude/ breaks `npm run lint`).
12. Never kill processes by name or pattern (no pkill, no killall): other projects and sessions run the same tools on this machine. Stop only processes you started, by the PID you recorded when you started them.
