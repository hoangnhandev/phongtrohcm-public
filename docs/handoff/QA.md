# QA standard

Visual fidelity is part of the definition of done, not a later polish pass. Nhân’s rule: compare every page with the design yourself; what matters most is **spacing between text and elements** and match to the PNGs.

## Viewports and browsers

- Measure every new or changed **screen and state** at **390×844** and **1440×900**.
- Run Playwright in **both Chromium and WebKit**. The “Do phongtrohcm.com quản lý” badge broke only on iPhone Safari (WebKit): a broad `.lcard .ph img` rule (`0,2,1`) overrode `.badge-managed img` (`0,1,1`), and WebKit used the SVG `viewBox` (512) so the logo blew up and the label was clipped. Chromium did not show it. **A Chromium-only pass is not enough.**
- Projects already configured: `chromium-390`, `chromium-1440`, `webkit-390`, `webkit-1440` (smoke spec) plus `chromium` for the older e2e files.

```bash
pnpm e2e
pnpm e2e:smoke
BASE_URL=https://<staging-url> pnpm e2e:staging
pnpm qa:screenshots -- --out evidence/Txx --base-url http://127.0.0.1:4321
```

If WebKit cannot launch locally (missing libs such as `libevent`, `libavif`, `libmanette`; passwordless sudo may be unavailable), install with `pnpm exec playwright install --with-deps webkit` or rely on CI for the WebKit smoke, and still capture WebKit screenshots from a machine where it runs before calling a visual task done.

## Design comparison

- Source PNGs: `design/screens/` (see `docs/design/README.md`).
- Allowed deviation: **at most 2 px** in spacing between text and elements.
- Allowed data-only diffs: demo photos labelled “Ảnh minh hoạ,” live counts, absence of video. Do not “fix” the design to match demo data.
- **Accepted deviation (Nhân, 30/11/2026):** mobile listing-detail gallery is **219 px** tall (16:9), not 322 px as in `03-listing-detail-mobile.png`, so the cost rows (including Rác) sit above the sticky action bar. Do not revert this.
- Check **clipping** under sticky action bars, the mobile tab bar, filter-sheet CTAs, and fixed headers. Past bugs: the “Nội thất” block clipped under the filter CTA; desktop footer sat inside the collection list column; detail cost rows sat under the sticky bar before the 219 px gallery change.

## CSS specificity sanity check

Before merging CSS that targets images inside cards, galleries or badges:

- Inspect computed width/height of `.badge-managed img` / `img.badge-logo` on collection, home, detail and partner cards in **WebKit**, not only Chromium. Expected logo size after T11b: **14×14**.
- Confirm a cover-image rule cannot match the badge logo. Cover rules should be narrowed (e.g. `.lcard .ph > img` or `.lcard .ph .lcard-cover-link img`), never `.lcard .ph img`.
- If you add a new nested `img`, give it a class and a more specific rule than any inherited `img { width: 100% }` / `object-fit: cover` rule.

## Visual regression and evidence

Baselines and side-by-sides from earlier tasks already live in `evidence/` in this repo (not gitignored). Keep using that layout:

```
evidence/Txx/
  measurements.md          ← table: element, design px, actual px, delta (must be ≤ 2)
  sbs-<screen>-390.png     ← side-by-side: design | implementation
  sbs-<screen>-1440.png
  chromium-390-*.png
  chromium-1440-*.png
  webkit-390-*.png
  webkit-1440-*.png
```

`pnpm qa:screenshots` writes timestamped viewport captures (Chromium + WebKit, 390 and 1440) for home, the Bình Thạnh collection, the DEMO01 detail page, and the partner page. It is a capture helper, not an automatic pixel-diff against the design PNGs — you still compare and fill `measurements.md`.

When checking “no visual regression” against a previous evidence folder, compare layout (positions, heights, sticky gaps), not antialiased text or photo decode noise. Earlier T11 notes: home 1440 ~3% pixel-diff and detail 1440 ~1% were font smoothing / image decode with **height delta 0**.

## Cache and HTTP checks (T11 onward)

- **Use GET, not HEAD.** `curl -I` / Playwright `HEAD` does not return the HTML cache headers (`X-HTML-Cache`, HTML `Cache-Control`). Use `curl -sD - -o /dev/null URL`.
- The cache key includes the **full URL (path + query)** and D1 `settings.cache_version`. To observe a fresh MISS then HIT, request a unique query such as `/?qa=<token>`, then request the **same** URL again. A bare `/` may already be HIT from earlier traffic.
- Expected HTML: `Cache-Control: public, max-age=300, stale-while-revalidate=86400`, `X-HTML-Cache: MISS|HIT|STALE`, and on staging `X-Robots-Tag: noindex, nofollow`.
- Area collection pages use the area version; home, detail and cross-area pages use `global`.
- `/api/*` and `/media/*` must **not** get `X-HTML-Cache`. Media is `Cache-Control: public, max-age=31536000, immutable`. A `/media/private/...` path must 404.
- After deploy, bump `cache_version` or reviewers may see stale HTML for 5 minutes (or up to a day with SWR).

## Functional smoke (minimum)

For any public-facing task, before the PR:

- Home `/`, collection `/phong-tro/quan-binh-thanh`, detail `/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01`, and any new route in the task.
- Images have `naturalWidth > 0`.
- Staging remains noindex.
- Partner CTAs still go to 0976 701 703; exact address and partner private phones are absent from public HTML/JSON.
