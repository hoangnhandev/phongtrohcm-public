# Cẩm nang thuê trọ — agent authoring & publish

Articles for `/cam-nang` are **markdown files written by an agent**, not an admin
form. The admin article UI and HTTP API were removed (PR #58); the DB tables
(`articles`, `article_related`) and all public pages stay unchanged.

## Where content lives

| Path | What |
|---|---|
| `content/cam-nang/*.md` | Real articles (top-level `*.md` only). |
| `content/cam-nang/covers/…` | Optional local cover images (any repo path works). |
| `tests/e2e/fixtures/cam-nang/*.md` | Local-e2e-only fixtures (thin/draft/xss). Never publish these to staging manually. |

One article = one `.md` file: YAML frontmatter + markdown body (`body_md`).

## Frontmatter schema (zod: `src/lib/cam-nang-content.ts`)

| Field | Req | Notes |
|---|---|---|
| `title` | ✔ | ≤200 chars. `[MẪU]` prefix marks a fixture. |
| `slug` | ✔ | URL-safe `[a-z0-9-]+`, unique, this is the upsert key. |
| `excerpt` | ✔ | ≤500 chars, required (blocker for publish). |
| `category` | ✔ | `khu-vuc` \| `gan-truong` \| `kinh-nghiem`. |
| `area` | for `khu-vuc` | Area **slug** (e.g. `binh-thanh`), must exist in D1. |
| `school` | for `gan-truong` | School **slug** (e.g. `dai-hoc-cong-nghe-tphcm-hutech`), must exist in D1. |
| `related_areas` | – | Array of area slugs (max 10). |
| `related_schools` | – | Array of school slugs (max 10). |
| `cover` | ✔ | Either an existing public R2 key (`l/…` or `a/…`, reused as-is) or a repo-relative image path → script converts to WebP 480/960/1600 and uploads under `a/{articleId}/{slug}-cover-{w}.webp` (skips unchanged objects by hash). |
| `cover_alt` | – | Alt text; demo images use “Ảnh minh hoạ”. |
| `seo_title` | – | Defaults to `<title> | phongtrohcm.com`. |
| `seo_description` | for `published` | Required for any published article (index eligibility). |
| `status` | – | `draft` \| `published` (default `draft`). |
| `fixture` | – | `true` for sample/test articles. Fixtures are **refused on production** (also auto-detected via `[MẪU]` title or the “Nội dung mẫu để kiểm thử” body intro). |

Unknown frontmatter keys fail validation. Thin bodies (<400 words) still publish
but the page gets `noindex, follow` and is excluded from sitemaps (thin-content
rule) — the script warns per file.

## Commands

```bash
pnpm cam-nang:publish -- --dry-run                       # validate + print plan, writes nothing (local D1)
pnpm cam-nang:publish                                    # upsert content/cam-nang/*.md into local D1 + bump cache
pnpm cam-nang:publish -- --only slug-a,slug-b            # subset
pnpm cam-nang:unpublish -- --slug slug-a                 # status → draft, published_at=NULL, bump cache (local)
```

### Staging / production — run on the VPS

`CLOUDFLARE_API_TOKEN` lives only on the VPS (`~/.env`), so `--remote` runs
there, not on the laptop (same rule as the seed scripts in DEPLOY.md):

```bash
# laptop: no token needed for validation only
pnpm cam-nang:publish -- --env staging --remote --dry-run   # only if wrangler can auth — else skip to VPS

# VPS (one-time prep: the checkout has tsx+zod; add the frontmatter parser dep)
ssh contabo_withly_vn 'cd /home/withlyvn/sites/phongtrohcm && corepack pnpm add -D yaml@2'

# VPS (copy content/, scripts/, src/, package.json, wrangler.toml like DEPLOY.md, then):
ssh contabo_withly_vn 'set -a; . ~/.env; set +a; export NODE_OPTIONS=--dns-result-order=ipv4first; \
  export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use 24; cd /home/withlyvn/sites/phongtrohcm; \
  npx tsx scripts/cam-nang-publish.ts --env staging --remote [--dry-run|--only …]'
```

The script upserts by slug (`ON CONFLICT(slug) DO UPDATE`), keeps `published_at`
when already published, replaces `article_related` rows, sets
`created_by='agent:cam-nang-publish'` on first insert, never deletes other
articles, and bumps `settings.cache_version` (global) after any successful
write — including unpublish. D1/R2 targets follow `--env`:
`staging → phongtrohcm-db-staging / phongtrohcm-media-staging`,
`production → phongtrohcm-db / phongtrohcm-media`; no `--remote` = local wrangler state.

## Rules

- **Production publish needs Nhân’s explicit go-ahead.** Fixtures never go to
  production (hard refusal in the script).
- `is_demo` demo covers (`l/lst_demo_01/…`) are stand-in “Ảnh minh hoạ” images.
- There is no admin editor: `/admin/cam-nang*` returns 404 for everyone,
  including admins (e2e-asserted in `tests/e2e/cam-nang.spec.ts`).
- After publishing, verify: `/cam-nang`, the article URL, `/sitemap-cam-nang.xml`.
