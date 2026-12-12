# Admin API (`/api/admin`)

Bearer-token authenticated Admin API for agents and automation. Mounted at `/api/admin` (with `/api/admin/v1` alias), independent of session cookies and CSRF origin checks.

## Authentication

- Header: `Authorization: Bearer <token>`
- Secret: `ADMIN_API_TOKEN` (Wrangler secret, never stored in git).
- Missing `ADMIN_API_TOKEN` in worker env -> `503 ADMIN_API_DISABLED`.
- Missing, malformed, or invalid token -> `401 UNAUTHORIZED`.
- Token is compared in constant time via SHA-256 + `timingSafeEqual`.
- Every response includes `X-Request-Id`. Error responses have shape `{ error: { code, message_vi, field_errors? }, request_id }`.

## Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/admin/whoami` | Health/auth check, returns `{ ok, env, endpoints }` |
| `GET` | `/api/admin/listings` | List listings (`status`, `area_id`, `area_slug`, `partner_id`, `owner_kind`, `is_managed`, `q`, `limit`, `cursor`, `include_deleted`) |
| `GET` | `/api/admin/listings/:id` | Full listing detail (by `id` or `public_id`), unmasked owner phone, partner, costs, photos, badges, flags, last 10 audit logs |
| `POST` | `/api/admin/listings/:id/decision` | `{ decision: 'approve' \| 'reject' \| 'request_changes', reason?, block_phone_30d? }` |
| `POST` | `/api/admin/listings/:id/approve` | Convenience approve |
| `POST` | `/api/admin/listings/:id/reject` | Convenience reject (`reason` required) |
| `POST` | `/api/admin/listings/:id/hide` | Hide listing (`admin_hidden`) |
| `POST` | `/api/admin/listings/:id/unhide` | Restore `admin_hidden` listing |
| `PATCH` | `/api/admin/listings/:id` | Update `price_month` and/or `status` (`active\|rented\|stale\|archived\|admin_hidden`) |
| `PUT` | `/api/admin/listings/:id/partner` | `{ partner_id: string \| null, is_managed?: boolean }` (sets `owner_kind` + `is_managed` together) |
| `GET` | `/api/admin/partners` | List partners (public summary + listing counts) |
| `GET` | `/api/admin/partners/:id` | Partner detail (public summary + listing counts) |
| `PATCH` | `/api/admin/partners/:id` | Update `{ display_name?, name?, intro?, status? }` |
| `POST` | `/api/admin/cache/bump` | Bump global (and optional `area_slug` / `area_id`) `cache_version` |
| `POST` | `/api/admin/review-webhook/test` | Send test `listing.pending` webhook and return `{ ok, skipped?, reason?, status? }` |

## Curl Examples

Store your token in `~/.secrets/phongtrohcm-admin-api-token` (never in the repo):

```bash
# 1. Check auth & endpoints
curl -sS https://phongtrohcm.com/api/admin/whoami \
  -H "Authorization: Bearer $(cat ~/.secrets/phongtrohcm-admin-api-token)"

# 2. List pending listings
curl -sS "https://phongtrohcm.com/api/admin/listings?status=pending&limit=20" \
  -H "Authorization: Bearer $(cat ~/.secrets/phongtrohcm-admin-api-token)"

# 3. Approve a listing
curl -sS -X POST https://phongtrohcm.com/api/admin/listings/<id>/approve \
  -H "Authorization: Bearer $(cat ~/.secrets/phongtrohcm-admin-api-token)"

# 4. Assign partner & managed flag
curl -sS -X PUT https://phongtrohcm.com/api/admin/listings/<id>/partner \
  -H "Authorization: Bearer $(cat ~/.secrets/phongtrohcm-admin-api-token)" \
  -H "Content-Type: application/json" \
  -d '{"partner_id":"<partner_id>","is_managed":true}'

# 5. Test review webhook
curl -sS -X POST https://phongtrohcm.com/api/admin/review-webhook/test \
  -H "Authorization: Bearer $(cat ~/.secrets/phongtrohcm-admin-api-token)"
```
