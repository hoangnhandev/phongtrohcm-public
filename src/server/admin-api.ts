import { and, asc, count, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { createDb, type Database } from '@/db';
import { submitListingIndexNowById } from '@/db/indexnow';
import {
  areas,
  auditLog,
  landlordProfiles,
  listingAmenities,
  listingCosts,
  listings,
  moderationFlags,
  partners,
  photos,
  users,
  verifications,
  wards,
} from '@/db/schema';
import type { Env } from '@/env';
import { computeListingBadges, isListingManaged } from '@/lib/badges';
import { bumpCacheVersion, getCacheVersionState } from '@/lib/cache-version';
import { deriveMediaVariantKeys } from '@/lib/media';
import { timingSafeEqual } from '@/lib/signed-url';
import {
  AdminOpsError,
  restoreAdminHiddenListing,
} from '@/server/admin-ops';
import type { SessionUser } from '@/server/auth';
import {
  executeAdminListingDecision,
  ModerationError,
  recordAuditLog,
} from '@/server/moderation';
import { PartnerError, updateAdminPartner } from '@/server/partners';
import { buildReviewWebhookPayload, sendReviewWebhook } from '@/server/review-webhook';

type AdminApiEnv = {
  Bindings: Env;
  Variables: {
    requestId: string;
  };
};

const ALLOWED_PATCH_STATUSES = new Set(['active', 'rented', 'stale', 'archived', 'admin_hidden']);
const MIN_PRICE_VND = 500_000;
const MAX_PRICE_VND = 100_000_000;

function jsonError(
  c: Context<AdminApiEnv>,
  status: 400 | 401 | 403 | 404 | 409 | 500 | 503,
  code: string,
  message_vi: string,
  field_errors?: Record<string, string>
) {
  const request_id = c.get('requestId');
  return c.json(
    {
      error: {
        code,
        message_vi,
        ...(field_errors ? { field_errors } : {}),
      },
      request_id,
    },
    status
  );
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(digest);
}

function getClientIpHash(c: Context<AdminApiEnv>): string {
  const raw =
    c.req.header('cf-connecting-ip') ??
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    'local';
  return raw.slice(0, 64);
}

async function resolveAdminActor(db: Database, env: Env): Promise<SessionUser | null> {
  const adminPhones = (env.ADMIN_PHONES ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  const candidates = await db
    .select({
      id: users.id,
      phone_e164: users.phone_e164,
      display_name: users.display_name,
      role: users.role,
      status: users.status,
    })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.status, 'active')))
    .orderBy(asc(users.created_at), asc(users.id));

  if (candidates.length === 0) return null;

  const preferred =
    adminPhones.length > 0
      ? candidates.find((u) => u.phone_e164 && adminPhones.includes(u.phone_e164))
      : undefined;
  const chosen = preferred ?? candidates[0]!;

  return {
    id: chosen.id,
    phone_e164: chosen.phone_e164 ?? '',
    display_name: chosen.display_name,
    role: 'admin',
    status: 'active',
    phone_verified_at: null,
    firebase_uid: null,
    zalo_id: null,
  };
}

async function findListingByIdOrPublicId(db: Database, idOrPublicId: string) {
  return db
    .select()
    .from(listings)
    .where(
      and(
        or(eq(listings.id, idOrPublicId), eq(listings.public_id, idOrPublicId)),
        isNull(listings.deleted_at)
      )
    )
    .get();
}

function handleDomainError(c: Context<AdminApiEnv>, err: unknown) {
  if (err instanceof ModerationError || err instanceof AdminOpsError || err instanceof PartnerError) {
    const status = (err.status as 400 | 404 | 409 | 500) || 400;
    return jsonError(c, status, err.code, err.message_vi);
  }
  throw err;
}

const routes = new Hono<AdminApiEnv>();

routes.get('/whoami', (c) => {
  return c.json({
    ok: true,
    env: c.env.APP_ENV ?? 'local',
    endpoints: [
      'GET /whoami',
      'GET /listings',
      'GET /listings/:id',
      'POST /listings/:id/decision',
      'POST /listings/:id/approve',
      'POST /listings/:id/reject',
      'POST /listings/:id/hide',
      'POST /listings/:id/unhide',
      'PATCH /listings/:id',
      'PUT /listings/:id/partner',
      'GET /partners',
      'GET /partners/:id',
      'PATCH /partners/:id',
      'POST /cache/bump',
      'POST /review-webhook/test',
    ],
  });
});

routes.get('/listings', async (c) => {
  const db = createDb(c.env.DB);
  const status = c.req.query('status')?.trim();
  const areaId = c.req.query('area_id')?.trim();
  const areaSlug = c.req.query('area_slug')?.trim();
  const partnerId = c.req.query('partner_id')?.trim();
  const ownerKind = c.req.query('owner_kind')?.trim();
  const isManagedParam = c.req.query('is_managed')?.trim();
  const q = c.req.query('q')?.trim();
  const includeDeleted = c.req.query('include_deleted') === 'true';
  const cursorRaw = c.req.query('cursor')?.trim();
  const limitRaw = Number.parseInt(c.req.query('limit') ?? '50', 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50;

  const conditions = [];
  if (!includeDeleted) {
    conditions.push(isNull(listings.deleted_at));
  }
  if (status) {
    conditions.push(eq(listings.status, status as typeof listings.$inferSelect.status));
  }
  if (areaId) {
    conditions.push(eq(listings.area_id, areaId));
  }
  if (areaSlug) {
    conditions.push(eq(areas.slug, areaSlug));
  }
  if (partnerId) {
    conditions.push(eq(listings.partner_id, partnerId));
  }
  if (ownerKind === 'partner' || ownerKind === 'self') {
    conditions.push(eq(listings.owner_kind, ownerKind));
  }
  if (isManagedParam === 'true' || isManagedParam === '1') {
    conditions.push(eq(listings.is_managed, true));
  } else if (isManagedParam === 'false' || isManagedParam === '0') {
    conditions.push(eq(listings.is_managed, false));
  }
  if (q) {
    const pattern = `%${q}%`;
    conditions.push(
      or(
        sql`${listings.title} LIKE ${pattern}`,
        sql`${listings.public_id} LIKE ${pattern}`,
        sql`${listings.id} LIKE ${pattern}`
      )!
    );
  }
  if (cursorRaw) {
    const cursorTs = Number.parseInt(cursorRaw, 10);
    if (Number.isFinite(cursorTs)) {
      conditions.push(lt(listings.updated_at, cursorTs));
    }
  }

  const rows = await db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      title: listings.title,
      status: listings.status,
      price_month: listings.price_month,
      area_name: areas.name,
      area_slug: areas.slug,
      owner_kind: listings.owner_kind,
      partner_id: listings.partner_id,
      is_managed: listings.is_managed,
      landlord_id: listings.created_by,
      created_at: listings.created_at,
      updated_at: listings.updated_at,
      published_at: listings.published_at,
    })
    .from(listings)
    .leftJoin(areas, eq(listings.area_id, areas.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(listings.updated_at), desc(listings.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const ids = pageRows.map((r) => r.id);

  const photoCountMap = new Map<string, number>();
  if (ids.length > 0) {
    const counts = await db
      .select({
        listing_id: photos.listing_id,
        cnt: count(),
      })
      .from(photos)
      .where(inArray(photos.listing_id, ids))
      .groupBy(photos.listing_id);
    for (const row of counts) {
      photoCountMap.set(row.listing_id, Number(row.cnt));
    }
  }

  const items = pageRows.map((r) => ({
    ...r,
    managed: isListingManaged(r.owner_kind, r.is_managed),
    photo_count: photoCountMap.get(r.id) ?? 0,
  }));

  const next_cursor =
    hasMore && pageRows.length > 0 ? String(pageRows[pageRows.length - 1]!.updated_at) : null;

  return c.json({ items, next_cursor });
});

routes.get('/listings/:id', async (c) => {
  const db = createDb(c.env.DB);
  const idParam = c.req.param('id') ?? '';
  const listing = await findListingByIdOrPublicId(db, idParam);
  if (!listing) {
    return jsonError(c, 404, 'LISTING_NOT_FOUND', 'Không tìm thấy tin đăng.');
  }

  const ownerUserId = listing.landlord_id ?? listing.created_by;

  const [areaRow, wardRow, costRows, amenityRows, photoRows, ownerUser, ownerProfile, partnerRow, flagRows, auditRows, verifRows] =
    await Promise.all([
      db.select().from(areas).where(eq(areas.id, listing.area_id)).get(),
      listing.ward_id ? db.select().from(wards).where(eq(wards.id, listing.ward_id)).get() : Promise.resolve(null),
      db.select().from(listingCosts).where(eq(listingCosts.listing_id, listing.id)),
      db.select().from(listingAmenities).where(eq(listingAmenities.listing_id, listing.id)),
      db.select().from(photos).where(eq(photos.listing_id, listing.id)).orderBy(asc(photos.created_at)),
      db
        .select({
          id: users.id,
          display_name: users.display_name,
          phone_e164: users.phone_e164,
          role: users.role,
          status: users.status,
        })
        .from(users)
        .where(eq(users.id, ownerUserId))
        .get(),
      db
        .select({
          call_phone: landlordProfiles.call_phone,
          zalo_phone: landlordProfiles.zalo_phone,
        })
        .from(landlordProfiles)
        .where(eq(landlordProfiles.user_id, ownerUserId))
        .get(),
      listing.partner_id
        ? db
            .select({
              id: partners.id,
              slug: partners.slug,
              name: partners.name,
              display_name: partners.display_name,
            })
            .from(partners)
            .where(eq(partners.id, listing.partner_id))
            .get()
        : Promise.resolve(null),
      db.select().from(moderationFlags).where(eq(moderationFlags.listing_id, listing.id)),
      db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.entity, 'listing'), eq(auditLog.entity_id, listing.id)))
        .orderBy(desc(auditLog.created_at))
        .limit(10),
      db.select().from(verifications).where(eq(verifications.user_id, ownerUserId)),
    ]);

  const amenities = amenityRows.map((a) => a.code);

  const hasPhotoOldFlag = flagRows.some((f) => f.code === 'PHOTO_OLD' && f.resolved_at === null);
  const badges = computeListingBadges({
    ownerKind: listing.owner_kind === 'partner' ? 'partner' : 'self',
    isManaged: listing.is_managed,
    userStatus: (ownerUser?.status as 'active' | 'suspended' | 'banned') ?? 'active',
    verifications: verifRows.map((v) => ({
      id: v.id,
      type: v.type as 'cccd' | 'ownership' | 'deposit_account' | 'site_visit',
      status: v.status as 'pending' | 'approved' | 'rejected',
      checked_at: v.checked_at,
      account_name_matches: v.account_name_matches,
    })),
    hasPhotoOldFlag,
  });

  const origin = new URL(c.req.url).origin;
  const photoUrls = photoRows.map((p) => {
    const variants = deriveMediaVariantKeys(p.r2_key_base);
    return {
      ...p,
      urls: {
        w480: `${origin}/media/${variants.w480}`,
        w960: `${origin}/media/${variants.w960}`,
        w1600: `${origin}/media/${variants.w1600}`,
      },
    };
  });

  return c.json({
    listing: {
      ...listing,
      managed: isListingManaged(listing.owner_kind, listing.is_managed),
      area: areaRow ? { id: areaRow.id, slug: areaRow.slug, name: areaRow.name } : null,
      ward: wardRow ? { id: wardRow.id, slug: wardRow.slug, name: wardRow.name } : null,
    },
    costs: costRows,
    amenities,
    photos: photoUrls,
    media_count: photoRows.length,
    owner: ownerUser
      ? {
          id: ownerUser.id,
          display_name: ownerUser.display_name,
          phone_e164: ownerUser.phone_e164,
          role: ownerUser.role,
          call_phone: ownerProfile?.call_phone ?? null,
          zalo_phone: ownerProfile?.zalo_phone ?? null,
        }
      : null,
    partner: partnerRow ?? null,
    badges,
    moderation_flags: flagRows,
    audit_logs: auditRows,
  });
});

async function handleDecision(
  c: Context<AdminApiEnv>,
  forcedDecision?: 'approve' | 'reject'
) {
  const db = createDb(c.env.DB);
  const admin = await resolveAdminActor(db, c.env);
  if (!admin) {
    return jsonError(c, 503, 'ADMIN_ACTOR_MISSING', 'Không tìm thấy tài khoản admin đang hoạt động.');
  }

  const idParam = c.req.param('id') ?? '';
  const listing = await findListingByIdOrPublicId(db, idParam);
  if (!listing) {
    return jsonError(c, 404, 'LISTING_NOT_FOUND', 'Không tìm thấy tin đăng.');
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    decision?: string;
    reason?: string;
    block_phone_30d?: boolean;
  };
  const decision = forcedDecision ?? body.decision;
  if (decision !== 'approve' && decision !== 'reject' && decision !== 'request_changes') {
    return jsonError(
      c,
      400,
      'INVALID_DECISION',
      'Quyết định duyệt không hợp lệ (approve, reject, request_changes).'
    );
  }

  try {
    const result = await executeAdminListingDecision(
      db,
      {
        listingId: listing.id,
        admin,
        decision,
        reason: typeof body.reason === 'string' ? body.reason : undefined,
        blockPhone30d: Boolean(body.block_phone_30d),
        actorIpHash: getClientIpHash(c),
        auditVia: 'admin_api',
      },
      { env: c.env, ctx: c.executionCtx }
    );
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    return handleDomainError(c, err);
  }
}

routes.post('/listings/:id/decision', (c) => handleDecision(c));
routes.post('/listings/:id/approve', (c) => handleDecision(c, 'approve'));
routes.post('/listings/:id/reject', (c) => handleDecision(c, 'reject'));

routes.post('/listings/:id/hide', async (c) => {
  const db = createDb(c.env.DB);
  const admin = await resolveAdminActor(db, c.env);
  if (!admin) {
    return jsonError(c, 503, 'ADMIN_ACTOR_MISSING', 'Không tìm thấy tài khoản admin đang hoạt động.');
  }

  const listing = await findListingByIdOrPublicId(db, c.req.param('id'));
  if (!listing) {
    return jsonError(c, 404, 'LISTING_NOT_FOUND', 'Không tìm thấy tin đăng.');
  }

  const body = (await c.req.json().catch(() => ({}))) as { reason?: string };
  const nowSec = Math.floor(Date.now() / 1000);
  const prevStatus = listing.status;

  if (prevStatus !== 'admin_hidden') {
    await db
      .update(listings)
      .set({
        status: 'admin_hidden',
        updated_at: nowSec,
      })
      .where(eq(listings.id, listing.id));
  }

  const auditId = await recordAuditLog(db, {
    actorUserId: admin.id,
    actorIpHash: getClientIpHash(c),
    action: 'listing.hide',
    entity: 'listing',
    entityId: listing.id,
    diff: {
      from_status: prevStatus,
      to_status: 'admin_hidden',
      reason: typeof body.reason === 'string' ? body.reason.trim() || null : null,
      via: 'admin_api',
    },
  });

  await bumpCacheVersion(db, { areaId: listing.area_id });
  if (prevStatus === 'active') {
    await submitListingIndexNowById(db, listing.id, { env: c.env, ctx: c.executionCtx });
  }

  return c.json({
    ok: true,
    listing: { id: listing.id, public_id: listing.public_id, status: 'admin_hidden' },
    auditId,
  });
});

routes.post('/listings/:id/unhide', async (c) => {
  const db = createDb(c.env.DB);
  const admin = await resolveAdminActor(db, c.env);
  if (!admin) {
    return jsonError(c, 503, 'ADMIN_ACTOR_MISSING', 'Không tìm thấy tài khoản admin đang hoạt động.');
  }

  const listing = await findListingByIdOrPublicId(db, c.req.param('id'));
  if (!listing) {
    return jsonError(c, 404, 'LISTING_NOT_FOUND', 'Không tìm thấy tin đăng.');
  }

  try {
    const result = await restoreAdminHiddenListing(db, listing.id, admin, getClientIpHash(c));
    await recordAuditLog(db, {
      actorUserId: admin.id,
      actorIpHash: getClientIpHash(c),
      action: 'listing.unhide_api',
      entity: 'listing',
      entityId: listing.id,
      diff: { to_status: result.status, via: 'admin_api' },
    });
    await submitListingIndexNowById(db, listing.id, { env: c.env, ctx: c.executionCtx });
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    return handleDomainError(c, err);
  }
});

routes.patch('/listings/:id', async (c) => {
  const db = createDb(c.env.DB);
  const admin = await resolveAdminActor(db, c.env);
  if (!admin) {
    return jsonError(c, 503, 'ADMIN_ACTOR_MISSING', 'Không tìm thấy tài khoản admin đang hoạt động.');
  }

  const listing = await findListingByIdOrPublicId(db, c.req.param('id'));
  if (!listing) {
    return jsonError(c, 404, 'LISTING_NOT_FOUND', 'Không tìm thấy tin đăng.');
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    price_month?: unknown;
    status?: unknown;
  };

  const updates: Partial<typeof listings.$inferInsert> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};

  if (body.price_month !== undefined) {
    if (
      typeof body.price_month !== 'number' ||
      !Number.isInteger(body.price_month) ||
      body.price_month < MIN_PRICE_VND ||
      body.price_month > MAX_PRICE_VND
    ) {
      return jsonError(
        c,
        400,
        'INVALID_PRICE',
        `Giá thuê phải là số nguyên từ ${MIN_PRICE_VND.toLocaleString('vi-VN')} đến ${MAX_PRICE_VND.toLocaleString('vi-VN')} đ.`,
        { price_month: 'Giá thuê không hợp lệ' }
      );
    }
    before.price_month = listing.price_month;
    after.price_month = body.price_month;
    updates.price_month = body.price_month;
  }

  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !ALLOWED_PATCH_STATUSES.has(body.status)) {
      return jsonError(
        c,
        400,
        'INVALID_STATUS',
        'Trạng thái chỉ được phép là active, rented, stale, archived hoặc admin_hidden.',
        { status: 'Trạng thái không hợp lệ' }
      );
    }
    before.status = listing.status;
    after.status = body.status;
    updates.status = body.status as typeof listings.$inferInsert.status;
  }

  if (Object.keys(updates).length === 0) {
    return jsonError(c, 400, 'NO_CHANGES', 'Không có trường hợp lệ để cập nhật.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  updates.updated_at = nowSec;
  if (updates.status === 'active' && !listing.published_at) {
    updates.published_at = nowSec;
  }

  await db.update(listings).set(updates).where(eq(listings.id, listing.id));

  const auditId = await recordAuditLog(db, {
    actorUserId: admin.id,
    actorIpHash: getClientIpHash(c),
    action: 'listing.patch',
    entity: 'listing',
    entityId: listing.id,
    diff: { before, after, via: 'admin_api' },
  });

  await bumpCacheVersion(db, { areaId: listing.area_id });
  if (listing.status === 'active' || updates.status === 'active') {
    await submitListingIndexNowById(db, listing.id, { env: c.env, ctx: c.executionCtx });
  }

  return c.json({
    ok: true,
    listing: {
      id: listing.id,
      public_id: listing.public_id,
      status: updates.status ?? listing.status,
      price_month: updates.price_month ?? listing.price_month,
    },
    auditId,
  });
});

routes.put('/listings/:id/partner', async (c) => {
  const db = createDb(c.env.DB);
  const admin = await resolveAdminActor(db, c.env);
  if (!admin) {
    return jsonError(c, 503, 'ADMIN_ACTOR_MISSING', 'Không tìm thấy tài khoản admin đang hoạt động.');
  }

  const listing = await findListingByIdOrPublicId(db, c.req.param('id'));
  if (!listing) {
    return jsonError(c, 404, 'LISTING_NOT_FOUND', 'Không tìm thấy tin đăng.');
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    partner_id?: string | null;
    is_managed?: boolean;
  };

  if (body.partner_id !== null && typeof body.partner_id !== 'string') {
    return jsonError(c, 400, 'INVALID_PARTNER_ID', 'partner_id phải là chuỗi hoặc null.');
  }

  let partnerId: string | null = null;
  if (typeof body.partner_id === 'string' && body.partner_id.trim()) {
    const partner = await db
      .select({ id: partners.id })
      .from(partners)
      .where(and(eq(partners.id, body.partner_id.trim()), isNull(partners.deleted_at)))
      .get();
    if (!partner) {
      return jsonError(c, 404, 'PARTNER_NOT_FOUND', 'Không tìm thấy đối tác.');
    }
    partnerId = partner.id;
  }

  const nextOwnerKind: 'partner' | 'self' = partnerId ? 'partner' : 'self';
  const nextIsManaged =
    typeof body.is_managed === 'boolean' ? body.is_managed : partnerId !== null;
  const nowSec = Math.floor(Date.now() / 1000);

  await db
    .update(listings)
    .set({
      partner_id: partnerId,
      owner_kind: nextOwnerKind,
      is_managed: nextIsManaged,
      updated_at: nowSec,
    })
    .where(eq(listings.id, listing.id));

  const auditId = await recordAuditLog(db, {
    actorUserId: admin.id,
    actorIpHash: getClientIpHash(c),
    action: 'listing.partner_assign',
    entity: 'listing',
    entityId: listing.id,
    diff: {
      before: {
        partner_id: listing.partner_id,
        owner_kind: listing.owner_kind,
        is_managed: listing.is_managed,
      },
      after: {
        partner_id: partnerId,
        owner_kind: nextOwnerKind,
        is_managed: nextIsManaged,
      },
      via: 'admin_api',
    },
  });

  await bumpCacheVersion(db, { areaId: listing.area_id });

  return c.json({
    ok: true,
    listing: {
      id: listing.id,
      public_id: listing.public_id,
      partner_id: partnerId,
      owner_kind: nextOwnerKind,
      is_managed: nextIsManaged,
      managed: isListingManaged(nextOwnerKind, nextIsManaged),
    },
    auditId,
  });
});

routes.get('/partners', async (c) => {
  const db = createDb(c.env.DB);
  const rows = await db
    .select({
      id: partners.id,
      slug: partners.slug,
      name: partners.name,
      display_name: partners.display_name,
      status: partners.status,
    })
    .from(partners)
    .where(isNull(partners.deleted_at))
    .orderBy(asc(partners.name));

  const counts = await db
    .select({
      partner_id: listings.partner_id,
      cnt: count(),
    })
    .from(listings)
    .where(isNull(listings.deleted_at))
    .groupBy(listings.partner_id);

  const countMap = new Map<string, number>();
  for (const row of counts) {
    if (row.partner_id) countMap.set(row.partner_id, Number(row.cnt));
  }

  return c.json({
    items: rows.map((p) => ({
      ...p,
      listing_counts: { total: countMap.get(p.id) ?? 0 },
    })),
  });
});

routes.get('/partners/:id', async (c) => {
  const db = createDb(c.env.DB);
  const partner = await db
    .select({
      id: partners.id,
      slug: partners.slug,
      name: partners.name,
      display_name: partners.display_name,
      intro: partners.intro,
      status: partners.status,
      created_at: partners.created_at,
      updated_at: partners.updated_at,
    })
    .from(partners)
    .where(and(eq(partners.id, c.req.param('id')), isNull(partners.deleted_at)))
    .get();

  if (!partner) {
    return jsonError(c, 404, 'PARTNER_NOT_FOUND', 'Không tìm thấy đối tác.');
  }

  const [cntRow] = await db
    .select({ cnt: count() })
    .from(listings)
    .where(and(eq(listings.partner_id, partner.id), isNull(listings.deleted_at)));

  return c.json({
    partner: {
      ...partner,
      listing_counts: { total: Number(cntRow?.cnt ?? 0) },
    },
  });
});

routes.patch('/partners/:id', async (c) => {
  const db = createDb(c.env.DB);
  const admin = await resolveAdminActor(db, c.env);
  if (!admin) {
    return jsonError(c, 503, 'ADMIN_ACTOR_MISSING', 'Không tìm thấy tài khoản admin đang hoạt động.');
  }

  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const updated = await updateAdminPartner(db, c.req.param('id'), admin, body, getClientIpHash(c));
    await recordAuditLog(db, {
      actorUserId: admin.id,
      actorIpHash: getClientIpHash(c),
      action: 'partner.patch_api',
      entity: 'partner',
      entityId: updated.id,
      diff: { fields: Object.keys(body), via: 'admin_api' },
    });
    return c.json({
      ok: true,
      partner: {
        id: updated.id,
        slug: updated.slug,
        name: updated.name,
        display_name: updated.display_name,
        intro: updated.intro,
        status: updated.status,
      },
    });
  } catch (err) {
    return handleDomainError(c, err);
  }
});

routes.post('/cache/bump', async (c) => {
  const db = createDb(c.env.DB);
  const body = (await c.req.json().catch(() => ({}))) as {
    area_slug?: string;
    area_id?: string;
  };

  let areaId: string | undefined;
  if (typeof body.area_id === 'string' && body.area_id.trim()) {
    areaId = body.area_id.trim();
  } else if (typeof body.area_slug === 'string' && body.area_slug.trim()) {
    const areaRow = await db
      .select({ id: areas.id })
      .from(areas)
      .where(eq(areas.slug, body.area_slug.trim()))
      .get();
    if (!areaRow) {
      return jsonError(c, 404, 'AREA_NOT_FOUND', 'Không tìm thấy khu vực.');
    }
    areaId = areaRow.id;
  }

  await bumpCacheVersion(db, areaId ? { areaId } : undefined);
  const state = await getCacheVersionState(db);
  return c.json({ ok: true, cache_version: state });
});

routes.post('/review-webhook/test', async (c) => {
  const origin = new URL(c.req.url).origin;
  const payload = buildReviewWebhookPayload(
    {
      id: 'test-listing-id',
      public_id: 'TEST0001',
      title: 'Test phòng trọ webhook',
      district: 'Bình Thạnh',
      price_month: 3_500_000,
      owner_kind: 'self',
      submitted_at: new Date(),
    },
    origin,
    { test: true }
  );

  const result = await sendReviewWebhook({
    env: c.env,
    payload,
  });

  return c.json({
    ok: result.sent,
    skipped: result.reason === 'not_configured',
    ...(result.reason ? { reason: result.reason } : {}),
    ...(result.status !== undefined ? { status: result.status } : {}),
  });
});

export const adminApiApp = new Hono<AdminApiEnv>().basePath('/api/admin');

adminApiApp.use('*', async (c, next) => {
  const requestId = c.req.header('x-request-id')?.trim() || crypto.randomUUID();
  c.set('requestId', requestId);
  c.header('X-Request-Id', requestId);

  const expected = c.env.ADMIN_API_TOKEN?.trim();
  if (!expected) {
    return jsonError(
      c,
      503,
      'ADMIN_API_DISABLED',
      'Admin API chưa được cấu hình ADMIN_API_TOKEN.'
    );
  }

  const authHeader = c.req.header('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonError(c, 401, 'UNAUTHORIZED', 'Thiếu hoặc sai định dạng Authorization: Bearer.');
  }
  const provided = authHeader.slice('Bearer '.length).trim();
  if (!provided) {
    return jsonError(c, 401, 'UNAUTHORIZED', 'Token không hợp lệ.');
  }

  const [providedHash, expectedHash] = await Promise.all([
    sha256Bytes(provided),
    sha256Bytes(expected),
  ]);
  if (!timingSafeEqual(providedHash, expectedHash)) {
    return jsonError(c, 401, 'UNAUTHORIZED', 'Token không hợp lệ.');
  }

  await next();
  return;
});

adminApiApp.route('/v1', routes);
adminApiApp.route('/', routes);
