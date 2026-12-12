# AGENTS.md — phongtrohcm.com

Project instructions for any coding agent (agy, Claude Code, Gemini CLI, Cursor, etc.). Read this first. Process details live in [`docs/handoff/`](docs/handoff/).

## What this is

**phongtrohcm.com** is a Ho Chi Minh City room-rental platform, positioned as “phòng trọ đáng tin.” Nhân Hoàng brokers rooms for partner landlords and earns a commission. Public UI is Vietnamese.

- First partner landlord: **Minh Trung Royalhomesg**.
- Every public CTA (Gọi, Zalo, đặt lịch) goes to Nhân’s number **0976 701 703** (`+84976701703`, wrangler var `HOTLINE=0976701703`).
- Partner contact details, exact street address (`house_number`), and exact lat/lng are **never** exposed in public HTML or JSON. Public maps use offset coordinates.
- Partner listings show the badge **“Do phongtrohcm.com quản lý.”** Nhân posts on behalf of partners; partners have no login in P1.
- One admin: Nhân, verified phone 0976 701 703. The `staff` role is reserved and must be denied.
- Demo listings (`is_demo=1`) are for staging only, use stand-in photos labelled “Ảnh minh hoạ,” and must never appear in production or count toward the SEO index rule.
- Footer credit: “một sản phẩm của HOANGNHAN.”

Business decisions Nhân still supplies: commission % per partner, real listing photos from his Zalo, go-ahead for production and for attaching a billing card (Firebase SMS).

## Stack and cost guard

- **Astro SSR + Hono** (`/api/v1`) on a **single Cloudflare Worker**.
- **D1 + Drizzle**, **R2** (WebP at 480 / 960 / 1600), Leaflet/OSM lazy-loaded on the collection map, Cloudflare Turnstile, Firebase Phone Auth (emulator in dev).
- **pnpm 11.20.0** (`packageManager` field). Vitest + Playwright.
- **Free tier only.** Do not create a Cloudflare KV namespace (the `@astrojs/cloudflare` SESSION KV warning is expected — ignore it). Do not attach a billing card, enable Workers Paid, Cloudflare Images/Stream, Zalo ZNS, or paid maps without Nhân’s explicit go-ahead. If a change would cost money, stop and ask. See spec §12.

## Environments

| Env | URL | Notes |
|---|---|---|
| local | `http://127.0.0.1:4321` (`pnpm dev` / Playwright webServer) | Local D1/R2, Firebase Auth Emulator. |
| staging | `https://<staging-url>` | Always `X-Robots-Tag: noindex, nofollow` and `robots.txt` Disallow `/`. Demo data. |
| production | `phongtrohcm.com` | Not launched. Needs T31 + Nhân’s go-ahead. |

Cloudflare account: `hnhan03112000@gmail.com`. Staging D1: `phongtrohcm-db-staging` (id `59c6e2a5-0825-44b3-8a56-d8064a53e3d4`, APAC). Staging R2: `phongtrohcm-media-staging`. No KV binding.

## Repo layout

```
AGENTS.md                 ← this file (CLAUDE.md / GEMINI.md point here)
docs/SPEC-P1.md           ← Phase 1 spec (source of truth for behaviour)
docs/TASKS-P1.md          ← original P1 task list
docs/handoff/             ← roadmap, workflow, QA, deploy, prompts
design/                   ← DESIGN.md, screens/*.png, mockups, assets
src/pages/                ← Astro pages (home, phong-tro, phong, nha-tro, media, api, dev)
src/components/           ← UI + feature components
src/lib/                  ← html-cache, cache-version, media, domain helpers
src/db/                   ← Drizzle schema, seeds, geo data
src/styles/app.css        ← design tokens and page CSS (no Tailwind required)
tests/unit/  tests/e2e/
scripts/                  ← seed helpers, cache verify, QA screenshots
evidence/Txx/             ← screenshots and measurement tables per task
wrangler.toml             ← local / staging / production envs
```

Design PNGs already live in `design/screens/` (~16 MB total). Do not duplicate them under `docs/design/`. Spec files already live in `docs/`. Pointers: `docs/design/README.md`, `docs/spec/README.md`.

## Commands

```bash
pnpm install
pnpm dev
pnpm lint && pnpm typecheck && pnpm test
pnpm e2e                  # local: existing specs on chromium + smoke on 4 browser/viewport projects
pnpm e2e:smoke
pnpm e2e:staging          # smoke against staging (sets BASE_URL, no local webServer)
pnpm qa:screenshots       # 390/1440 Chromium+WebKit captures; see docs/handoff/QA.md
pnpm build
pnpm db:migrate:local && pnpm db:seed:demo:local && pnpm media:upload:demo:local
```

Staging deploy is **not** `pnpm deploy:staging` from this laptop (the API token must not live here). Follow [`docs/handoff/DEPLOY.md`](docs/handoff/DEPLOY.md): build `dist` on the laptop, then deploy through the VPS.

## Coding conventions

- TypeScript strict. Match existing file style (2-space indent, existing component patterns).
- Public copy is Vietnamese. Validation messages are Vietnamese.
- Port tokens from `design/DESIGN.md` into CSS variables in `src/styles/app.css`. Visual match against `design/screens/*.png` is mandatory (see QA.md): **≤ 2 px** spacing deviation at 390 and 1440.
- Accepted, Nhân-approved deviation: mobile listing-detail gallery is **219 px** (16:9), not the 322 px in `03-listing-detail-mobile.png`, so cost rows sit above the sticky action bar.
- CSS specificity: never write a broad rule like `.lcard .ph img` that can override badge/icon sizes. The iPhone “Do phongtrohcm.com quản lý” badge bug was WebKit-only; always test WebKit.
- After HTML-producing deploys, bump D1 `settings.cache_version` or users may see stale HTML (5 min max-age, up to 1 day stale-while-revalidate). `bumpCacheVersion()` exists in `src/lib/cache-version.ts` but is **not yet wired** to publish/listing mutations (do that when those mutations land).
- One task per session, no scope creep. Branch `p1/Txx-short-name`. Definition of done: lint, typecheck, unit tests, Playwright e2e (Chromium **and** WebKit), design check, PR, CI green, staging verify, short report to Nhân with screenshots. Full loop: [`docs/handoff/WORKFLOW.md`](docs/handoff/WORKFLOW.md).
- Ask Nhân only for business decisions (copy, pricing, photos, billing, production launch). Do not invent commission rates or replace demo photos yourself.

## Security

- Never commit or **print** secrets: `.dev.vars`, `.env*`, `CLOUDFLARE_API_TOKEN`, `ZALO_APP_SECRET`, Firebase credentials, session tokens.
- Cloudflare token is used **only on the VPS** (`ssh withlyvn`, `set -a; . ~/.env; set +a`). Refer to secrets by environment variable name only.
- `ZALO_APP_ID` `3243069111387375566` is public (wrangler var). The app secret is a Wrangler secret, set at T15/T31.
- Partner private phones and exact addresses must not leak via public pages or public API. Add/keep grep tests when you touch those paths.
- Staging must stay noindex. `is_demo=1` listings must not be used in production.

## Next work

Start at **T12 (booking sheet)** unless Nhân names a different task. Status and remaining tasks: [`docs/handoff/ROADMAP.md`](docs/handoff/ROADMAP.md). Ready-to-paste prompts: [`docs/handoff/PROMPTS.md`](docs/handoff/PROMPTS.md).
