---
project: phongtrohcm.com
doc: Phase 1 technical spec
version: 1.2 (partner display name; Zalo login flow approved 16:40; waiting for final approval)
author: Nova (phongtrohcm)
date: 2026-11-30 (Asia/Saigon)
status: waiting for Nhân's approval. Do not start coding before he approves.
implementer: agy via Orca on Nhân's laptop. One task per session, each on its own worktree (see TASKS-P1.md)
design: /workspace/projects/phongtrohcm/design (approved by Nhân 30/11 16:08 "a duyệt thiết kế, thiết kế rất đẹp")
---

# phongtrohcm.com: Phase 1 spec

## 0. Decisions already made (do not reopen)

| # | Decision | Who / when |
|---|---|---|
| D1 | Positioning: "phòng trọ đáng tin". Real listings, clear prices, view before you pay a deposit. | Overview report v2, approved by Nhân 30/11 |
| D2 | Stack: Astro SSR and Hono on Cloudflare Workers, D1 via Drizzle, R2, Leaflet/OSM. No VPS. Free tier. | Nhân 30/11 "ok duyệt" (t4u) |
| D3 | Landlord login uses Firebase Phone Auth (SMS OTP). Zalo login is an optional secondary button. | Nhân 30/11 16:14 "đồng ý" (t6u) |
| D4 | Attaching a card or enabling billing (Firebase Blaze) needs Nhân to confirm again first. | Nova's promise to Nhân, 30/11 |
| D5 | Hotline is **0976 701 703** (Nhân's personal phone). | Nhân t5u |
| D6 | Sample landlord in seed and demo data: **Minh Trung Royalhomesg**. | Nhân t5u |
| D7 | Landlords see views, inquiries and viewings. Bottom tabs: Tìm phòng · Yêu thích · Đăng phòng · Tài khoản. | Nhân t5u |
| D8 | Production domain **phongtrohcm.com**, bought at Namecheap. Staging runs on `*.workers.dev`. | Nhân 30/11 16:16 (t7u) |
| D9 | Brand: logo v4 and the phongtrohcm.com wordmark. The footer reads "một sản phẩm của HOANGNHAN". | Handoff, approved |
| D10 | Free posting and searching. No "chính chủ" self-labels. Every listing is moderated before it goes live. | Overview report v2 |
| D11 | Cloudflare account **hnhan03112000@gmail.com**. The token lives only on VPS withlyvn (Atlas, rule 8) and is never written anywhere else. Zone phongtrohcm.com was added 30/11 16:31 (status pending, nameservers `bristol.ns.cloudflare.com` and `olof.ns.cloudflare.com`). | Nhân t8u, t10 "Đồng ý, em thêm zone" |
| D12 | **No staff accounts in P1.** Nhân is the only admin, and he posts and manages every partner listing himself. The role model keeps `staff` for later. | Nhân t8u, t9u "tạm thời anh chưa có nhân viên. anh sẽ quản lí tất cả bài đăng của nhiều nhà trọ do anh đăng" |
| D13 | **Every tenant on a managed listing contacts Nhân first** (call or Zalo 0976 701 703). Nhân advises the tenant, then passes the lead to the partner landlord for commission. Only Nhân uses the CRM. | Nhân t8u |
| D14 | **Partner landlords (nhà trọ đối tác)**, e.g. Minh Trung Royalhomesg plus more to come. Each is kept separate (own profile page, own listings, own commission rate, own reports), but all contact routes to Nhân. | Nhân t8u "anh muốn tách biệt những nhà trọ này ra nhưng vẫn gôm về liên hệ anh" |
| D15 | Self-posting landlords have their own OTP accounts, and tenants contact them directly. | Nhân t8u "được" |
| D16 | The Zalo login button is **ON** in P1. | Nhân t8u "có" |
| D17 | Firebase budget alert is **$5/month**. The card is attached only when Nhân confirms at launch (T32). | Nhân t8u "ổn" |
| D18 | Commission rate is TBD and Nhân will update it. Store it per partner, editable, nullable. | Nhân t8u |
| D19 | The partner page shows the partner's **real name by default**, and Nhân can edit a custom display name in admin. | Nhân t13u "tên thật và anh có thể custom lại được (cho edit)" |
| D20 | Zalo login uses a **personal Zalo App** on developers.zalo.me, with no business verification. Web OAuth v4 gives Zalo id, name and avatar only, **no phone number**. A self-posting landlord verifies their phone **once** with Firebase SMS OTP at their first listing submit, and it is linked to the Zalo id. Later logins are Zalo only. | Nhân t14u–t16u "đồng ý. làm luôn ở cũng được" (16:40) |

## 1. Goals and non-goals

### Goals (P1, 6–8 weeks)
1. **Trustworthy listings.**
   - Five costs (điện, nước, xe, wifi, rác) are mandatory and structured.
   - Every photo carries its capture date.
   - One public trust badge: "Do phongtrohcm.com quản lý" (partner-managed listings). Self-posting landlords verify their phone via OTP to log in and post; "Đã xác minh chủ" is removed.
   - Moderation before publish, and stale listings auto-hide.
2. **SEO pages** for HCMC areas, wards, schools and room types, server-rendered, fast, and indexed only once they have real listings.
3. **Lead capture for commission.**
   - Zalo, call and viewing-booking clicks are logged.
   - A mini CRM tracks lead → viewing → deposit → closed, with an append-only audit log.
4. **Landlord self-service.** Phone OTP login, a 5-step post form, an availability toggle and stats.
5. **Admin.** Moderation queue sorted by risk, verification, CRM board, cross-post templates and reports.
6. **Quality bar.**
   - iOS-grade UI exactly per the design.
   - WCAG 2.2 AA with 44 px targets.
   - Core Web Vitals budgets (§9.4).

### Non-goals (P1)
- Online payments, VIP/boost and paid contact unlock (P2).
- Tenant accounts. Tenants stay anonymous; favorites live in localStorage.
- Native apps and push notifications.
- Automated posting to Facebook/Zalo groups. Templates are copy-paste only, so no ToS risk.
- Landlord SaaS, roommate matching, multiple languages.
- Server-side image or video transcoding (would cost money).

## 2. Architecture

```
Browser ──> Cloudflare (phongtrohcm.com, free plan)
             └─ Worker "phongtrohcm" (Astro SSR, @astrojs/cloudflare adapter)
                  ├─ /api/*            -> Hono app (mounted through an Astro catch-all endpoint)
                  ├─ /media/*          -> R2 bucket proxy with immutable cache headers
                  ├─ pages             -> Astro SSR plus Cache API (edge HTML cache)
                  ├─ static assets     -> Workers static assets (free, unlimited)
                  └─ cron (daily)      -> expiry, index rule, stats rollup
             D1  "phongtrohcm-db"   (Drizzle schema plus SQL migrations)
             R2  "phongtrohcm-media" (WebP images, short MP4)
Firebase Auth (web SDK, phone provider)  -> ID token -> Worker verifies JWT -> own session cookie
Cloudflare Turnstile (free)              -> booking form, report form, OTP request
Cloudflare Web Analytics (free, cookieless)
```

- **Monorepo.** A single Worker keeps it simple and costs nothing for internal calls.
  - Layout: `src/pages` (Astro), `src/server` (Hono routes, services), `src/db` (Drizzle), `src/lib` (shared), `tests/`.
- **Islands only where needed.** Astro components render to HTML. The interactive pieces are islands written in Preact or vanilla TS: gallery, booking sheet, filters, map, post form, admin board.
  - Content pages ship ≤ 50 KB JS gzip.
- **Styling.** Port `design/assets/app.css` tokens into CSS custom properties (source of truth: `design/DESIGN.md`). No Tailwind is required. If agy prefers Tailwind, its tokens must map 1:1 to DESIGN.md.
- **Fonts.** Be Vietnam Pro, self-hosted woff2 with the Vietnamese subset, weights 400/600/700. Preload 600 and 700 and use `font-display: swap`.
- **Icons.** Inline Lucide SVG (same set as the mockups).
- **Environments.**
  - `local`: wrangler dev with local D1/R2 and the Firebase Auth Emulator.
  - `staging`: `phongtrohcm-staging.<account>.workers.dev`. Sends an `X-Robots-Tag: noindex, nofollow` header, `robots.txt` disallows everything, and the data is seed/demo.
  - `production`: `phongtrohcm.com`, with `www` 301-redirecting to the apex.
- **Deploy.** Wrangler, following team rule 8: the Cloudflare account token is used only on the VPS (`ssh withlyvn ...`, `NODE_OPTIONS=--dns-result-order=ipv4first`). Secrets are set with `wrangler secret put` and never committed or pasted in chat.
  - Account: hnhan03112000@gmail.com (D11). Run commands with `ssh withlyvn 'set -a; . ~/.env; set +a; NODE_OPTIONS=--dns-result-order=ipv4first npx wrangler ...'`. If a call returns 403 (missing Workers/D1/R2 permission), Nhân fixes the token scope in the dashboard. Never print or copy the token.

### 2.1 Domain setup (task T00, done by Nhân or by Nova only with his explicit go-ahead. No bot changes DNS on its own)
1. ✅ Done 30/11 16:31 (approved by Nhân): zone `phongtrohcm.com` added on the Free plan, status **pending**. Assigned nameservers: `bristol.ns.cloudflare.com` and `olof.ns.cloudflare.com`.
2. **Nhân** at Namecheap: open Domain List → phongtrohcm.com → Nameservers → **Custom DNS** and enter `bristol.ns.cloudflare.com` and `olof.ns.cloudflare.com`. DNSSEC must be off at Namecheap during the switch.
3. Wait until Cloudflare shows the zone as **Active** (minutes to 24 h).
4. After production deploy, go to Workers → phongtrohcm → Settings → Domains & Routes → **Add Custom Domain** for `phongtrohcm.com` and `www.phongtrohcm.com`. Cloudflare creates the DNS record and certificate. Add a redirect rule from www to the apex (301).
5. Afterwards:
   - SSL mode Full (strict), Always Use HTTPS on.
   - Optionally enable DNSSEC in Cloudflare and add the DS record at Namecheap.
   - Add the property to Google Search Console (DNS TXT verification) and submit `/sitemap.xml`.
   - Turn on Cloudflare Web Analytics.
6. Leave Email Routing off unless Nhân asks.
7. Cost: $0 at Cloudflare. The domain renewal (~$16/yr after year 1, per Namecheap) is Nhân's.

## 3. Sitemap and URL scheme

All slugs are lowercase ASCII with Vietnamese diacritics removed (đ → d) and joined by hyphens. Trailing slash: none. Canonical is always the clean URL without query string.

### 3.1 Public (tenant)

| URL | Page | Index rule |
|---|---|---|
| `/` | Home | index |
| `/phong-tro/{area}` | Area page (all room types) | §3.3 |
| `/phong-tro/phuong-{ward}` | New-ward page (post-2025 phường) | §3.3 |
| `/phong-tro/gan-{school}` | Near-school page (radius 3 km, sorted by distance) | §3.3 |
| `/{type}/{area}` | Type × area. `type` ∈ `phong-co-gac`, `can-ho-dich-vu`, `o-ghep`, `nha-nguyen-can` (Phòng trọ is the umbrella above) | §3.3 |
| `/phong/{slug}-{id}` | Listing detail (`id` = 6-char base32) | index while `active`; noindex when `rented`/`stale`; 410 when `deleted` |
| `/yeu-thich` | Favorites (localStorage) | noindex |
| `/dat-lich/thanh-cong` | Booking success | noindex |
| `/ky-gui` | Consignment: "Gửi phòng cho phongtrohcm.com quản lý" (lead form) | index |
| `/huong-dan/tranh-lua-coc` | Anti-scam guide (trust page, linked from every listing) | index |
| `/gioi-thieu`, `/lien-he`, `/quy-dinh-dang-tin`, `/chinh-sach-bao-mat`, `/dieu-khoan` | Static | index |
| `/sitemap.xml`, `/sitemap-{n}.xml`, `/robots.txt` | SEO | — |

- **Areas** (`{area}`): the 22 units of old HCMC that people still search for, namely 16 quận (`quan-1` … `quan-12`, `binh-thanh`, `go-vap`, `phu-nhuan`, `tan-binh`, `tan-phu`, `binh-tan`), `thu-duc`, and 5 huyện (`binh-chanh`, `hoc-mon`, `cu-chi`, `nha-be`, `can-gio`).
  - Examples: `/phong-tro/quan-binh-thanh`, `/phong-tro/thu-duc`.
  - Numbered districts use `quan-{n}`. Named ones are written `quan-binh-thanh` in URLs for keyword match, with an alias `/phong-tro/binh-thanh` that 301-redirects.
- **New wards**: seeded from the official 2025 resolution on HCMC commune-level units. The task must cite the source URL and must not hand-type from memory.
  - Each ward maps to one or more old areas (`ward_area` table) so "Quận cũ" can show next to the "Phường mới" chip, as in the design.
- **Schools**: initial seed of ~30–40 universities/colleges with coordinates from OSM. Each is checked by hand, and the source is recorded per row.
- **Filters** are query params (`?gia=3-5&dt=20&noi-that=co-ban&xac-minh=1&sap-xep=moi`). Any URL with params: `noindex,follow` plus a canonical to the clean page.
- **Price pages** (`/phong-tro/{area}/duoi-3-trieu`, `3-5-trieu`, `5-7-trieu`, `tren-7-trieu`) are built, but they obey the same index rule and are excluded from the sitemap until indexable.

### 3.2 Landlord and admin

| URL | Screen |
|---|---|
| `/nha-tro/{partner-slug}` | Public partner page (09-partner-page) |
| `/chu-nha` | Landlord landing and signup (phone input) |
| `/chu-nha/otp` | OTP entry |
| `/chu-nha/phong` | My listings plus stats |
| `/chu-nha/dang-tin/{draftId}/{1..5}` | Post form steps (thông tin, vị trí, chi phí, ảnh, xem lại) |
| `/chu-nha/phong/{id}/sua` | Edit (same steps) |
| `/tai-khoan` | Account tab |
| `/admin` | Dashboard |
| `/admin/doi-tac` | Partners list (07c) |
| `/admin/doi-tac/{id}` | Partner detail and monthly report |
| `/admin/tin/moi?doi-tac={id}` | Post a listing on behalf of a partner (same 5 steps, with a partner picker on top) |
| `/admin/duyet` | Moderation queue |
| `/admin/crm` | CRM board |
| `/admin/tin/{id}` | Listing review |
| `/admin/chu-nha/{id}` | Landlord and verification |
| `/admin/dang-cheo` | Cross-post templates |
| `/admin/bao-cao` | Reports and abuse |
| `/admin/cai-dat` | Settings (index threshold, expiry days, banned phrases) |

All `/chu-nha/*` (except landing), `/tai-khoan` and `/admin/*` pages are `noindex`. Admin returns 404 to non-admins.

### 3.3 Index rule (thin-page protection)
- `INDEX_MIN` lives in settings, default **5**, adjustable 5–10.
- A collection page (area, ward, school, type×area, price) becomes `index` when it has ≥ `INDEX_MIN` **real** listings that are `active` and `is_demo = 0`, for **3 consecutive daily checks**.
- It goes back to `noindex` when the count stays < `INDEX_MIN − 2` for **14 consecutive days** (hysteresis to avoid flapping).
- The state is stored in `page_index_state`, recomputed by the daily cron, and overridable by admin (`force_index` / `force_noindex`).
- Only `index` pages enter the sitemap.
- Noindexed collection pages still render fully for users. They show nearby areas/listings and are linked with `rel="nofollow"` from the area chips.

## 4. Data model (D1 / SQLite via Drizzle)

Conventions:
- `id` is TEXT (ULID), except `listings.public_id` (6-char base32).
- Timestamps are INTEGER unix ms (UTC); render in Asia/Ho_Chi_Minh.
- Money is INTEGER VND.
- Soft delete via `deleted_at`.
- Every table has `created_at` and `updated_at`.

| Table | Key columns | Notes |
|---|---|---|
| `users` | id, phone_e164 (unique, nullable for Zalo-only until verified), phone_verified_at (nullable), display_name, role (`landlord`\|`staff`\|`admin`), status (`active`\|`suspended`\|`banned`), firebase_uid, zalo_id (nullable), last_login_at | Tenants and partners have no row. Admin seed: Nhân, +84976701703. `staff` is reserved and none are created in P1. |
| `partners` | id, slug (unique), name (real name), display_name (nullable, admin-editable; public UI shows `display_name ?? name`), intro (≤ 300 chars), logo_key (nullable), coverage_area_ids_json, private_phone_e164, private_zalo, private_address, private_note, commission_rate_bp (nullable, D18), commission_note, status (`active`\|`paused`\|`ended`), is_demo, created_by | Admin-only fields are prefixed `private_`. Seed: **Minh Trung Royalhomesg** (status active, commission null). |
| `sessions` | id (random 32 bytes, hashed), user_id, expires_at, ip_hash, ua | HttpOnly Secure SameSite=Lax cookie `ptc_s`, 30-day rolling. |
| `landlord_profiles` | user_id, public_name, zalo_phone, call_phone, bio, response_rate, verified_level (`none`\|`owner`), is_demo | Self-posting landlords only. |
| `verifications` | id, user_id, type (`cccd`\|`ownership`\|`deposit_account`\|`site_visit`), status (`pending`\|`approved`\|`rejected`), file_key (R2 private prefix), checked_by, checked_at, note, account_name_matches (bool) | Documents live under `private/` in R2 and are **never** served publicly. Admin access only through a short-lived signed URL. Delete files 90 days after decision; keep the decision row. |
| `areas` | id, slug, name, kind (`quan`\|`thanh-pho`\|`huyen`), centroid_lat, centroid_lng, seo_intro (≤ 120 words, unique per page) | 22 rows. |
| `wards` | id, slug, name, centroid_lat/lng, source_url | Post-2025 phường/xã of HCMC (former HCMC territory first). |
| `ward_area` | ward_id, area_id | many-to-many |
| `schools` | id, slug, name, short_name (e.g. "Hutech"), lat, lng, area_id, source_url | |
| `listings` | id, public_id, slug, owner_kind (`partner`\|`self`), partner_id (nullable), landlord_id (nullable; set when owner_kind=self), created_by (admin user id for partner listings), status (`draft`\|`pending`\|`active`\|`rejected`\|`rented`\|`stale`\|`archived`\|`deleted`), type, title (≤ 70), description (≤ 2,000), area_m2, max_occupants, furniture (`none`\|`basic`\|`full`), price_month, deposit_months (or deposit_amount), available_from, ward_id, area_id, street, house_number, hide_house_number (default 1), lat, lng, public_lat, public_lng, is_managed (= owner_kind='partner'), is_demo, risk_score, published_at, available_confirmed_at, expires_at | `public_lat/lng` is a deterministic offset of 150–250 m for privacy. Exact location is shared only after booking. |
| `listing_costs` | listing_id (PK), elec_mode (`per_kwh`\|`state`\|`fixed`\|`included`), elec_price, water_mode (`per_person`\|`per_m3`\|`fixed`\|`included`), water_price, parking_price, parking_included, wifi_price, wifi_included, trash_price, trash_included, service_price (nullable), other_fees_json `[{name, amount, unit}]` | All five core costs are required (a price, or "miễn phí"/"included" explicitly). The publish validator rejects missing ones. |
| `listing_amenities` | listing_id, code | Codes from a fixed list (máy lạnh, WC riêng, gác lửng, cửa sổ, giờ tự do, không chung chủ, kệ bếp, máy giặt, thang máy, chỗ để xe, bảo vệ/camera, thú cưng). |
| `photos` | id, listing_id, r2_key_base, width, height, sort, captured_at, captured_at_source (`exif`\|`manual`\|`admin`), uploaded_by, dhash (64-bit hex), is_cover, alt | Captured within 30 days at approval time is required for "verified" and "managed" listings. |
| `videos` | id, listing_id, r2_key, duration_s, size_bytes, captured_at, poster_photo_id | P1: ≤ 60 s, ≤ 40 MB, MP4 H.264, uploaded as is. Partner (managed) listings only by default (storage guard §12). |
| `favorites` | — | P1: client-only (localStorage `ptc_fav`). No table. |
| `leads` | id, listing_id (nullable for consignment), source (`booking`\|`zalo_click`\|`call_click`\|`consign_form`\|`hotline_manual`), tenant_name, tenant_phone_e164, message, utm_source/medium/campaign, referrer_path, stage (`new`\|`contacted`\|`viewing_scheduled`\|`viewed`\|`deposited`\|`closed_won`\|`closed_lost`), lost_reason, assigned_to, partner_id (nullable, copied from listing at creation), landlord_id (nullable), commission_amount (nullable) | Click-only leads (zalo/call) have no phone, are kept for stats and attribution, and are hidden from the CRM board by default. |
| `viewings` | id, lead_id, listing_id, slot_start, slot_end, status (`requested`\|`confirmed`\|`done`\|`no_show`\|`cancelled`), confirmed_by, exact_location_sent_at | |
| `crm_events` | id, lead_id, actor_user_id, type (`stage_change`\|`note`\|`call`\|`assign`\|`viewing`), from_stage, to_stage, note, at | **Append-only.** No UPDATE/DELETE through the API. Used for commission reconciliation. |
| `audit_log` | id, actor_user_id, actor_ip_hash, action, entity, entity_id, diff_json, at | Covers every admin write and every listing status change. Append-only. |
| `moderation_flags` | id, listing_id, code, severity (1–3), detail, auto (bool), resolved_by, resolved_at | Codes in §10. |
| `reports` | id, listing_id, reason (`scam`\|`wrong_price`\|`rented`\|`fake_photos`\|`other`), detail, reporter_phone (optional), ip_hash, status | Public "Báo cáo tin" button. |
| `listing_stats_daily` | listing_id, date (YYYY-MM-DD, ICT), views, zalo_clicks, call_clicks, bookings | Feeds landlord stats. Views are deduplicated per visitor per day in a client cookie, so each counts as ≤ 1 write. |
| `page_index_state` | path, kind, real_count, state (`index`\|`noindex`), streak_days, override, updated_at | §3.3 |
| `crosspost_log` | id, listing_id, channel (`facebook_group`\|`zalo_group`\|`other`), group_name, posted_by, posted_at, url | Manual log. |
| `blocklist` | id, kind (`phone`\|`bank_account`\|`phrase`\|`dhash`), value, reason | |
| `settings` | key, value_json | INDEX_MIN, confirm_days, stale_days, archive_days, banned phrases, kWh assumption. |

Indexes:
- `listings(status, area_id, price_month)`
- `listings(status, ward_id)`
- `listings(landlord_id)`
- `listings(partner_id, status)`
- `leads(partner_id, stage)`
- `photos(listing_id, sort)`
- `photos(dhash)`
- `leads(stage, created_at)`
- `crm_events(lead_id, at)`
- `listing_stats_daily(listing_id, date)` (PK)

**Monthly estimate** (detail page "Ước tính mỗi tháng", changes with the occupants stepper):

```
rent + elec (per_kwh: price × KWH_PER_PERSON(80, settings) × n; fixed: price; included: 0)
     + water (per_person: price × n; per_m3: price × M3_PER_PERSON(4) × n; fixed: price)
     + parking × vehicles(default n) + wifi + trash + service + other monthly fees
```

The page always shows the label "ước tính, điện nước thực tế theo đồng hồ" and the assumptions.

## 4.1 Accounts vs listings (who logs in, who owns what)

This section is the source of truth. When anything else in the spec conflicts with it, this section wins.

| Who | Has a login? | How listings get posted | Who tenants contact | Badge |
|---|---|---|---|---|
| **Admin: Nhân** (the only account with role `admin` in P1) | Yes. Phone OTP to **0976 701 703** (Firebase) or Zalo login linked to the same user. The admin phone allowlist comes from env `ADMIN_PHONES`. | He posts **on behalf of a partner**: "Đăng tin mới" in admin, then **chọn đối tác** (required). He can also edit, toggle and bulk-manage per partner. | — | — |
| **Partner landlord / nhà trọ đối tác** (e.g. Minh Trung Royalhomesg) | **No.** A partner is a record (`partners` table), not a user. | Only Nhân posts for them (listing `owner_kind = 'partner'`, `partner_id` set). | **Always Nhân**: call `tel:+84976701703`, Zalo `https://zalo.me/0976701703`, and booking goes into Nhân's CRM. | "Do phongtrohcm.com quản lý" (always) |
| **Self-posting landlord / chủ nhà tự đăng** | Yes. Their own Firebase phone OTP or Zalo login (role `landlord`). | They post their own listings through the 5-step form (`owner_kind = 'self'`), moderated by Nhân. | **The landlord directly** (their phone or Zalo). Clicks are still logged. | None (phone OTP verified to post) |
| **Staff** | **Not in P1.** The role value `staff` exists in the enum for later. No UI creates staff, and every `staff` permission check behaves like "no access" until enabled. | — | — | — |
| **Tenant** | No | — | — | — |

Hard rules:
1. **A partner's phone, Zalo and exact address are never sent to the browser.** They stay out of public HTML, JSON-LD, API responses and cross-post text. Only the admin API returns them. An e2e test greps public responses for every partner phone.
2. Each partner has a **public page** `/nha-tro/{partner-slug}` with the name (real name by default, or the custom display name if Nhân sets one; the slug stays stable when the display name changes, and old slugs 301-redirect if Nhân changes the slug), short intro, coverage areas, room/vacancy counts, their active listings, and a contact bar that routes to Nhân ([09-partner-page](../design/screens/09-partner-page-mobile.png)). The page can be indexed once the partner has ≥ `INDEX_MIN` active listings (same rule as §3.3).
3. **Admin separation per partner** ([07c-admin-partners](../design/screens/07c-admin-partners-desktop.png)):
   - Partners list with filters (status, area, has vacancy).
   - Per-partner detail: profile, commission rate, private contact, notes, listings, leads, and a monthly report.
   - Every admin list (listings, moderation, leads/CRM, stats) gets a **Đối tác** filter and a "Tự đăng" bucket for self-posted listings.
   - Bulk actions per partner: mark all rented/available, confirm availability, pause partner (hides all their listings), and export CSV.
4. **Lead attribution.** Every lead stores `partner_id` (copied from the listing at creation, never recomputed), so reports per partner stay correct even after a listing moves or is deleted. Commission is computed per closed lead as `commission_amount` (entered by Nhân) or `price_month × partner.commission_rate_bp / 10000` as a suggestion.
5. Self-posting landlords only ever see **their own** listings, stats and leads. No partner or other landlord data appears in any landlord-facing page or API (enforced in queries plus tests).
6. Expiry for partner listings: the "needs confirm" reminder goes to Nhân's admin dashboard (grouped by partner), not to the partner.

## 5. Auth and roles

| Role | How | Can |
|---|---|---|
| Tenant (anonymous) | none | browse, favorite (localStorage), book a viewing (name + phone, Turnstile), click Zalo/call, report a listing |
| Landlord | Firebase Phone Auth OTP → session | post/edit own listings, toggle availability, confirm availability, see own stats and leads for own listings (masked tenant phone until the viewing is confirmed) |
| Staff (reserved, **not in P1**) | — | Nothing in P1. Later: a subset of admin set by Nhân. |
| Admin (only Nhân in P1) | phone in `ADMIN_PHONES` (+84976701703), plus role `admin` | everything, including partners, posting on behalf of partners, moderation, verification, CRM, settings, audit log view |

**Firebase flow**
1. The client runs the Firebase JS SDK (`firebase/auth`, modular, lazy-loaded only on `/chu-nha` and `/chu-nha/otp`) with `signInWithPhoneNumber` and invisible reCAPTCHA. The UI is the design's 6-digit boxes with `autocomplete="one-time-code"`.
2. On success the client sends the Firebase **ID token** to `POST /api/auth/session`.
3. The Worker verifies the JWT with `jose` against Google's securetoken JWKS (cached), checking aud = project id, iss, exp, and `phone_number` present.
4. The Worker upserts `users` and issues its own session cookie. The Firebase session is not kept client-side after exchange (sign out of Firebase).
5. Abuse guard before calling Firebase:
   - Turnstile token required.
   - Rate limit per IP: 3 OTP requests per 10 min and 10 per day.
   - Rate limit per phone: 3 per hour.
   - VN numbers only (+84).
   - Firebase SMS region policy is set to allow only VN.
6. "Gửi lại sau 0:42" cooldown is 60 s client-side and enforced server-side via a rate-limit key in D1 (`rate_limits` table, TTL rows).
7. **Dev/test** uses the Firebase Auth Emulator and fictional test numbers, so no real SMS and no billing are needed until launch.

**Zalo login (feature flag `FEATURE_ZALO_LOGIN`, ON in P1, D16/D20)**
- **App**: a personal Zalo App on developers.zalo.me, created by Nhân under his own Zalo account. No business verification is needed.
  - The App ID goes into `wrangler.toml` vars (`ZALO_APP_ID`) once Nhân provides it.
  - The App Secret is stored **only** via `wrangler secret put ZALO_APP_SECRET` (and `.dev.vars` locally, gitignored). It is never written in files, chat or the vault.
  - Callback URLs to register: `https://phongtrohcm.com/api/v1/auth/zalo/callback` and the staging workers.dev equivalent.
- **Protocol**: Social API OAuth v4 with PKCE (S256).
  - `GET /api/v1/auth/zalo/start` creates `state` and `code_verifier` in a short-lived HttpOnly cookie, then redirects to Zalo's permission page.
  - `GET /api/v1/auth/zalo/callback` checks `state`, exchanges the code (valid 10 min) for an access token server-side, and calls Graph `/me?fields=id,name,picture`.
  - The Zalo access token is used once and not stored.
- **Data returned**: Zalo id, name and avatar only. **No phone number**, because `getPhoneNumber` is Zalo Mini App only and requires business verification, which we don't do.
- **Flow for self-posting landlords**:
  1. Tap "Tiếp tục với Zalo" on `/chu-nha` → user found or created by `zalo_id` (role `landlord`, `phone_e164 = null`, `phone_verified_at = null`).
  2. They can browse their dashboard and create or autosave drafts.
  3. At their **first "Gửi duyệt tin"** (step 5), if `phone_verified_at` is null, an inline sheet asks for a phone number and runs the Firebase SMS OTP once (the same component as 06a2). On success, `phone_e164` and `phone_verified_at` are set on the **same** user (linked to `zalo_id`), and the submit continues.
  4. Later logins: Zalo only, with no SMS.
  5. If the phone already belongs to another user, offer to merge into that account after the OTP succeeds (OTP proves ownership), and record it in audit_log.
- **Admin (Nhân)**: can log in with SMS OTP to 0976 701 703 or with Zalo **after** linking his Zalo id to the admin user once (link from `/tai-khoan` while logged in by SMS). Admin role comes from `ADMIN_PHONES` on the linked verified phone, never from Zalo alone.
- **If the Zalo app isn't ready** in an environment, the flag hides the button and SMS works alone.

**Authorization**
- Hono middleware `requireRole()`.
- Ownership checks on every landlord write.
- Admin routes check the admin role server-side on every request and return 404 to everyone else.
- CSRF: SameSite=Lax plus an `Origin` header check on all non-GET requests.

## 6. API (Hono, JSON, `/api/v1`)

Errors: `{ error: { code, message_vi } }`. Validation uses zod schemas shared with the client forms.

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/listings` | public | search: area, ward, school, type, price min/max, area_m2 min, furniture, verified, managed, sort (`moi`\|`gia-tang`\|`gia-giam`\|`gan-truong`), page (cursor) |
| GET | `/listings/:publicId` | public | detail (public fields only; exact location never) |
| GET | `/listings/:publicId/similar` | public | 6 similar (same ward/area, ±25% price) |
| POST | `/events` | public | `{type: view\|zalo_click\|call_click, listingId}`, batched with `navigator.sendBeacon` |
| POST | `/leads/booking` | public + Turnstile | name, phone, listingId, slot(s), note → lead + viewing(`requested`) |
| POST | `/leads/consign` | public + Turnstile | consignment form |
| POST | `/reports` | public + Turnstile | report a listing |
| GET | `/geo/areas`, `/geo/wards`, `/geo/schools` | public | static-ish, cached 1 day |
| GET | `/geo/address?q=` | landlord | address autocomplete. Searches the local street/ward table first; fallback Nominatim with a ≤ 1 req/s server-side throttle, cached, custom User-Agent, per the OSM usage policy |
| POST | `/auth/otp/precheck` | public + Turnstile | rate-limit gate before the client calls Firebase |
| POST | `/auth/session` | public | exchange Firebase ID token |
| POST | `/auth/logout` | user | |
| GET | `/me` | user | profile, role |
| PATCH | `/me` | user | display name, Zalo phone |
| POST | `/landlord/listings` | landlord | create draft |
| PATCH | `/landlord/listings/:id` | owner | save step (autosave, "Tự lưu nháp") |
| POST | `/landlord/listings/:id/submit` | owner | validate all → `pending` + auto risk flags |
| POST | `/landlord/listings/:id/availability` | owner | `{available: bool}` → `active`/`rented`; also refreshes `available_confirmed_at` |
| POST | `/landlord/listings/:id/confirm` | owner | "Vẫn còn trống" confirmation |
| GET | `/landlord/listings` | landlord | list plus 30-day stats |
| GET | `/landlord/leads` | landlord | leads for own listings (phone masked until viewing confirmed) |
| POST | `/uploads/sign` | landlord | returns upload token(s) for `PUT /api/v1/uploads/:token` (Worker streams to R2; size/type checked) |
| POST | `/landlord/listings/:id/photos` | owner | register uploaded photo (key, w, h, captured_at, source, dhash) |
| DELETE | `/landlord/listings/:id/photos/:pid` | owner | |
| POST | `/landlord/verifications` | landlord | upload CCCD / ownership / deposit-account proof (private) |
| GET/POST | `/admin/partners` | admin | list (filters: status, area, has_vacancy), create |
| GET/PATCH | `/admin/partners/:id` | admin | profile, private contact, commission rate, status (pause hides all their listings) |
| GET | `/admin/partners/:id/report?month=YYYY-MM` | admin | listings, vacancies, views, leads by source, viewings, closed, commission, plus CSV export |
| POST | `/admin/partners/:id/bulk` | admin | `{action: confirm_all\|mark_rented\|mark_available\|pause\|resume, listingIds?}` |
| POST | `/admin/listings` | admin | create a listing **on behalf of a partner** (`partnerId` required); same steps and validation as the landlord form; goes live on save (the admin is the reviewer), auto flags still computed and shown |
| GET | `/partners/:slug` | public | public partner profile and active listings (no private fields) |
| GET | `/admin/queue` | admin | pending listings sorted by risk_score desc, then age |
| POST | `/admin/listings/:id/decision` | admin | approve / reject(reason) / request_changes(note) |
| POST | `/admin/listings/:id/managed` | admin | toggle "Do phongtrohcm.com quản lý" (requires a site_visit verification ≤ 30 days) |
| GET/POST | `/admin/verifications/:id` | admin | view (signed URL), approve/reject |
| GET | `/admin/leads` | admin | board data by stage |
| POST | `/admin/leads/:id/stage` | admin | stage change → crm_events |
| POST | `/admin/leads/:id/note` | admin | note → crm_events |
| POST | `/admin/viewings/:id` | admin | confirm / done / no_show; "send exact location" marks `exact_location_sent_at` (actual message sent manually on Zalo in P1) |
| GET | `/admin/crosspost/:listingId` | admin | rendered templates |
| POST | `/admin/crosspost/:listingId/log` | admin | log a manual post |
| GET/POST | `/admin/reports` | admin | handle reports |
| GET/PUT | `/admin/settings` | admin | |
| GET | `/admin/audit` | admin | filterable audit log |
| GET | `/admin/stats` | admin | weekly metrics (§13) |

## 7. Pages mapped to design screens

Screens are in `/workspace/projects/phongtrohcm/design/screens/` (links are relative to this file). The HTML mockups are in `design/mockups/*.html` and serve as **the visual reference to match**. Tokens are in `design/DESIGN.md` and `design/assets/app.css`. Overview: [contact sheet](../design/screens/00-contact-sheet-mobile.png).

| Route | Mobile 390 | Desktop 1440 | Notes |
|---|---|---|---|
| `/` | [01-home-mobile](../design/screens/01-home-mobile.png) | [01-home-desktop](../design/screens/01-home-desktop.png) | Hero promise, search with "Theo khu vực / Gần trường", district chips, verified listings, trust strip |
| `/phong-tro/{area}` etc. | [02-district-mobile](../design/screens/02-district-mobile.png) | [02-district-desktop](../design/screens/02-district-desktop.png) | "Chỉ phòng đã xác minh" switch, price histogram, ward chips, SEO intro + FAQ text at bottom |
| filters sheet | [02b-district-filters](../design/screens/02b-district-filters-mobile.png) | (inline sidebar) | Bottom sheet with live result count |
| map view | [02c-district-map](../design/screens/02c-district-map-mobile.png) | "Danh sách \| Kèm bản đồ" toggle | Leaflet price pins; map JS loads only when the user opens the map |
| `/phong/{slug}-{id}` | [03-listing-detail-mobile](../design/screens/03-listing-detail-mobile.png) | [03-listing-detail-desktop](../design/screens/03-listing-detail-desktop.png) | Gallery with capture dates, 5 costs, monthly estimate, badges with "what was checked + date", approx map, school distance, sticky Zalo · Gọi · Đặt lịch xem |
| booking sheet | [04-booking-sheet](../design/screens/04-booking-sheet-mobile.png) | modal | Date → time → phone, Turnstile, "không cần cọc" |
| `/dat-lich/thanh-cong` | [04b-booking-success](../design/screens/04b-booking-success-mobile.png) | — | Hotline 0976 701 703 |
| `/yeu-thich` | [05-favorites](../design/screens/05-favorites-mobile.png) | — | localStorage; shows price drop / rented state from API |
| `/chu-nha` | [06a-landlord-signup](../design/screens/06a-landlord-signup-mobile.png) | centered card | "Nhận mã xác nhận qua SMS" primary, "Tiếp tục với Zalo" secondary (only if flag on) |
| `/chu-nha/otp` | [06a2-otp](../design/screens/06a2-otp-mobile.png) | centered card | 6 boxes, resend cooldown, hotline, anti-sharing warning |
| step 1 | [06b1-post-info](../design/screens/06b1-post-info-mobile.png) | 2-column form | Type chips, title counter 70, area, occupants, furniture, amenities, description, available-from |
| step 2 | [06b2-post-location](../design/screens/06b2-post-location-mobile.png) | | Address autocomplete, new ward + old area, pin drag, "Ẩn số nhà", auto nearby schools |
| step 3 | [06b3-post-costs](../design/screens/06b3-post-costs-mobile.png) | | Five costs mandatory, mode segmented controls |
| step 4 | [06b4-post-photos](../design/screens/06b4-post-photos-mobile.png) | | Client WebP conversion, EXIF date, ≥ 5 photos, cover pick, checklist |
| step 5 | [06b5-post-review](../design/screens/06b5-post-review-mobile.png) | | Preview card, section "Sửa" links, verification uploads, commitment checkbox, "Gửi duyệt tin" |
| `/chu-nha/phong` | [06d-my-listings](../design/screens/06d-my-listings-mobile.png) | | Còn trống toggle, stats (views, inquiries, viewings), "Còn trống không? Xác nhận" banner |
| `/tai-khoan` | [08-account](../design/screens/08-account-mobile.png) | | Profile (sample: Minh Trung Royalhomesg), tenant/landlord/support groups, hotline, logout |
| `/admin/duyet` | — | [07a-admin-moderation](../design/screens/07a-admin-moderation-desktop.png) | Risk-sorted queue, flags, photo-date check, approve/reject |
| `/nha-tro/{partner-slug}` | [09-partner-page](../design/screens/09-partner-page-mobile.png) | 2-column variant | Partner header, stats, area chips, contact notice "qua phongtrohcm.com 0976 701 703", listing cards, sticky Zalo · Gọi · Hẹn xem phòng routed to Nhân |
| `/admin/doi-tac` | — | [07c-admin-partners](../design/screens/07c-admin-partners-desktop.png) | KPI cards, search and filters, table (rooms, vacancies, commission, 30-day leads, viewings, closed, status), monthly export |
| `/admin/crm` | — | [07b-admin-crm](../design/screens/07b-admin-crm-desktop.png) | 4 visible columns (Lead · Hẹn xem · Đã cọc · Đã chốt), drag or menu to move, every move audited |

Screens not drawn are built from the same components and tokens: `/ky-gui`, the trust guide, static pages, admin listing review, admin settings, the empty/error/loading states. Every list has an empty state, every async action a loading state, and every form inline errors in Vietnamese.

**Motion** (per DESIGN.md): 200–300 ms ease-out sheets and toggles, skeletons instead of spinners for lists. Honor `prefers-reduced-motion`. No `-webkit-tap-highlight-color`; use custom `:active` states (team lesson).

## 8. Photos, video and storage

- **Client-side pipeline**, so nothing runs server-side:
  1. Read EXIF `DateTimeOriginal` with the tiny `exifr` lite build.
  2. Compute a 64-bit dHash on a 9×8 grayscale canvas.
  3. Resize and encode WebP at q≈0.8 through `OffscreenCanvas`/`canvas.toBlob('image/webp')` in sizes **480, 960, 1600** px wide. EXIF is stripped as a privacy side-effect.
  4. Upload through the Worker to R2 at `l/{listingId}/{photoId}-{w}.webp`.
- **Missing EXIF date**: the landlord must choose "Ngày chụp", shown as "Chủ nhà khai báo". Admin uploads on partner listings are labeled "Ảnh do phongtrohcm.com cung cấp, chụp {date}".
- **Serving**: `/media/*` uses `Cache-Control: public, max-age=31536000, immutable`, a `srcset` of the 3 sizes, explicit width/height and `loading="lazy"` except the LCP cover (`fetchpriority="high"`).
- **Limits**: ≤ 20 photos per listing and ≤ 8 MB original per photo before conversion.
- **Video**: partner (managed) listings only in P1, ≤ 60 s, ≤ 40 MB, MP4. A poster is required. `preload="none"`.
- **Storage guard**: the daily cron sums R2 object sizes (tracked in D1 at upload time).
  - At **7 GB** the admin banner warns.
  - At **9 GB** new video uploads are blocked. R2 free is 10 GB-month, see §12.
- **Verification docs**: `private/v/{userId}/{id}` are never routed through `/media`.

## 9. SEO

### 9.1 Meta templates (Vietnamese)
- **Area**: title `Phòng trọ {Quận Bình Thạnh} giá rẻ, đã xác minh {MM/YYYY} | phongtrohcm.com`. Description: `{N} phòng trọ {area} còn trống, giá từ {min}đ. Ghi rõ điện, nước, xe, wifi. Xem phòng rồi mới cọc.`
- **School**: `Phòng trọ gần {ĐH Hutech} (bán kính 3 km) | phongtrohcm.com`.
- **Listing**: `{title}, {price} triệu/tháng, {ward} | phongtrohcm.com`. Description is built from area, costs summary and badges.
- **Home**: `Tìm phòng trọ Hồ Chí Minh đã xác minh, giá rõ ràng | phongtrohcm.com`.
- Other tags: one H1 per page, `lang="vi"`, canonical, Open Graph and Twitter card with the cover photo 1200×630 (cropped client-side at upload, stored as `-og.webp`), `theme-color` #0E4D5C.
- Every area/ward/school page has a unique `seo_intro` (written by Nova, not spun) plus live stats: median price, count, and price histogram data.

### 9.2 JSON-LD
- **Site-wide**: `Organization` (name, logo, telephone +84976701703, url) and `WebSite` with `SearchAction` (`/phong-tro/{area}?q=`).
- **Collection pages**: `BreadcrumbList` plus `ItemList` of listing URLs.
- **Listing**: `BreadcrumbList`, `Accommodation` subtype `Room`/`Apartment` with `floorSize`, `numberOfRooms`, `amenityFeature`, `address` (ward, city; no house number), and `geo` using the **public** offset coordinates. Add an `Offer` with `price`, `priceCurrency: VND`, `availability`.
  - Rentals have no rich result, so this is for semantics only. Do not mark up fake reviews or ratings.

### 9.3 Sitemap and robots
- `/sitemap.xml` is an index pointing to `sitemap-pages.xml` (indexable collection pages) and `sitemap-listings-{n}.xml` (active listings, ≤ 5,000 per file), with `lastmod`.
- Generated on request from D1 and cached at the edge for 1 h.
- `robots.txt` disallows `/admin`, `/chu-nha/`, `/api/`, `/tai-khoan` and `/*?*`, and points to the sitemap.
- Production only; staging disallows all.

### 9.4 Performance budgets (CI-enforced with Lighthouse CI on mobile emulation)
| Metric | Budget |
|---|---|
| LCP (p75 field / lab Moto G4 4G) | ≤ 2.5 s field, ≤ 2.0 s lab |
| INP | ≤ 200 ms |
| CLS | ≤ 0.05 |
| TTFB (edge-cached HTML) | ≤ 300 ms |
| JS on home/area/detail | ≤ 50 KB gzip (map and Firebase excluded; lazy) |
| CSS | ≤ 25 KB gzip, critical inline |
| Lighthouse mobile | Performance ≥ 90, SEO 100, Accessibility ≥ 95, Best Practices ≥ 95 |

- **HTML edge cache**: public pages go in the Cache API, 5 min TTL plus stale-while-revalidate 1 day. The cache key includes `cache_version`, which bumps on any listing publish/update in that area.
- **CPU guard**: Workers Free allows **10 ms CPU per request**. Keep SSR lean: no heavy markdown or JSX at runtime, precomputed area stats, and a cached sitemap. Measure in T27; if p95 CPU > 8 ms, escalate (see §12).

## 10. Anti-scam and moderation rules

1. **Everything is moderated.** Every new listing and every edit to price, costs, photos or location goes to `pending`. Edits to text only are re-checked automatically and go live unless flagged. Paid features in P2 can never skip review.
2. **Auto flags on submit** (`moderation_flags`, which add to `risk_score`):
   - `NEW_ACCOUNT` (< 7 days): +10
   - `PRICE_LOW`, price < 60% of the ward/area median for that type with ≥ 5 samples: +25
   - `PHOTO_REUSE`, a dHash within Hamming distance ≤ 6 of a photo on another landlord's listing or in the blocklist: +40
   - `PHOTO_OLD`, cover or > 50% of photos captured > 30 days ago: +10, and blocks verified/managed badges
   - `BANNED_PHRASE`, e.g. "chính chủ", "cọc giữ chỗ", "chuyển khoản trước", "cọc online", "giữ phòng qua mạng" (list in settings): +20. "chính chủ" is auto-removed with a notice.
   - `CONTACT_IN_TEXT`, phone numbers, Zalo IDs or links in title/description: stripped and +15
   - `BURST`, > 5 submissions per 24 h by one account: +20
   - `BLOCKLIST_PHONE` / `BLOCKLIST_ACCOUNT`: +100, auto-reject pending human confirm
   - `GEO_MISMATCH`, pin > 2 km from the chosen ward centroid: +15
3. **Queue order**: risk_score desc, then oldest. Target SLA is 12 h, shown to the landlord as "thường duyệt trong 12 giờ".
4. **Badges**
   - "Đã xác minh chủ" is removed (T37): phone OTP is the only poster verification.
   - "Do phongtrohcm.com quản lý" is shown on every partner listing (`owner_kind='partner'`), because Nhân posts and vouches for them. The badge sheet lists the photo dates and "Liên hệ qua phongtrohcm.com".
   - Tapping either badge shows what was checked and the date. Badges disappear automatically when proofs expire: site visit after 90 days, unless renewed.
5. **Tenant safety copy**: "Chưa xem phòng thì chưa cọc" appears on detail, booking, success, the cross-post templates and the trust guide.
6. **Exact address**: hidden by default. It is revealed (sent manually on Zalo in P1) only after a confirmed viewing, and the reveal is logged.
7. **Reports**: 3 independent `scam` reports (distinct ip_hash) auto-hide the listing (`pending`), and the admin is notified in the dashboard. An admin decision is final and logged.
8. **Bans**: suspend or ban a user, and add the phone/bank account/dHash to the blocklist. Banned users' listings go to `archived`.

## 11. Listing expiry and auto-hide

| Day since `available_confirmed_at` | State | Effect |
|---|---|---|
| 0–13 | active | normal |
| 14 | active + `needs_confirm` | banner in "Phòng của tôi"; card loses "Cập nhật gần đây"; ranks lower |
| 21 (`stale_days`) | `stale` | hidden from search/collections; detail page shows "Tin chưa được xác nhận còn trống" + similar; `noindex` |
| 60 (`archive_days`) | `archived` | detail 301 → its area page |
| owner toggles "Đã cho thuê" | `rented` | hidden from search; detail shows "Đã cho thuê" + similar; `noindex`; after 60 days → archived |

- Confirming takes one tap ("Vẫn còn trống") in the dashboard, or toggling availability.
- The daily cron runs at 00:30 ICT and covers expiry, the index rule (§3.3), the stats rollup, the storage guard and session cleanup.
- Day counts and thresholds live in settings.

## 12. Things that may cost money (ask Nhân before any of these)

| Item | Free allowance (checked 30/11/2026 on Cloudflare/Google pricing pages) | Risk | Guard |
|---|---|---|---|
| **Firebase Phone Auth SMS** | First 10 SMS/day not billed. Vietnam is $0.13/SMS after that (Identity Platform pricing). **Requires Blaze plan and a card.** | Real money per SMS; resends cost too | Card attached **only after Nhân confirms again**. Budget alert **$5/month** (approved by Nhân, D17) in Google Cloud Billing, VN-only region policy, Turnstile and rate limits, test numbers in dev. |
| Workers Free | 100,000 requests/day, **10 ms CPU per request**; static assets free | CPU limit errors on heavy SSR | Edge cache and lean SSR. If exceeded → Workers Paid **$5/month** (ask). |
| D1 Free | 5 M rows read/day, 100 k rows written/day, 5 GB | Unindexed scans; view counting writes | Indexes, daily stats rows, view dedupe |
| R2 Free | 10 GB-month storage, 1 M Class A, 10 M Class B ops/month | Photos/videos growth | WebP sizes, video limits, 7 GB warning, 9 GB block |
| OSM tiles (tile.openstreetmap.org) | Free but under a usage policy, not for heavy commercial traffic | Being blocked as traffic grows | Map loads only on user action, with attribution. Move to a tile provider later (may cost; ask). |
| Nominatim | Free, ≤ 1 req/s, no bulk use | Block | Server throttle and cache; local ward/street data first |
| Domain renewal | ~$16/year from year 2 (Namecheap) | — | Nhân's account |
| Not used in P1 | Cloudflare Images/Stream, Zalo ZNS, SMS brandname, paid maps | — | Do not enable |

## 13. Analytics and metrics
- **Cloudflare Web Analytics**: cookieless, free; pageviews and CWV field data.
- **First-party events** (`/api/v1/events`): view, zalo_click, call_click, booking_submit and consign_submit, rolled into `listing_stats_daily`. They power the landlord stats (views, inquiries = zalo + call + booking, viewings).
- **UTM**: every cross-post link carries `?utm_source=facebook|zalo&utm_medium=group&utm_campaign={group-slug}`, stored on leads.
- **Google Search Console** after the domain is active: impressions/clicks per area page.
- **Weekly metrics** (`/admin/stats`, for Nova's Monday report to Nhân):
  - new listings (real), active listings
  - leads by source
  - viewings scheduled/done
  - deposits, closed-won and commission
  - indexable pages
  - top 10 pages by views
  - median approval time
  - flagged/rejected counts

## 14. Cross-post templates (admin `/admin/dang-cheo`)
- Generates text for a **Facebook group** and a **Zalo group** with a copy button.
- Offers photo download (the 960 px set as a zip, built client-side).
- Admin pastes manually, then logs the post (group name and URL).

Facebook template (Zalo is the same, shorter, with no hashtags):
```
🏠 {title}
📍 {ward} (quận cũ {area}) · gần {school} {km} km
💰 {price} triệu/tháng · cọc {deposit}
⚡ Điện {elec} · 💧 Nước {water} · 🛵 Xe {parking} · 📶 Wifi {wifi} · 🗑 Rác {trash}
✅ {badge line}
📸 Ảnh chụp ngày {date}
👉 Xem ảnh, chi phí và đặt lịch xem: {url}?utm_source=facebook&utm_medium=group&utm_campaign={group}
⚠️ Chưa xem phòng thì chưa cọc. Hotline 0976 701 703
#phongtro{areaNoSpace} #phongtrohcm
```

## 15. Accessibility (WCAG 2.2 AA)
- **Contrast** per DESIGN.md tokens. Text ≥ 4.5:1 and UI ≥ 3:1. ink-3 #5B6E76 is the lightest text on white.
- **Targets** ≥ 44×44 px, with spacing between adjacent targets.
- **Semantics**: landmarks, one H1, labelled inputs with visible labels, errors tied with `aria-describedby`, and `role="group"` on the OTP boxes (single real input underneath for paste/autofill).
- **Sheets and modals**: focus trap, Esc closes, focus returns to the trigger, `aria-modal`.
- **Switches** use `role="switch"` and `aria-checked`. The gallery has keyboard arrows, alt text from type + room features, and a count announced.
- **Price numbers** are read correctly (`1,2 triệu` as text, not glyph tricks).
- **Map** is supplementary: a list equivalent is always available.
- Respect `prefers-reduced-motion` and 200% zoom without horizontal scroll at 390 px.
- **Automated**: axe-core in Playwright on every page type, 0 serious/critical. Manual: VoiceOver iOS pass on detail and booking (Vera).

## 16. Testing and acceptance

**Tooling**
- Vitest for units.
- Integration through wrangler/Miniflare with local D1/R2.
- Playwright e2e on mobile 390×844 (WebKit) and desktop 1440×900 (Chromium).
- axe-core, plus Lighthouse CI with the budgets in §9.4.
- The Firebase Auth Emulator for OTP.
- Each task ships with its tests passing, and with **browser e2e for its flow** (team rule 1.2). Vera checks only critical paths and UI/UX against the design PNGs.

**Acceptance per feature**

| Feature | Acceptance criteria |
|---|---|
| Area/ward/school/type pages | Correct listings and filters. Noindex until the rule passes; meta/canonical/JSON-LD valid (schema validator). Empty state with nearby suggestions. Matches 02-* screens. |
| Index rule | Unit tests for streaks/hysteresis/override. The sitemap includes only `index` paths. |
| Listing detail | All 5 costs visible above the fold on mobile after the price. The estimate updates with occupants. Badges show checked items and dates. The exact address never appears in HTML/JSON for the public (test greps the response). Matches 03-*. |
| Booking | 3 steps, Turnstile, creates lead + viewing, success page with hotline 0976 701 703. Rate limit 5/hour/IP. Phone validated as VN mobile. |
| Contact clicks | Zalo opens `https://zalo.me/{phone}`, Gọi uses `tel:`, and both log events. Partner listings always route to 0976 701 703; self-posted listings route to the landlord. No partner phone appears in any public response (grep test). |
| Partners | Admin can create a partner, post on behalf of it, filter every admin list by partner, run bulk actions, and export a monthly report. Leads carry partner_id. The public partner page shows only public fields and matches 09-partner-page. |
| Favorites | Add/remove persists across reloads. Rented/price-drop states are reflected. |
| Zalo login | Mocked Zalo OAuth in tests: PKCE/state checked, a new user is created by zalo_id, the first submit forces a one-time SMS OTP that links the phone, the second login skips OTP, and the merge path is audited. No secret appears in the repo (secret scan in CI). |
| Landlord OTP | Emulator happy path; wrong code shows an error; resend cooldown 60 s; rate limits enforced server-side; session cookie flags correct; logout works. |
| Post form | Autosave per step; cannot submit without the 5 costs, ≥ 5 photos, location and commitment. EXIF date captured or a manual date is required. WebP sizes uploaded. dHash stored. Matches 06b1–06b5. |
| My listings | Toggle availability, confirm availability, 30-day stats correct against seeded events. Matches 06d. |
| Moderation | Each auto flag has a unit test. The queue is sorted by risk. Approve/reject writes audit_log. Rejected landlords see the reason. |
| Verification | Docs are private (a direct URL returns 403/404). Badge logic matches §10.4; expiry removes the badge. |
| CRM | Stage moves create crm_events (append-only, API has no edit/delete). Board counts match. A commission field is available at closed_won. |
| Expiry | Time-travel tests for days 14, 21 and 60, and for the rented path. |
| Cross-post | Template renders with all fields and the UTM; the copy works on iOS Safari; the log is saved. |
| SEO/perf | Lighthouse CI budgets pass on home, area and detail. robots/sitemap are correct per environment. |
| A11y | axe 0 serious/critical on all page types; keyboard-only booking and post-form pass. |
| Admin access | Non-admin gets 404 on /admin/* and 403 on /api/v1/admin/*. |

## 17. Seed and demo data
- Seed the 22 areas, the wards (from the official source), ~30–40 schools and the settings.
- Demo data runs on **staging only**: 4 listings from the mockups (L1–L4) owned by **Minh Trung Royalhomesg**, using the AI stand-in images labelled "Ảnh minh hoạ".
- `is_demo=1` listings never count toward the index rule and never appear in production.
- Real photos from Nhân's Zalo are imported later by Nhân through admin "Đăng tin mới → chọn đối tác".

## 18. Milestones (detail and per-task acceptance in TASKS-P1.md)

| Week | Milestone | Tasks |
|---|---|---|
| 1 | M0 Foundation: repo, CI, Worker on workers.dev, D1 schema and migrations, design tokens and base components, seed geo | T00–T05 |
| 2 | M1 Public browse: home, area/ward/school/type pages, filters, listing cards | T06–T09 |
| 3 | M2 Listing detail and leads: detail, gallery, estimate, map, booking, contact logging, favorites | T10–T14 |
| 4 | M3 Landlord auth and post form (part 1): Firebase OTP (emulator), session, steps 1–3 | T15–T18 |
| 5 | M4 Post form (part 2) and landlord dashboard: photos pipeline, step 5, my listings, stats, account | T19–T22 |
| 6 | M5 Admin: moderation queue and auto flags, verification, CRM board and audit, cross-post | T23–T26 |
| 7 | M6 SEO, expiry and hardening: sitemap/robots/JSON-LD, index rule cron, expiry cron, CWV and CPU tuning, a11y pass | T27–T30 |
| 8 | M7 Launch: production deploy, custom domain (after T00 DNS done by Nhân), Firebase live (after card approval), GSC, real listings import, Vera final review | T31–T33 |

Buffer: week 8 also absorbs slippage. If Firebase billing isn't approved by week 8, launch anyway: partner listings don't need OTP (Nhân logs in as admin with Zalo login linked to his admin user), and self-posting landlords use Zalo login plus phone verification by call. Self-serve OTP goes on when approved.

## 19. Open questions for Nhân
Answered 30/11 16:29–16:32: Q1 Cloudflare account → D11 · Q3 staff → D12 · Q4 Zalo → D16 · Q5 routing → D13/D15 · Q6 budget → D17.

Also answered: Q7 → D20 (Nhân creates the personal Zalo App, 30/11 16:40) · Q8 → D19 (real name by default, editable).

Still open:
- **Q2** Commission rate per partner. Nhân will update it later, and it is editable in `/admin/doi-tac/{id}`.
- Zalo App ID: Nhân will provide it. The secret is set by `wrangler secret` at T15/T31.
