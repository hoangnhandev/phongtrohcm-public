# Staging (and production) deploy

Current staging URL: **https://<staging-url>**

Staging is always noindex (`X-Robots-Tag: noindex, nofollow` and `robots.txt` Disallow `/`). Do not treat it as a public launch.

The Cloudflare API token lives **only on the VPS**, in `~/.env` as `CLOUDFLARE_API_TOKEN`. Never print, copy, or commit it. All `wrangler` commands that talk to the Cloudflare API run over SSH to `contabo_withly_vn`.

The VPS does **not** have a C compiler, so **`pnpm build` / `astro build` must run on the laptop** (or any machine that can compile). The VPS checkout at `/home/withlyvn/sites/phongtrohcm` is a file copy (`dist`, `drizzle`, `wrangler.toml`), not a git working tree. Do **not** run `pnpm deploy:staging` on the VPS — that script runs `pnpm build && wrangler deploy` and the build will fail.

An older command list is in [`docs/STAGING-DEPLOY.md`](../STAGING-DEPLOY.md). This file is the current runbook.

## First-time (already done for staging)

Recorded here so they are not repeated accidentally:

- Staging Worker name: `phongtrohcm-staging`
- D1: `phongtrohcm-db-staging`, id `59c6e2a5-0825-44b3-8a56-d8064a53e3d4`, APAC
- R2: `phongtrohcm-media-staging`
- Wrangler vars (non-secret): `APP_ENV=staging`, `ZALO_APP_ID`, `HOTLINE=0976701703`
- `public/.assetsignore` is required so Worker assets work; do not delete it

Re-run migrations or demo seed/media only when the task actually changes schema or demo files.

## Every staging deploy

### 1. Build `dist` on the laptop

From a clean `main` (or the merged commit you want to ship):

```bash
cd /home/hoangnhandev/my-project/personal/phongtrohcm
git pull --ff-only
pnpm install --frozen-lockfile
pnpm build
tar czf /tmp/phongtrohcm-staging.tar.gz dist drizzle wrangler.toml   # hoặc: pnpm pack:staging
```

`pnpm build` may log a SESSION KV warning from `@astrojs/cloudflare`. **Ignore it. Do not create a KV namespace.**

### 2. Copy the tarball and deploy through the VPS

From a machine that can `ssh contabo_withly_vn` (OpenSSH host `contabo_withly_vn`):

```bash
scp /tmp/phongtrohcm-staging.tar.gz contabo_withly_vn:/tmp/phongtrohcm-staging.tar.gz

ssh contabo_withly_vn 'set -a; . ~/.env; set +a; export NODE_OPTIONS=--dns-result-order=ipv4first; export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"; nvm use 24; mkdir -p /home/withlyvn/sites/phongtrohcm; tar xzf /tmp/phongtrohcm-staging.tar.gz -C /home/withlyvn/sites/phongtrohcm; cd /home/withlyvn/sites/phongtrohcm; wrangler deploy --env staging'
```

Notes:

- `set -a; . ~/.env; set +a` loads `CLOUDFLARE_API_TOKEN` (and only that kind of env var — do not echo `~/.env`).
- `NODE_OPTIONS=--dns-result-order=ipv4first` is required on this VPS or Wrangler DNS can hang or fail.
- Use **Node 24 via nvm** on the VPS as shown.
- If a command returns 403, Nhân updates the token scope in the Cloudflare dashboard. Do not print the token to debug.

### 3. D1 migrations and seed (only when needed)

Still through the VPS, same env prefix, from `/home/withlyvn/sites/phongtrohcm` after the new `drizzle/` files are in place:

```bash
# schema changes only
wrangler d1 migrations apply phongtrohcm-db-staging --remote --env staging

# geo + demo seed (idempotent, refuses to run against production). Only when seed data changed.
# Prefer running the pnpm scripts from the laptop repo if they only need wrangler remote flags
# *and* the token is available in that environment. Otherwise run the equivalent wrangler/tsx
# commands on the VPS after copying the repo files you need. Local names:
#   pnpm db:migrate:staging
#   pnpm db:seed:demo:staging
#   pnpm media:upload:demo:staging
#   pnpm db:stats:staging
```

Do not point these at production. Demo seed is guarded to refuse `production`.

### 4. R2 demo media (only when demo images changed)

`pnpm media:upload:demo:staging` uploads stand-in WebP to `phongtrohcm-media-staging`. Real partner photos from Nhân’s Zalo are not this script; they wait for admin post-on-behalf (T33).

### 5. Bump `cache_version`

HTML is cached at the edge (Cache API). After a deploy that changes HTML, bump the D1 setting or reviewers may see stale pages (`max-age=300`, `stale-while-revalidate=86400`).

**Write the SQL to a file** and execute the file. Inline shell JSON is easy to strip of quotes (a past bump stored `{global:2,...}` and broke parsing).

```bash
# Read the current value first (GET-style wrangler query). Then write a file with valid JSON,
# incrementing global (and the area you changed, if any). Example shape after T11b:
#   {"global":3,"areas":{"binh-thanh":2}}
# Increment global at least: {"global":4,"areas":{"binh-thanh":2}}

ssh contabo_withly_vn 'set -a; . ~/.env; set +a; export NODE_OPTIONS=--dns-result-order=ipv4first; export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"; nvm use 24; wrangler d1 execute phongtrohcm-db-staging --remote --env staging --file /path/to/bump-cache-version.sql'
```

Example `bump-cache-version.sql` (adjust the numbers you just read — do not paste stale values blindly):

```sql
UPDATE settings
SET value_json = '{"global":4,"areas":{"binh-thanh":2}}',
    updated_at = strftime('%s','now')
WHERE key = 'cache_version';
```

`bumpCacheVersion()` in `src/lib/cache-version.ts` should be called from publish/listing mutations when those land (TODO at T19/publish). Until then, this manual bump is required after HTML deploys.

### 6. Verify

Use **GET**, not HEAD (`curl -I` will not show `X-HTML-Cache` or the HTML `Cache-Control`):

```bash
# headers (staging must stay noindex)
curl -sD - -o /dev/null https://<staging-url>/

# cache MISS then HIT on the same unique query
curl -sD - -o /dev/null "https://<staging-url>/?qa=$(date +%s)"
# repeat the exact same URL; expect X-HTML-Cache: HIT

# APIs and media are not HTML-cached
curl -sD - -o /dev/null https://<staging-url>/api/v1/health
curl -sD - -o /dev/null https://<staging-url>/robots.txt
```

Then `pnpm e2e:staging` from the laptop and a visual check of the pages you changed.

## Production launch (T31 — do not do this until Nhân says so)

Needs: T30 done, Cloudflare zone for `phongtrohcm.com` **Active**, and Nhân’s explicit go-ahead. Then, in outline:

1. Create production D1 (`phongtrohcm-db`) and R2 (`phongtrohcm-media`). Today `wrangler.toml` still has a placeholder production `database_id` `00000000-0000-0000-0000-000000000000` — replace it with the real id after creation.
2. Apply migrations. **Do not** run the demo seed against production. `is_demo=1` listings must never appear in production.
3. Set production secrets with `wrangler secret put` on the VPS only (`ZALO_APP_SECRET`, and later Firebase credentials). Refer to them by name; never paste values into the repo or a chat log.
4. Build `dist` on the laptop, deploy `--env production` through the VPS with the same `~/.env` + Node 24 + `NODE_OPTIONS=--dns-result-order=ipv4first` pattern.
5. Attach Workers Custom Domains for `phongtrohcm.com` and `www.phongtrohcm.com`. 301 `www` → apex. SSL Full (strict), Always Use HTTPS.
6. Cloudflare Web Analytics; Google Search Console DNS verification; submit `/sitemap.xml`.
7. Leave Email Routing off unless Nhân asks. Staging must remain noindex after launch.
8. Firebase live SMS (T32) is separate and requires Nhân to confirm a billing card / Blaze first.

Do not change DNS yourself unless Nhân has explicitly asked. Domain renewal is on Nhân’s Namecheap account.

## IndexNow (`INDEXNOW_KEY`)

IndexNow is disabled unless `INDEXNOW_KEY` is set in the Worker environment. Do not commit or hardcode any key. On the VPS, set it with a freshly generated 32-hex value:

```bash
wrangler secret put INDEXNOW_KEY --env production
wrangler secret put INDEXNOW_KEY --env staging
```
