# Roadmap — phongtrohcm.com P1

## Tóm tắt cho anh Nhân

Đã xong **T01–T11** và sửa badge vỡ trên iPhone (PR [#1](https://github.com/hoangnhandev/phongtrohcm/pull/1)–[#10](https://github.com/hoangnhandev/phongtrohcm/pull/10)). Việc tiếp theo của coding agent là **T12 — form đặt lịch xem phòng**. Anh chỉ cần kiểm sơ (checklist trong [PROMPTS.md](PROMPTS.md)), đưa quyết định nghiệp vụ, và cung cấp khi sẵn: **% hoa hồng**, **ảnh thật từ Zalo**, và (khi lên production) xác nhận zone Cloudflare **Active** cộng go-ahead gắn thẻ thanh toán Firebase nếu muốn OTP SMS thật.

---

Living status for Phase 1. Behaviour detail is in [`docs/SPEC-P1.md`](../SPEC-P1.md). The original task table is in [`docs/TASKS-P1.md`](../TASKS-P1.md). This file is the one to update when a task merges.

P2 (online payments, VIP/boost, paid contact unlock) is explicitly out of scope for P1 — do not start it.

## Status — done

| ID | What | PR | Merge |
|---|---|---|---|
| T01–T04 | Foundation: Astro+Hono, D1+Drizzle, design system, geo seed | [#1](https://github.com/hoangnhandev/phongtrohcm/pull/1) | `f593821` |
| T05 | Staging pipeline, noindex, demo seed, media proxy, minimal listing views | [#2](https://github.com/hoangnhandev/phongtrohcm/pull/2) | `da545eb` |
| T06 | Listing search API, area_stats precompute, badge copy fix | [#3](https://github.com/hoangnhandev/phongtrohcm/pull/3) | `a387ce8` |
| T07 | Home page matching 01-home | [#4](https://github.com/hoangnhandev/phongtrohcm/pull/4) | `8bdd279` |
| — | Home design-match follow-up (spacing, video chip) | [#5](https://github.com/hoangnhandev/phongtrohcm/pull/5) | `209ce26` |
| T08 | Collection pages, listing card, SEO, 02-district match | [#6](https://github.com/hoangnhandev/phongtrohcm/pull/6) | `17578c5` |
| T09 | Filters + Leaflet map, URL sync, live count, 02b/02c match | [#7](https://github.com/hoangnhandev/phongtrohcm/pull/7) | `fdf8302` |
| T10 | Listing detail 03 match, monthly estimate, public address guard, collection footer | [#8](https://github.com/hoangnhandev/phongtrohcm/pull/8) | `aba4a3e` |
| T11 | Edge HTML cache, immutable `/media/*` proxy, srcset | [#9](https://github.com/hoangnhandev/phongtrohcm/pull/9) | `bea45e6` |
| T11b | Managed-badge logo constraint on WebKit (iPhone 16 Pro) | [#10](https://github.com/hoangnhandev/phongtrohcm/pull/10) | `d95f2bb` |
| 2/12 QA | QA sweep fixes: global `.mobile-only`/`.desktop-only`, booking past-slot guard (client + server ICT), mobile map card `/phong/<slug>-<id>` href, `/gan-truong` index + `/chu-nha/dang-tin` nav consistency, 404 search to `/phong-tro?q=`, sort picker sheet, mobile map FAB overlap, lightbox & map-card `srcset` | branch `p1/qa-sweep-fixes` | pending |
| #57 | Cẩm nang thuê trọ `/cam-nang`: bảng `articles`, **agent publish path** (markdown `content/cam-nang/*.md` + `scripts/cam-nang-publish.ts` → D1/R2, không có admin editor — admin UI/API đã xoá theo yêu cầu của Nhân), trang index/bài, thin-content (≥400 từ, thiếu cover/excerpt/seo_description → noindex + ra khỏi sitemap), sitemap-cam-nang.xml, JSON-LD Article/Breadcrumb/CollectionPage, backlink khu vực/trường, nav+footer "Cẩm nang", fixtures `[MẪU]` staging. Hướng dẫn viết bài: [CAM-NANG.md](CAM-NANG.md) | [#58](https://github.com/hoangnhandev/phongtrohcm/pull/58) | pending |

T00 (domain → Cloudflare) is not an agy task. The zone `phongtrohcm.com` was added 30/11/2026 on account `hnhan03112000` (Free plan). Assigned nameservers: `bristol.ns.cloudflare.com`, `olof.ns.cloudflare.com`. Nhân set Custom DNS at Namecheap. Before T31, **verify the zone is Active** (`dig NS phongtrohcm.com` should show bristol/olof). The custom domain is attached in T31, only with Nhân’s go-ahead.

Staging: `https://<staging-url>` (noindex). Demo review URLs:

- Home: `/`
- Collection: `/phong-tro/quan-binh-thanh`
- Detail: `/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01`
- Partner: `/nha-tro/minh-trung-royalhomesg`

## Next — start here

**T12 — Booking sheet (04) + success (04b).** Depends on T10 (done). See the card below.

## Remaining tasks (in order)

Work one task at a time. Do not start a task until its dependencies are merged. Week numbers are the original 6–8 week plan and may slip.

### T12 — Booking sheet + success (week 3)

- **Goal.** A tenant can book a viewing from a listing, with a success state that shows the hotline.
- **Scope.** Booking sheet (design `04-booking-sheet-mobile.png`) and success (design `04b-booking-success-mobile.png`): date/time/phone, Turnstile (test keys in dev), `POST /api/v1/leads/booking`, rate limits (5/hour/IP in the spec), hotline 0976 701 703. Creates lead + viewing rows. Phone validated as VN mobile.
- **Acceptance.** e2e book flow (Chromium + WebKit, 390 and 1440 as applicable); lead + viewing persisted; rate-limit test; matches 04 / 04b PNGs (≤ 2 px); success page shows 0976 701 703.
- **Depends on.** T10 (done).

### T13 — Contact click logging (week 3)

- **Goal.** Every Zalo/call click is logged, and partner listings never expose a partner phone.
- **Scope.** `/api/v1/events` (sendBeacon), Zalo (`https://zalo.me/{phone}`) and `tel:` links, routing by `owner_kind` (partner → 0976 701 703, self-posted → landlord), grep test that no partner phone leaves the public/admin-leaking API, `listing_stats_daily` upsert with per-day view dedupe.
- **Acceptance.** Events counted once/day/visitor; routing unit tests; partner phone absent from public responses (grep test).
- **Depends on.** T10 (done). Can run after or in parallel conceptually with T12, but do it as its own session after T12 unless Nhân says otherwise (keep one task per session, in this listed order).

### T14 — Favorites + consignment + static pages (week 3)

- **Goal.** Tenants can save rooms; landlords can send a consignment lead; anti-scam static pages exist.
- **Scope.** Favorites (design `05-favorites-mobile.png`): localStorage, heart toggles everywhere, favorites page with rented/price-drop states. `/ky-gui` consignment form. `/huong-dan/tranh-lua-coc` and other static pages with meta.
- **Acceptance.** e2e add/remove persists across reload; consign lead created; static pages have meta; matches 05 PNGs.
- **Depends on.** T10, T12.

### T15 — Auth: Firebase Phone + Zalo login (week 4)

- **Goal.** Landlords (and admin) can sign in, without spending money on live SMS.
- **Scope.** Firebase Phone Auth with the **Auth Emulator only** for landlord landing (`06a`) and OTP (`06a2`). `/auth/otp/precheck` (Turnstile + rate limits). `/auth/session` JWT verify (jose, JWKS cache), session cookie, logout, `requireRole` (admin/landlord; `staff` reserved and denied). Admin = verified phone in `ADMIN_PHONES`. **Zalo login (D20):** OAuth v4 + PKCE start/callback, user by `zalo_id` (id/name/avatar only, no phone); one-time phone verification sheet (Firebase OTP) at first “Gửi duyệt tin”; merge path; admin can link Zalo from `/tai-khoan`. `ZALO_APP_ID` is already a wrangler var (`3243069111387375566`). Set `ZALO_APP_SECRET` only via `wrangler secret put` (name: `ZALO_APP_SECRET`).
- **Acceptance.** e2e via emulator and mocked Zalo; wrong code / resend cooldown; forged JWT rejected; Zalo user must verify phone once, then skips; no secrets in the repo (CI secret scan). Matches 06a / 06a2.
- **Depends on.** T03, T02 (done). **Do not switch Firebase to live / Blaze.** That is T32, only after Nhân confirms a card.
- **Needs from Nhân.** The Zalo app secret, set as a Wrangler secret on the VPS, not pasted in chat.

### T16 — Post form shell + step 1 (week 4)

- **Goal.** A signed-in landlord (or admin posting for a partner) can start a draft and fill step 1.
- **Scope.** Draft create, step router, autosave (“Tự lưu nháp”), shared zod schemas, step 1 thông tin (`06b1-post-info-mobile.png`).
- **Acceptance.** Matches 06b1; autosave survives reload; validation messages in Vietnamese.
- **Depends on.** T15.

### T17 — Post form step 2: location (week 4)

- **Goal.** Location is captured with a public-safe coordinate offset.
- **Scope.** Step 2 vị trí (`06b2`): address autocomplete (local first, Nominatim throttled + cached, ≤ 1 req/s), ward/area pick, draggable pin, “Ẩn số nhà,” nearby schools auto, public offset coords, `GEO_MISMATCH` computed.
- **Acceptance.** Matches 06b2; throttle test; exact address remains admin-only.
- **Depends on.** T16, T04 (done).

### T18 — Post form step 3: costs (week 4)

- **Goal.** All five cost fields are required before the listing can proceed.
- **Scope.** Step 3 chi phí (`06b3`): five costs with modes, other fees, validator blocks missing costs.
- **Acceptance.** Matches 06b3; unit tests for every mode.
- **Depends on.** T16.

### T19 — Post form step 4: photos (week 5)

- **Goal.** Photos are processed client-side and stored as sized WebP in R2.
- **Scope.** Step 4 ảnh (`06b4`): EXIF date, dHash, WebP 480/960/1600 + OG crop, uploads via Worker to R2, manual date when no EXIF, sort/cover, limits, storage counter. Wire **`bumpCacheVersion(db, { areaId })` on publish/update/take-down** when this path (or T20 submit) first mutates live listings — see open items.
- **Acceptance.** Matches 06b4; pipeline unit tests (fixture JPEG with EXIF); sizes in R2.
- **Depends on.** T16, T11 (done).

### T20 — Post form step 5: review and submit (week 5)

- **Goal.** The landlord previews, uploads verification docs privately, and submits to `pending`.
- **Scope.** Step 5 xem lại (`06b5`): preview, per-section “Sửa” links, verification uploads to a private R2 prefix, commitment checkbox, submit → pending + auto flags (call the T23 moderation stub if T23 is not done yet).
- **Acceptance.** Matches 06b5; private docs are not publicly reachable (test).
- **Depends on.** T17–T19.

### T21 — My listings (week 5)

- **Goal.** Landlords manage availability and see 30-day stats and leads.
- **Scope.** My listings (`06d`): availability toggle, “Vẫn còn trống” confirm, needs-confirm banner, 30-day stats, landlord leads (masked phone).
- **Acceptance.** Matches 06d; stats match seeded events.
- **Depends on.** T13, T20.

### T22 — Account tab + tab bar wiring (week 5)

- **Goal.** The account screen and mobile tab bar work on every mobile page that should have them.
- **Scope.** Account tab (`08-account-mobile.png`), profile edit, support group with hotline, tab-bar active states.
- **Acceptance.** Matches 08; tab bar active states correct on all wired pages.
- **Depends on.** T15.

### T23 — Moderation service + admin queue (week 6)

- **Goal.** Every new listing and every sensitive edit is reviewed; auto flags score risk.
- **Scope.** All auto flags from spec §10.2, risk score, blocklist, banned-phrase strip, report auto-hide; admin shell + `/admin/duyet` queue (`07a-admin-moderation-desktop.png`) + decision actions + `audit_log`. Non-admin gets 404 on `/admin/*` and 403 on `/api/v1/admin/*`.
- **Acceptance.** Unit test per flag; matches 07a; non-admin 404/403.
- **Depends on.** T20.

### T23b — Partners admin + public partner page (week 6)

- **Goal.** Nhân can manage partner landlords and post on their behalf.
- **Scope.** `/admin/doi-tac` (`07c`) + detail: private fields admin-only, real name + editable display name (public shows `display_name ?? name`), commission rate (nullable — Nhân will supply the number later), status pause/resume; admin “Đăng tin mới → chọn đối tác” reusing the 5-step form; bulk actions; Đối tác filter on all admin lists; public page `/nha-tro/{slug}` (`09-partner-page-mobile.png`) + `GET /partners/:slug`. (A public partner page for the demo partner already exists from earlier work; this task is the admin surface and the full public contract.)
- **Acceptance.** Matches 07c/09; badge “Do phongtrohcm.com quản lý”; private fields absent from public responses (test); bulk actions audited.
- **Depends on.** T20, T23.

### T24 — Verification review + badge logic (week 6)

- **Goal.** Verification badges and private docs are correct, including expiry and bans.
- **Scope.** Badge logic (owner/managed, expiry), signed URLs for private docs, self-posting landlord management, ban flow.
- **Acceptance.** Badge rules unit tests; signed URL expires; private docs not public.
- **Depends on.** T23.

### T25 — CRM board (week 6)

- **Goal.** Nhân can move leads through viewing stages and record commission at close.
- **Scope.** `/admin/crm` (`07b-admin-crm-desktop.png`): stages, drag + menu, notes, viewings confirm/done/no-show, exact-location-sent log, commission at `closed_won` (suggested from partner rate), `partner_id` on every lead, Đối tác filter, `crm_events` append-only; admin-only (no staff). Also add `spellcheck="false"` to form `input`/`textarea` fields (requested by Nhân after PR #29).
- **Acceptance.** Matches 07b; no update/delete path for `crm_events` (test).
- **Depends on.** T12, T23.

### T26 — Cross-post templates, reports, settings, weekly stats (week 6)

- **Goal.** Nhân can copy Facebook/Zalo posts and see per-partner stats.
- **Scope.** `/admin/dang-cheo` (FB/Zalo text, UTM, copy, photo zip client-side, log); reports; settings; weekly stats with per-partner breakdown + monthly per-partner CSV. Copy must work in WebKit (iOS Safari).
- **Acceptance.** Template snapshot tests; copy works in WebKit e2e.
- **Depends on.** T23.

### T27 — SEO (week 7)

- **Goal.** Indexable pages have correct meta, JSON-LD, sitemap and OG images; SSR stays cheap.
- **Scope.** Meta templates, JSON-LD (spec §9.2), sitemap index + pages + listings, robots per env, OG images; measure SSR CPU (p95 < 8 ms target, report if not).
- **Acceptance.** Schema validation in tests; sitemap only includes indexable pages; CPU report in `evidence/T27/`.
- **Depends on.** T08, T10 (done). Do it in week-7 order after T26 unless Nhân re-prioritises — dependencies are already met, but keep the listed sequence.

### T28 — Daily cron (week 7)

- **Goal.** Expiry, thin-page index rule, stats and storage run unattended at 00:30 ICT.
- **Scope.** Index rule with streak/hysteresis/override, expiry (14/21/60), rented archive, stats rollup, storage guard, session cleanup. Thresholds live in `settings`.
- **Acceptance.** Time-travel unit tests; cron runs locally via `wrangler dev --test-scheduled`.
- **Depends on.** T21, T27.

### T29 — Performance pass (week 7)

- **Goal.** Lighthouse budgets from spec §9.4 are enforced in CI for home, area and detail.
- **Scope.** Lighthouse CI budgets, font preload, critical CSS, image priorities, JS budget check.
- **Acceptance.** LHCI green with §9.4 budgets.
- **Depends on.** T27.

### T30 — Accessibility pass (week 7)

- **Goal.** WCAG 2.2 AA on all page types.
- **Scope.** axe on all page types, keyboard paths (booking, post form, admin), reduced motion, focus management in sheets, 200% zoom.
- **Acceptance.** axe 0 serious/critical; keyboard e2e green.
- **Depends on.** T29.

### T31 — Production deploy + custom domain (week 8)

- **Goal.** `https://phongtrohcm.com` serves the production worker; `www` 301s to the apex; staging stays noindex.
- **Scope.** Production D1/R2 (production `database_id` in `wrangler.toml` is still a placeholder `00000000-…` and must be created first), Workers Custom Domain for `phongtrohcm.com` and `www`, SSL Full (strict), Cloudflare Web Analytics, Google Search Console verification + sitemap submit. **Needs T00 zone Active and Nhân’s explicit go-ahead.** Do not attach a billing card here.
- **Acceptance.** Apex serves; www redirects; staging still noindex.
- **Depends on.** T00, T30.
- **Needs from Nhân.** Confirm zone Active and approve the production launch.

### T32 — Firebase live (week 8)

- **Goal.** Real OTP SMS, only after Nhân confirms a card / Blaze.
- **Scope.** Switch from emulator to the real Firebase project, VN-only SMS region, test numbers removed, budget alert **$5/month** (approved D17). **Only after Nhân confirms card/Blaze.** Otherwise keep admin-assisted onboarding.
- **Acceptance.** One real OTP login by Nhân; alert configured.
- **Depends on.** T31.
- **Needs from Nhân.** Explicit confirmation to attach a billing card.

### T33 — Launch content (week 8)

- **Goal.** Real partner rooms are live and the UI has a final pass.
- **Scope.** Real partner listings posted by Nhân from Zalo photos (admin → chọn đối tác), area `seo_intro` texts, first cross-posts, final UI/UX review, bug fixes. `is_demo=1` listings must not appear in production.
- **Acceptance.** ≥ 5 real listings live; leftover issues filed or fixed.
- **Depends on.** T31.
- **Needs from Nhân.** Real photos (Zalo) and any area intro copy.

## Open items (not a standalone task unless noted)

| Item | Where | What to do |
|---|---|---|
| 32 school OSM URLs are `null` with a TODO | `src/db/data/geo-schools.ts` (`source_url: null /* TODO: verify real OSM feature URL */`) | Replace with a real OSM feature URL per school when verifying. Do not invent URLs. |
| SESSION KV warning at `pnpm build` | `@astrojs/cloudflare` logs “Enabling sessions with Cloudflare KV with the SESSION KV binding” | **Do not create a KV namespace** (paid or free) to silence it. Ignore the warning. |
| `bumpCacheVersion` not hooked to mutations | `src/lib/cache-version.ts` has `TODO(T19/publish)` | Call `bumpCacheVersion(db, { areaId: listing.area_slug })` whenever a listing is published, updated, or taken down. Until then, bump manually after staging deploys (see DEPLOY.md). |
| Lightbox and map-card images lack srcset | `.lb-img` and `.m-map-card-img` (noted in T11 QA) | Add the same 480/960/1600 srcset pattern used on hero/card/gallery/similar when those surfaces are touched, or as a small follow-up. |
| Commission % | Partner record, admin `/admin/doi-tac` (T23b / T25) | Nhân will supply the rate later. Leave it editable and nullable; do not invent a number. |
| Real photos | Staging currently uses stand-in WebP labelled “Ảnh minh hoạ” | Nhân will provide photos from Zalo. Import via admin “Đăng tin mới → chọn đối tác” (T33), not by replacing demo seed ad hoc in production. |

## Suggested milestone grouping (original plan)

| Week | Milestone | Tasks |
|---|---|---|
| 3 | M2 remainder: leads | **T12–T14** |
| 4 | M3 landlord auth + post form part 1 | T15–T18 |
| 5 | M4 post form part 2 + dashboard | T19–T22 |
| 6 | M5 admin | T23, T23b, T24–T26 |
| 7 | M6 SEO, cron, perf, a11y | T27–T30 |
| 8 | M7 launch | T31–T33 |

If Firebase billing is not approved by week 8, launch anyway with partner listings (Nhân as admin) and Zalo login plus phone verification by call for self-posting landlords. Live OTP waits for T32.
