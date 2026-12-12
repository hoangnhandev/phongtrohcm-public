# Prompts and spot-check list

## Tóm tắt cho anh Nhân

Copy một trong các prompt bên dưới, dán cho coding agent (agy / omp / Claude / Gemini). Agent tự implement, tự chạy e2e (Chromium và Safari/WebKit) và tự so với design. Anh chỉ kiểm sơ theo checklist 5 phút ở cuối file này. Việc tiếp theo hiện tại: **T12 — form đặt lịch xem phòng**.

Khi cần anh cung cấp (không phải làm ngay): **% hoa hồng**, **ảnh thật từ Zalo**, xác nhận zone Cloudflare **Active** và go-ahead khi lên production, xác nhận gắn thẻ thanh toán nếu muốn OTP SMS thật.

---

Give the agent the repo path `/home/hoangnhandev/my-project/personal/phongtrohcm` (or the Orca worktree). Point it at `AGENTS.md` and `docs/handoff/` if it does not read them on its own.

## 1. Start the next task

```
You are the coding agent for phongtrohcm.com. Read AGENTS.md and docs/handoff/{ROADMAP,WORKFLOW,QA,DEPLOY}.md first.

Start the next unfinished task in docs/handoff/ROADMAP.md (currently T12 — booking sheet, unless a later task is already in progress on a branch). One task only; no scope creep.

Follow the WORKFLOW.md loop: branch p1/Txx-short-name from up-to-date main, implement, unit tests, Playwright e2e in Chromium and WebKit (390 and 1440 for visual surfaces), design check against design/screens with at most 2px spacing deviation, PR, wait for CI, merge, deploy staging via docs/handoff/DEPLOY.md (build dist on this machine, wrangler on the VPS — never print CLOUDFLARE_API_TOKEN), bump cache_version, verify on staging with GET not HEAD, then give me a short report in Vietnamese with the PR link, staging URLs, screenshots, and anything you need from me.

Ask me only for business decisions. Do not create a KV namespace, do not attach a billing card, do not start production deploy, do not invent commission % or real photos.
```

## 2. Fix this UI bug from a screenshot

Attach the screenshot, then paste:

```
You are the coding agent for phongtrohcm.com. Read AGENTS.md and docs/handoff/{WORKFLOW,QA}.md.

Fix the UI bug in the attached screenshot. Reproduce it in Playwright on both Chromium and WebKit at 390 and 1440 before changing CSS. Watch for CSS specificity (a broad img rule must not override badges or icons — see the T11b badge bug in QA.md).

One focused PR. Include evidence/ side-by-sides and a measurement table (≤ 2px vs design/screens). After CI is green, merge, deploy staging per docs/handoff/DEPLOY.md, bump cache_version, and report back in Vietnamese with screenshots. Do not start an unrelated task.
```

## 3. Deploy staging

```
You are the coding agent for phongtrohcm.com. Read docs/handoff/DEPLOY.md.

Deploy the current main branch to staging. Build dist on the laptop, copy dist + drizzle + wrangler.toml to the VPS, and run wrangler deploy --env staging over ssh withlyvn with: set -a; . ~/.env; set +a; NODE_OPTIONS=--dns-result-order=ipv4first; nvm use 24. Never print CLOUDFLARE_API_TOKEN or any other secret.

Bump D1 cache_version via a SQL file (do not inline JSON in the shell). Verify with GET (not HEAD): noindex still present, HTML cache MISS then HIT on a unique query, health and robots OK. Run pnpm e2e:staging. Report the Worker version / commit and the checks you ran. Do not migrate, re-seed, or go to production unless I ask.
```

## 4. Design-match pass for a screen

```
You are the coding agent for phongtrohcm.com. Read docs/handoff/QA.md.

Compare the live staging (or local) implementation of <SCREEN> with design/screens/<PNG> at 390 and 1440, in both Chromium and WebKit. Fix spacing and element alignment until every measured delta is ≤ 2px, except documented accepted deviations (mobile detail gallery is 219px / 16:9). Check clipping under sticky bars and the tab bar. Open one PR with evidence/ side-by-sides and measurements.md, then merge, deploy, bump cache_version, and report.
```

## 5-minute spot-check for Nhân

After the agent reports a task is on staging:

1. Open the staging URLs in the report on **your iPhone Safari** and on a desktop browser (hard-refresh or wait ~5 minutes after a cache bump).
2. Check the screens the task changed against the design (spacing, clipped text, sticky bar covering content, broken badges/icons).
3. Confirm CTAs still go to **0976 701 703**, and that no exact address or unexpected phone number appears.
4. For booking / forms: walk the happy path once (you can stop before submitting if the agent already showed an e2e recording or screenshot of success).
5. If something is wrong, send a screenshot and paste prompt 2. If it looks right, say so and (when you want) paste prompt 1 for the next task.

Staging home: https://<staging-url>/
Collection: https://<staging-url>/phong-tro/quan-binh-thanh
Detail: https://<staging-url>/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01
Partner: https://<staging-url>/nha-tro/minh-trung-royalhomesg
