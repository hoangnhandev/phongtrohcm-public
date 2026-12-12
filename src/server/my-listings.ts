import { and, desc, eq, gte, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Database } from '@/db';
import {
  areas,
  auditLog,
  leads,
  listings,
  listingStatsDaily,
  moderationFlags,
  photos,
  viewings,
  wards,
} from '@/db/schema';
import { bumpCacheVersion } from '@/lib/cache-version';
import { deriveMediaVariantKeys } from '@/lib/media';
import {
  computeNeedsConfirm,
  formatTenantPhoneForLandlord,
  getIctDateDaysAgo,
  STATS_WINDOW_DAYS,
} from '@/lib/my-listings';
import type { SessionUser } from '@/server/auth';

export class MyListingsError extends Error {
  status: 400 | 403 | 404;
  code: string;
  message_vi: string;

  constructor(status: 400 | 403 | 404, code: string, message_vi: string) {
    super(message_vi);
    this.status = status;
    this.code = code;
    this.message_vi = message_vi;
  }
}

export interface LandlordListingItem {
  id: string;
  public_id: string;
  slug: string;
  status: string;
  title: string;
  price_month: number;
  ward_name: string | null;
  area_name: string | null;
  area_slug: string | null;
  cover_url: string | null;
  available_confirmed_at: number | null;
  needs_confirm: boolean;
  confirm_before_label: string | null;
  can_toggle_availability: boolean;
  admin_note: string | null;
  admin_note_kind: 'changes_requested' | 'rejected' | null;
  stats_30d: {
    views: number;
    inquiries: number;
    bookings: number;
  };
  updated_at: number;
}

export interface LandlordListingsResponse {
  items: LandlordListingItem[];
  counts: {
    all: number;
    active: number;
    pending: number;
    rented: number;
    draft: number;
  };
}

export interface LandlordLeadItem {
  id: string;
  listing_id: string;
  listing_title: string;
  source: string;
  stage: string;
  tenant_name: string;
  tenant_phone_display: string;
  phone_masked: boolean;
  viewing_status: string | null;
  slot_start: number | null;
  created_at: number;
}

/**
 * Lists the signed-in landlord's own self-posted listings plus 30-day stats.
 * Enforces strict landlord_id + owner_kind='self' scoping (spec §4 item 5).
 */
export async function listLandlordListings(
  db: Database,
  user: SessionUser,
  opts: { nowSec?: number } = {}
): Promise<LandlordListingsResponse> {
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);

  const rows = await db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      slug: listings.slug,
      status: listings.status,
      title: listings.title,
      price_month: listings.price_month,
      available_confirmed_at: listings.available_confirmed_at,
      published_at: listings.published_at,
      created_at: listings.created_at,
      updated_at: listings.updated_at,
      ward_name: wards.name,
      area_name: areas.name,
      area_slug: areas.slug,
    })
    .from(listings)
    .leftJoin(wards, eq(listings.ward_id, wards.id))
    .leftJoin(areas, eq(listings.area_id, areas.id))
    .where(
      and(
        eq(listings.landlord_id, user.id),
        eq(listings.owner_kind, 'self'),
        isNull(listings.deleted_at),
        ne(listings.status, 'deleted')
      )
    )
    .orderBy(desc(listings.updated_at));

  const listingIds = rows.map((r) => r.id);

  // Fetch cover photo per listing
  const coverMap = new Map<string, string>();
  if (listingIds.length > 0) {
    const photoRows = await db
      .select({
        listing_id: photos.listing_id,
        r2_key_base: photos.r2_key_base,
        is_cover: photos.is_cover,
        sort: photos.sort,
      })
      .from(photos)
      .where(inArray(photos.listing_id, listingIds))
      .orderBy(desc(photos.is_cover), photos.sort);

    for (const p of photoRows) {
      if (!coverMap.has(p.listing_id)) {
        coverMap.set(p.listing_id, `/media/${deriveMediaVariantKeys(p.r2_key_base).w480}`);
      }
    }
  }

  // Fetch latest admin note (request_changes / reject) only for draft & rejected listings
  const adminNoteMap = new Map<
    string,
    { note: string; kind: 'changes_requested' | 'rejected' }
  >();
  const draftIds = rows.filter((r) => r.status === 'draft').map((r) => r.id);
  const rejectedIds = rows.filter((r) => r.status === 'rejected').map((r) => r.id);

  if (draftIds.length > 0) {
    const flagRows = await db
      .select({
        listing_id: moderationFlags.listing_id,
        detail: moderationFlags.detail,
      })
      .from(moderationFlags)
      .where(
        and(
          inArray(moderationFlags.listing_id, draftIds),
          eq(moderationFlags.code, 'CHANGES_REQUESTED'),
          isNull(moderationFlags.resolved_at)
        )
      )
      .orderBy(desc(moderationFlags.created_at));

    for (const f of flagRows) {
      if (!adminNoteMap.has(f.listing_id) && f.detail?.trim()) {
        adminNoteMap.set(f.listing_id, {
          note: f.detail.trim(),
          kind: 'changes_requested',
        });
      }
    }
  }

  if (rejectedIds.length > 0) {
    const auditRows = await db
      .select({
        entity_id: auditLog.entity_id,
        diff_json: auditLog.diff_json,
      })
      .from(auditLog)
      .where(
        and(
          inArray(auditLog.entity_id, rejectedIds),
          eq(auditLog.action, 'listing.reject')
        )
      )
      .orderBy(desc(auditLog.at));

    for (const a of auditRows) {
      if (adminNoteMap.has(a.entity_id) || !a.diff_json) continue;
      try {
        const diff = JSON.parse(a.diff_json) as { reason?: unknown };
        if (typeof diff.reason === 'string' && diff.reason.trim()) {
          adminNoteMap.set(a.entity_id, {
            note: diff.reason.trim(),
            kind: 'rejected',
          });
        }
      } catch {
        // ignore malformed diff_json
      }
    }
  }

  // Aggregate 30-day stats from listing_stats_daily
  const statsMap = new Map<string, { views: number; inquiries: number; bookings: number }>();
  if (listingIds.length > 0) {
    const cutoffDate = getIctDateDaysAgo(nowSec, STATS_WINDOW_DAYS - 1);
    const statRows = await db
      .select({
        listing_id: listingStatsDaily.listing_id,
        views: sql<number>`coalesce(sum(${listingStatsDaily.views}), 0)`,
        inquiries: sql<number>`coalesce(sum(${listingStatsDaily.zalo_clicks} + ${listingStatsDaily.call_clicks}), 0)`,
        bookings: sql<number>`coalesce(sum(${listingStatsDaily.bookings}), 0)`,
      })
      .from(listingStatsDaily)
      .where(
        and(
          inArray(listingStatsDaily.listing_id, listingIds),
          gte(listingStatsDaily.date, cutoffDate)
        )
      )
      .groupBy(listingStatsDaily.listing_id);

    for (const s of statRows) {
      statsMap.set(s.listing_id, {
        views: Number(s.views ?? 0),
        inquiries: Number(s.inquiries ?? 0),
        bookings: Number(s.bookings ?? 0),
      });
    }
  }

  const counts = { all: 0, active: 0, pending: 0, rented: 0, draft: 0 };
  const items: LandlordListingItem[] = rows.map((row) => {
    counts.all += 1;
    if (row.status === 'active') counts.active += 1;
    else if (row.status === 'pending') counts.pending += 1;
    else if (row.status === 'rented') counts.rented += 1;
    else if (row.status === 'draft') counts.draft += 1;

    const confirm = computeNeedsConfirm(
      row.status,
      row.available_confirmed_at,
      row.published_at ?? row.created_at,
      nowSec
    );
    const stats = statsMap.get(row.id) ?? { views: 0, inquiries: 0, bookings: 0 };

    return {
      id: row.id,
      public_id: row.public_id,
      slug: row.slug,
      status: row.status,
      title: row.title || 'Tin nháp chưa đặt tiêu đề',
      price_month: row.price_month,
      ward_name: row.ward_name ?? null,
      area_name: row.area_name ?? null,
      area_slug: row.area_slug ?? null,
      cover_url: coverMap.get(row.id) ?? null,
      available_confirmed_at: row.available_confirmed_at ?? null,
      needs_confirm: confirm.needsConfirm,
      confirm_before_label: confirm.confirmBeforeLabel,
      can_toggle_availability:
        row.status === 'active' || row.status === 'rented' || row.status === 'stale',
      admin_note: adminNoteMap.get(row.id)?.note ?? null,
      admin_note_kind: adminNoteMap.get(row.id)?.kind ?? null,
      stats_30d: stats,
      updated_at: row.updated_at,
    };
  });

  return { items, counts };
}

export async function getLatestAdminNoteForListing(
  db: Database,
  listingId: string,
  status: string
): Promise<{ note: string; kind: 'changes_requested' | 'rejected' } | null> {
  if (status === 'draft') {
    const [flag] = await db
      .select({ detail: moderationFlags.detail })
      .from(moderationFlags)
      .where(
        and(
          eq(moderationFlags.listing_id, listingId),
          eq(moderationFlags.code, 'CHANGES_REQUESTED'),
          isNull(moderationFlags.resolved_at)
        )
      )
      .orderBy(desc(moderationFlags.created_at))
      .limit(1);
    if (flag?.detail?.trim()) {
      return { note: flag.detail.trim(), kind: 'changes_requested' };
    }
    return null;
  }

  if (status === 'rejected') {
    const [row] = await db
      .select({ diff_json: auditLog.diff_json })
      .from(auditLog)
      .where(and(eq(auditLog.entity_id, listingId), eq(auditLog.action, 'listing.reject')))
      .orderBy(desc(auditLog.at))
      .limit(1);
    if (row?.diff_json) {
      try {
        const diff = JSON.parse(row.diff_json) as { reason?: unknown };
        if (typeof diff.reason === 'string' && diff.reason.trim()) {
          return { note: diff.reason.trim(), kind: 'rejected' };
        }
      } catch {
        // ignore
      }
    }
  }

  return null;
}

async function getOwnedSelfListing(db: Database, listingId: string, user: SessionUser) {
  const row = await db
    .select({
      id: listings.id,
      landlord_id: listings.landlord_id,
      owner_kind: listings.owner_kind,
      status: listings.status,
      available_confirmed_at: listings.available_confirmed_at,
      deleted_at: listings.deleted_at,
      area_slug: areas.slug,
    })
    .from(listings)
    .leftJoin(areas, eq(listings.area_id, areas.id))
    .where(eq(listings.id, listingId))
    .get();

  if (!row || row.deleted_at !== null || row.status === 'deleted') {
    throw new MyListingsError(404, 'NOT_FOUND', 'Không tìm thấy tin đăng.');
  }
  if (row.owner_kind !== 'self' || row.landlord_id !== user.id) {
    throw new MyListingsError(403, 'FORBIDDEN', 'Bạn không có quyền thao tác trên tin đăng này.');
  }
  return row;
}

export async function toggleListingAvailability(
  db: Database,
  listingId: string,
  user: SessionUser,
  available: boolean,
  opts: { nowSec?: number } = {}
): Promise<{ id: string; status: 'active' | 'rented'; available_confirmed_at: number | null }> {
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const row = await getOwnedSelfListing(db, listingId, user);

  if (row.status === 'admin_hidden') {
    throw new MyListingsError(
      403,
      'ADMIN_HIDDEN',
      'Tin đã bị quản trị viên ẩn. Liên hệ quản trị viên để được xem lại.'
    );
  }

  if (row.status !== 'active' && row.status !== 'rented' && row.status !== 'stale') {
    throw new MyListingsError(
      400,
      'INVALID_STATUS',
      'Tin đang chờ duyệt hoặc ở bản nháp, chưa thể đổi trạng thái còn trống.'
    );
  }

  const nextStatus: 'active' | 'rented' = available ? 'active' : 'rented';
  const nextConfirmedAt = available ? nowSec : row.available_confirmed_at;

  await db
    .update(listings)
    .set({
      status: nextStatus,
      available_confirmed_at: nextConfirmedAt,
      updated_at: nowSec,
    })
    .where(eq(listings.id, row.id));

  await bumpCacheVersion(db, { areaId: row.area_slug ?? undefined });

  return {
    id: row.id,
    status: nextStatus,
    available_confirmed_at: nextConfirmedAt ?? null,
  };
}

export async function confirmListingAvailability(
  db: Database,
  listingId: string,
  user: SessionUser,
  opts: { nowSec?: number } = {}
): Promise<{ id: string; status: string; available_confirmed_at: number }> {
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const row = await getOwnedSelfListing(db, listingId, user);

  if (row.status === 'admin_hidden') {
    throw new MyListingsError(
      403,
      'ADMIN_HIDDEN',
      'Tin đã bị quản trị viên ẩn. Liên hệ quản trị viên để được xem lại.'
    );
  }

  if (row.status !== 'active' && row.status !== 'stale') {
    throw new MyListingsError(
      400,
      'INVALID_STATUS',
      'Chỉ có thể xác nhận còn trống cho tin đang hiển thị hoặc tạm ẩn.'
    );
  }

  const nextStatus = row.status === 'stale' ? 'active' : row.status;

  await db
    .update(listings)
    .set({
      status: nextStatus,
      available_confirmed_at: nowSec,
      updated_at: nowSec,
    })
    .where(eq(listings.id, row.id));

  if (row.status === 'stale') {
    await bumpCacheVersion(db, { areaId: row.area_slug ?? undefined });
  }

  return {
    id: row.id,
    status: nextStatus,
    available_confirmed_at: nowSec,
  };
}

/**
 * Lists leads for the signed-in landlord's own self-posted listings.
 * Tenant phone is masked until the associated viewing is confirmed or done.
 */
export async function listLandlordLeads(
  db: Database,
  user: SessionUser
): Promise<LandlordLeadItem[]> {
  const rows = await db
    .select({
      id: leads.id,
      listing_id: leads.listing_id,
      listing_title: listings.title,
      source: leads.source,
      stage: leads.stage,
      tenant_name: leads.tenant_name,
      tenant_phone_e164: leads.tenant_phone_e164,
      created_at: leads.created_at,
      viewing_status: viewings.status,
      slot_start: viewings.slot_start,
    })
    .from(leads)
    .innerJoin(listings, eq(leads.listing_id, listings.id))
    .leftJoin(viewings, eq(viewings.lead_id, leads.id))
    .where(
      and(
        eq(listings.landlord_id, user.id),
        eq(listings.owner_kind, 'self'),
        isNull(listings.deleted_at),
        isNull(leads.deleted_at)
      )
    )
    .orderBy(desc(leads.created_at))
    .limit(50);

  return rows.map((row) => {
    const phone = formatTenantPhoneForLandlord(row.tenant_phone_e164, row.viewing_status);
    return {
      id: row.id,
      listing_id: row.listing_id ?? '',
      listing_title: row.listing_title,
      source: row.source,
      stage: row.stage,
      tenant_name: row.tenant_name?.trim() || 'Khách quan tâm',
      tenant_phone_display: phone.display,
      phone_masked: phone.is_masked,
      viewing_status: row.viewing_status ?? null,
      slot_start: row.slot_start ?? null,
      created_at: row.created_at,
    };
  });
}
