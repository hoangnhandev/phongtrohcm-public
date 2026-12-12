> Current runbook: [`docs/handoff/DEPLOY.md`](handoff/DEPLOY.md) (laptop build + VPS wrangler, cache_version bump, GET vs HEAD).

# Staging Deployment Runbook (T05)

Commands for deploying `phongtrohcm-staging` from the VPS (where Cloudflare credentials are configured):

```bash
# 1. Install dependencies & build
pnpm install --frozen-lockfile
pnpm build

# 2. Apply D1 migrations to staging
pnpm db:migrate:staging
# (equivalent: wrangler d1 migrations apply phongtrohcm-db-staging --remote --env staging)

# 3. Seed geo data + idempotent staging demo data (admin, partner, L1-L4, demo self-landlord + L5)
pnpm db:seed:demo:staging
# (runs geo seed first; guarded to refuse production)

# 4. Upload stand-in demo WebP images to R2 bucket phongtrohcm-media-staging
pnpm media:upload:demo:staging

# 5. Deploy Worker + assets to staging
pnpm deploy:staging
# (equivalent: pnpm build && wrangler deploy --env staging)
```

## Verification checks after deploy

- `curl -I https://<staging-host>/` → `X-Robots-Tag: noindex, nofollow`
- `curl https://<staging-host>/robots.txt` → `User-agent: *` + `Disallow: /`
- `curl https://<staging-host>/api/v1/health` → `{"ok":true,"env":"staging",...}`
- Open `/` → L1–L4 partner listings + demo self-listing visible with `Ảnh minh hoạ` labels.
- Open `/nha-tro/minh-trung-royalhomesg` → partner listings visible, CTA is `0976 701 703` (no partner private phone).
