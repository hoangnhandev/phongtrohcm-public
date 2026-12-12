# Workflow — one task per session

Nhân directs a coding agent (agy / omp / Claude / Gemini, skills under `~/.agents/skills` on his laptop). The agent runs its own unit tests, Playwright e2e (Chromium **and** WebKit) and a design comparison. Nhân only spot-checks (see [PROMPTS.md](PROMPTS.md)).

## Rules

- **One task per session.** Use the next card in [ROADMAP.md](ROADMAP.md) (currently T12 unless Nhân names another). Do not start T13 while doing T12, and do not “quickly fix” unrelated refactors.
- Work on a branch `p1/Txx-short-name` (optionally in an Orca/agy worktree under `/home/hoangnhandev/orca/workspaces/phongtrohcm/` when using Orca).
- Follow-up fixes for the same task stay on the same branch / session.
- Stop and ask Nhân **only** for business decisions (copy, commission, photos, billing, production launch, intentional design deviations). Implementation choices that the spec already settles should not wait on him.
- Never print secrets. Never create KV. Never attach a billing card.
- Do not invent missing content (commission %, OSM URLs, real photos, seo_intro). Leave a TODO and list it in the report.

## Per-task loop

1. **Read the task.** Open the Txx card in `docs/handoff/ROADMAP.md`, the matching section in `docs/SPEC-P1.md`, and the design PNGs in `design/screens/` (and mockups if needed). Confirm dependencies are already on `main`.
2. **Create a branch / worktree** from up-to-date `main`: `p1/Txx-short-name`.
3. **Implement** only that task’s scope, matching existing patterns in `src/`.
4. **Unit tests.** Add or extend Vitest coverage for new logic. `pnpm test` must pass.
5. **Self e2e.** Add or extend Playwright coverage for the new flow. Run:
   - `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`
   - The default `pnpm e2e` runs the existing specs on Chromium plus the smoke spec on `chromium-390`, `chromium-1440`, `webkit-390` and `webkit-1440`.
   - If WebKit fails to launch on the laptop (missing system libs), install browsers with `pnpm exec playwright install --with-deps chromium webkit`, or run the WebKit projects on CI / a machine where they work. **Do not skip WebKit** and call the task done — the iPhone badge bug only showed up in Safari.
6. **Design check.** Follow [QA.md](QA.md): measure every new or changed screen and state at 390 and 1440 against the design PNGs (≤ 2 px), in both Chromium and WebKit. Check sticky bars / tab bar clipping. Run a CSS specificity sanity check if you touched shared image/card CSS. Save side-by-sides and a measurement table under `evidence/Txx/`.
7. **Open a PR** to `main`. The description lists acceptance checks, screenshots or evidence paths, and any leftover TODOs. Do not include secrets.
8. **Wait for CI to go green** (`.github/workflows/ci.yml`: lint, typecheck, unit tests, build, Playwright including WebKit smoke). Fix failures on the same branch.
9. **Merge** once CI is green (squash or merge as the repo has been doing — recent work is squash-merged with a conventional subject and `(#N)`).
10. **Deploy staging** using [DEPLOY.md](DEPLOY.md): build `dist` on the laptop, deploy through the VPS. Do not run `pnpm deploy:staging` on the VPS (that script rebuilds; the VPS has no C compiler).
11. **Bump `cache_version`** in staging D1 after any HTML-producing deploy (DEPLOY.md). Until `bumpCacheVersion` is wired to publish, this is a manual step.
12. **Verify on staging.** Hit the changed URLs with GET (not HEAD) and confirm behaviour, cache headers where relevant, and noindex. Re-run `pnpm e2e:staging` for smoke. Re-check the design on staging if the task was visual.
13. **Short report to Nhân** in Vietnamese if you are talking to him, with: PR link, what changed, staging URLs, a few side-by-side screenshots, anything you need from him, and the next recommended task. Then stop. Do not start the next task in the same session unless he already asked to continue and the current task is fully closed.

## If you find a UI bug mid-task

If it is caused by this task’s changes, fix it before merging. If it is pre-existing and out of scope, record it in the PR and the report; do not expand the session. Nhân can paste the “fix this UI bug” prompt in [PROMPTS.md](PROMPTS.md) later.

## Definition of done

- Acceptance on the Txx card is met.
- `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e` are green.
- Evidence for 390 and 1440, Chromium and WebKit, is in `evidence/Txx/`.
- PR merged, staging deployed, `cache_version` bumped, staging verified.
- Nhân has a short report with screenshots.
