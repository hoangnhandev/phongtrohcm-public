import { and, asc, count, desc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import type { Database } from '@/db';
import { submitListingIndexNowById } from '@/db/indexnow';
import type { Env } from '@/env';
import {
  areas,
  auditLog,
  blocklist,
  listingCosts,
  listings,
  moderationFlags,
  partners,
  photos,
  reports,
  settings,
  users,
  verifications,
  wards,
} from '@/db/schema';
import { bumpCacheVersion } from '@/lib/cache-version';
import { newId } from '@/lib/id';
import {
  classifyRiskLevel,
  DEFAULT_BANNED_PHRASES,
  evaluateAutoFlags,
  hammingDistanceHex,
  type AutoFlagEvaluation,
  type ExistingDhashCandidate,
  type PhotoFlagCandidate,
} from '@/lib/moderation-flags';
import { deriveMediaVariantKeys } from '@/lib/media';
import { getAdminSidebarCounts } from '@/server/admin-sidebar';
import type { SessionUser } from '@/server/auth';

export class ModerationError extends Error {
  readonly code: string;
  readonly status: 400 | 403 | 404;
  readonly message_vi: string;

  constructor(code: string, status: 400 | 403 | 404, message_vi: string) {
    super(message_vi);
    this.code = code;
    this.status = status;
    this.message_vi = message_vi;
  }
}

export async function recordAuditLog(
  db: Database,
  params: {
    actorUserId: string | null;
    actorIpHash?: string | null;
    action: string;
    entity: string;
    entityId: string;
    diff?: Record<string, unknown> | null;
  }
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const id = `aud_${newId()}`;
  await db.insert(auditLog).values({
    id,
    actor_user_id: params.actorUserId,
    actor_ip_hash: params.actorIpHash ?? null,
    action: params.action,
    entity: params.entity,
    entity_id: params.entityId,
    diff_json: params.diff ? JSON.stringify(params.diff) : null,
    at: now,
    created_at: now,
    updated_at: now,
  });
  return id;
}

async function loadBannedPhrases(db: Database): Promise<string[]> {
  const phraseSet = new Set<string>(DEFAULT_BANNED_PHRASES);

  const [settingRow] = await db
    .select({ value_json: settings.value_json })
    .from(settings)
    .where(eq(settings.key, 'banned_phrases'))
    .limit(1);

  if (settingRow?.value_json) {
    try {
      const parsed = JSON.parse(settingRow.value_json);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item.trim()) phraseSet.add(item.trim());
        }
      }
    } catch {
      // ignore malformed setting
    }
  }

  const blocklistPhrases = await db
    .select({ value: blocklist.value })
    .from(blocklist)
    .where(eq(blocklist.kind, 'phrase'));

  for (const row of blocklistPhrases) {
    if (row.value.trim()) phraseSet.add(row.value.trim());
  }

  return [...phraseSet];
}

export async function runAutoModerationForListing(
  db: Database,
  params: {
    listingId: string;
    landlordId: string | null;
    userCreatedAtSec: number;
    userPhoneE164: string | null;
    recentSubmissions24h: number;
    title: string;
    description: string | null;
    type: string;
    priceMonth: number;
    wardId: string;
    areaId: string;
    geoMismatchM: number | null;
    listingPhotos: readonly PhotoFlagCandidate[];
  }
): Promise<AutoFlagEvaluation> {
  const now = Math.floor(Date.now() / 1000);

  // 1. Comparable prices (ward first, fallback to area)
  const wardRows = await db
    .select({ price_month: listings.price_month })
    .from(listings)
    .where(
      and(
        eq(listings.status, 'active'),
        eq(listings.type, params.type as typeof listings.$inferSelect.type),
        eq(listings.ward_id, params.wardId),
        ne(listings.id, params.listingId)
      )
    );

  let comparablePrices = wardRows.map((r) => r.price_month);
  let priceAreaLabel: string | null = null;

  if (comparablePrices.length >= 5) {
    const [wardRow] = await db
      .select({ name: wards.name })
      .from(wards)
      .where(eq(wards.id, params.wardId))
      .limit(1);
    priceAreaLabel = wardRow?.name ?? null;
  } else {
    const areaRows = await db
      .select({ price_month: listings.price_month })
      .from(listings)
      .where(
        and(
          eq(listings.status, 'active'),
          eq(listings.type, params.type as typeof listings.$inferSelect.type),
          eq(listings.area_id, params.areaId),
          ne(listings.id, params.listingId)
        )
      );
    comparablePrices = areaRows.map((r) => r.price_month);
    const [areaRow] = await db
      .select({ name: areas.name })
      .from(areas)
      .where(eq(areas.id, params.areaId))
      .limit(1);
    priceAreaLabel = areaRow?.name ?? null;
  }

  // 2. Blocklist entries
  const blockRows = await db.select().from(blocklist);
  const blocklistPhones = blockRows.filter((b) => b.kind === 'phone').map((b) => b.value);
  const blocklistAccounts = blockRows.filter((b) => b.kind === 'bank_account').map((b) => b.value);
  const otherDhashes: ExistingDhashCandidate[] = blockRows
    .filter((b) => b.kind === 'dhash')
    .map((b) => ({ dhash: b.value, source: 'blocklist' as const }));

  // 3. Other landlords' photo dHashes
  const photoDhashes = params.listingPhotos.map((p) => p.dhash).filter((d): d is string => Boolean(d));
  if (photoDhashes.length > 0) {
    const otherPhotoRows = await db
      .select({
        dhash: photos.dhash,
        listingId: listings.id,
        publicId: listings.public_id,
        landlordId: listings.landlord_id,
      })
      .from(photos)
      .innerJoin(listings, eq(photos.listing_id, listings.id))
      .where(ne(photos.listing_id, params.listingId));

    for (const row of otherPhotoRows) {
      if (!row.dhash) continue;
      if (params.landlordId && row.landlordId && row.landlordId === params.landlordId) continue;
      otherDhashes.push({
        dhash: row.dhash,
        listingPublicId: row.publicId,
        source: 'listing',
      });
    }
  }

  const bannedPhrases = await loadBannedPhrases(db);

  const evaluation = evaluateAutoFlags({
    nowSec: now,
    userCreatedAtSec: params.userCreatedAtSec,
    recentSubmissions24h: params.recentSubmissions24h,
    title: params.title,
    description: params.description,
    priceMonth: params.priceMonth,
    comparablePrices,
    priceAreaLabel,
    geoMismatchM: params.geoMismatchM,
    photos: params.listingPhotos,
    otherDhashes,
    userPhoneE164: params.userPhoneE164,
    blocklistPhones,
    blocklistAccounts,
    bannedPhrases,
  });

  // Replace previous auto flags for this listing
  await db
    .delete(moderationFlags)
    .where(and(eq(moderationFlags.listing_id, params.listingId), eq(moderationFlags.auto, true)));

  for (const flag of evaluation.flags) {
    await db.insert(moderationFlags).values({
      id: newId(),
      listing_id: params.listingId,
      code: flag.code,
      severity: flag.severity,
      detail: flag.detail,
      auto: true,
      created_at: now,
      updated_at: now,
    });
  }

  return evaluation;
}

/**
 * SPEC-P1 §10.7: 3 independent `scam` reports (distinct ip_hash) auto-hide the listing (`pending`).
 */
export async function checkReportAutoHide(
  db: Database,
  listingId: string
): Promise<{ autoHidden: boolean; distinctScamReporters: number }> {
  const scamRows = await db
    .select({ ip_hash: reports.ip_hash })
    .from(reports)
    .where(and(eq(reports.listing_id, listingId), eq(reports.reason, 'scam'), eq(reports.status, 'open')));

  const distinctIps = new Set(scamRows.map((r) => r.ip_hash));
  if (distinctIps.size < 3) {
    return { autoHidden: false, distinctScamReporters: distinctIps.size };
  }

  const [listing] = await db
    .select({
      id: listings.id,
      status: listings.status,
      area_id: listings.area_id,
      risk_score: listings.risk_score,
    })
    .from(listings)
    .where(eq(listings.id, listingId))
    .limit(1);

  if (!listing) {
    return { autoHidden: false, distinctScamReporters: distinctIps.size };
  }

  const now = Math.floor(Date.now() / 1000);
  if (listing.status === 'active') {
    await db
      .update(listings)
      .set({
        status: 'pending',
        risk_score: Math.max(listing.risk_score, 60),
        updated_at: now,
      })
      .where(eq(listings.id, listingId));

    await db.insert(moderationFlags).values({
      id: newId(),
      listing_id: listingId,
      code: 'SCAM_REPORTS',
      severity: 3,
      detail: `Tự động ẩn sau ${distinctIps.size} báo cáo lừa đảo độc lập`,
      auto: true,
      created_at: now,
      updated_at: now,
    });

    await recordAuditLog(db, {
      actorUserId: null,
      action: 'listing.auto_hide_scam_reports',
      entity: 'listing',
      entityId: listingId,
      diff: { from_status: 'active', to_status: 'pending', distinct_scam_reporters: distinctIps.size },
    });

    await bumpCacheVersion(db, { areaId: listing.area_id });
    return { autoHidden: true, distinctScamReporters: distinctIps.size };
  }

  return { autoHidden: false, distinctScamReporters: distinctIps.size };
}

export type QueueTab = 'pending' | 'changes' | 'handled';

export interface AdminQueuePhotoDto {
  id: string;
  url: string;
  alt: string;
  is_cover: boolean;
  duplicate_public_id: string | null;
}

export interface AdminQueueFlagDto {
  id: string;
  code: string;
  severity: number;
  detail: string | null;
  auto: boolean;
  resolved_at: number | null;
}

export interface AdminQueueItemDto {
  id: string;
  public_id: string;
  slug: string;
  title: string;
  description: string;
  status: string;
  owner_kind: 'partner' | 'self';
  partner_id: string | null;
  partner_name: string | null;
  price_month: number;
  area_m2: number;
  ward_name: string;
  area_name: string;
  risk_score: number;
  risk_level: 'high' | 'medium' | 'low';
  submitted_at: number;
  landlord_id: string | null;
  landlord_name: string;
  landlord_phone_masked: string | null;
  landlord_is_new: boolean;
  landlord_created_at: number | null;
  has_cccd_verification: boolean;
  costs_complete: boolean;
  costs_summary: string;
  flags: AdminQueueFlagDto[];
  photos: AdminQueuePhotoDto[];
  bullet_highlights: string[];
}

export interface AdminQueueResponse {
  tab: QueueTab;
  banned_phrases: string[];
  counts: {
    pending: number;
    changes: number;
    handled: number;
    sidebar: {
      queue: number;
      leads: number;
      viewings: number;
      managed: number;
      partners: number;
      self: number;
      reports: number;
    };
  };
  items: AdminQueueItemDto[];
}

function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  const local = digits.startsWith('84') ? `0${digits.slice(2)}` : digits;
  if (local.length < 7) return local;
  return `${local.slice(0, 2)}xx xxx ${local.slice(-3)}`;
}

export async function getAdminModerationQueue(
  db: Database,
  opts: {
    tab?: QueueTab;
    ownerFilter?: 'all' | 'managed' | 'self';
    partnerId?: string;
    autoFallbackToHandled?: boolean;
  } = {}
): Promise<AdminQueueResponse> {
  let tab: QueueTab = opts.tab ?? 'pending';
  const now = Math.floor(Date.now() / 1000);
  const sevenDaysAgo = now - 7 * 24 * 60 * 60;

  const scopeConditions = [isNull(listings.deleted_at)];
  if (opts.ownerFilter === 'managed') {
    scopeConditions.push(or(eq(listings.is_managed, true), eq(listings.owner_kind, 'partner'))!);
  } else if (opts.ownerFilter === 'self') {
    scopeConditions.push(eq(listings.owner_kind, 'self'));
  }

  if (opts.partnerId === 'self') {
    scopeConditions.push(eq(listings.owner_kind, 'self'));
  } else if (opts.partnerId && opts.partnerId !== 'all') {
    scopeConditions.push(eq(listings.partner_id, opts.partnerId));
  }

  // Sidebar + scoped tab counts + active banned phrases
  const [
    pendingCountRow,
    changesFlagsRows,
    handledCountRow,
    sidebar,
    bannedPhrases,
  ] = await Promise.all([
    db
      .select({ total: count() })
      .from(listings)
      .where(and(...scopeConditions, eq(listings.status, 'pending'))),
    db
      .select({ listing_id: moderationFlags.listing_id })
      .from(moderationFlags)
      .innerJoin(listings, eq(moderationFlags.listing_id, listings.id))
      .where(
        and(
          ...scopeConditions,
          eq(moderationFlags.code, 'CHANGES_REQUESTED'),
          isNull(moderationFlags.resolved_at),
          eq(listings.status, 'draft')
        )
      ),
    db
      .select({ total: count() })
      .from(listings)
      .where(and(...scopeConditions, inArray(listings.status, ['active', 'rejected']))),
    getAdminSidebarCounts(db),
    loadBannedPhrases(db),
  ]);

  const changesListingIds = [...new Set(changesFlagsRows.map((r) => r.listing_id))];
  const pendingTotal = Number(pendingCountRow[0]?.total ?? 0);
  const handledTotal = Number(handledCountRow[0]?.total ?? 0);

  if (opts.autoFallbackToHandled && tab === 'pending' && pendingTotal === 0 && handledTotal > 0) {
    tab = 'handled';
  }

  let targetRows: Array<{
    id: string;
    public_id: string;
    slug: string;
    title: string;
    description: string;
    status: string;
    owner_kind: 'partner' | 'self';
    partner_id: string | null;
    landlord_id: string | null;
    price_month: number;
    area_m2: number;
    risk_score: number;
    updated_at: number;
    ward_name: string;
    area_name: string;
  }> = [];

  const baseSelect = {
    id: listings.id,
    public_id: listings.public_id,
    slug: listings.slug,
    title: listings.title,
    description: listings.description,
    status: listings.status,
    owner_kind: listings.owner_kind,
    partner_id: listings.partner_id,
    landlord_id: listings.landlord_id,
    price_month: listings.price_month,
    area_m2: listings.area_m2,
    risk_score: listings.risk_score,
    updated_at: listings.updated_at,
    ward_name: wards.name,
    area_name: areas.name,
  };

  if (tab === 'pending') {
    targetRows = await db
      .select(baseSelect)
      .from(listings)
      .innerJoin(wards, eq(listings.ward_id, wards.id))
      .innerJoin(areas, eq(listings.area_id, areas.id))
      .where(and(...scopeConditions, eq(listings.status, 'pending')))
      .orderBy(desc(listings.risk_score), asc(listings.updated_at))
      .limit(50);
  } else if (tab === 'changes') {
    if (changesListingIds.length > 0) {
      targetRows = await db
        .select(baseSelect)
        .from(listings)
        .innerJoin(wards, eq(listings.ward_id, wards.id))
        .innerJoin(areas, eq(listings.area_id, areas.id))
        .where(and(...scopeConditions, inArray(listings.id, changesListingIds)))
        .orderBy(desc(listings.updated_at))
        .limit(50);
    }
  } else {
    targetRows = await db
      .select(baseSelect)
      .from(listings)
      .innerJoin(wards, eq(listings.ward_id, wards.id))
      .innerJoin(areas, eq(listings.area_id, areas.id))
      .where(and(...scopeConditions, inArray(listings.status, ['active', 'rejected'])))
      .orderBy(desc(listings.updated_at))
      .limit(50);
  }

  const listingIds = targetRows.map((r) => r.id);
  const landlordIds = [...new Set(targetRows.map((r) => r.landlord_id).filter((x): x is string => Boolean(x)))];
  const partnerIds = [...new Set(targetRows.map((r) => r.partner_id).filter((x): x is string => Boolean(x)))];

  const [flagRows, photoRows, costRows, userRows, partnerRows, verifRows] =
    listingIds.length === 0
      ? [[], [], [], [], [], []]
      : await Promise.all([
          db.select().from(moderationFlags).where(inArray(moderationFlags.listing_id, listingIds)),
          db
            .select()
            .from(photos)
            .where(inArray(photos.listing_id, listingIds))
            .orderBy(asc(photos.sort)),
          db.select().from(listingCosts).where(inArray(listingCosts.listing_id, listingIds)),
          landlordIds.length > 0
            ? db.select().from(users).where(inArray(users.id, landlordIds))
            : Promise.resolve([]),
          partnerIds.length > 0
            ? db.select().from(partners).where(inArray(partners.id, partnerIds))
            : Promise.resolve([]),
          landlordIds.length > 0
            ? db
                .select({ user_id: verifications.user_id, type: verifications.type })
                .from(verifications)
                .where(inArray(verifications.user_id, landlordIds))
            : Promise.resolve([]),
        ]);

  // For duplicate photo badge display on pending items with PHOTO_REUSE
  const reuseListingIds = new Set(
    flagRows.filter((f) => f.code === 'PHOTO_REUSE').map((f) => f.listing_id)
  );
  const otherDhashRows =
    reuseListingIds.size > 0
      ? await db
          .select({
            dhash: photos.dhash,
            listingId: listings.id,
            publicId: listings.public_id,
            landlordId: listings.landlord_id,
          })
          .from(photos)
          .innerJoin(listings, eq(photos.listing_id, listings.id))
      : [];

  const userMap = new Map(userRows.map((u) => [u.id, u]));
  const partnerMap = new Map(partnerRows.map((p) => [p.id, p]));
  const costMap = new Map(costRows.map((c) => [c.listing_id, c]));
  const _cccdUserSet = new Set(verifRows.filter((v) => v.type === 'cccd').map((v) => v.user_id));

  const items: AdminQueueItemDto[] = targetRows.map((row) => {
    const rowFlags: AdminQueueFlagDto[] = flagRows
      .filter((f) => f.listing_id === row.id)
      .map((f) => ({
        id: f.id,
        code: f.code,
        severity: f.severity,
        detail: f.detail,
        auto: f.auto,
        resolved_at: f.resolved_at,
      }));

    const rowPhotos = photoRows.filter((p) => p.listing_id === row.id).map((p) => {
      let duplicatePublicId: string | null = null;
      if (reuseListingIds.has(row.id) && p.dhash) {
        const match = otherDhashRows.find(
          (o) =>
            o.listingId !== row.id &&
            o.dhash &&
            (!row.landlord_id || o.landlordId !== row.landlord_id) &&
            hammingDistanceHex(p.dhash!, o.dhash) <= 6
        );
        duplicatePublicId = match?.publicId ?? null;
      }
      return {
        id: p.id,
        url: `/media/${deriveMediaVariantKeys(p.r2_key_base).w960}`,
        alt: p.alt ?? row.title,
        is_cover: p.is_cover,
        duplicate_public_id: duplicatePublicId,
      };
    });

    const user = row.landlord_id ? userMap.get(row.landlord_id) : undefined;
    const partner = row.partner_id ? partnerMap.get(row.partner_id) : undefined;
    const cost = costMap.get(row.id);
    const costsComplete = Boolean(cost);

    const highlights: string[] = [];
    for (const f of rowFlags.slice(0, 2)) {
      if (f.detail) highlights.push(f.detail);
    }
    if (highlights.length === 0) {
      if (costsComplete) highlights.push('Đủ chi phí');
      if (rowPhotos.length > 0) highlights.push(`${rowPhotos.length} ảnh`);
    }

    return {
      id: row.id,
      public_id: row.public_id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      status: row.status,
      owner_kind: row.owner_kind,
      partner_id: row.partner_id,
      partner_name: partner ? (partner.display_name ?? partner.name) : null,
      price_month: row.price_month,
      area_m2: row.area_m2,
      ward_name: row.ward_name,
      area_name: row.area_name,
      risk_score: row.risk_score,
      risk_level: classifyRiskLevel(row.risk_score),
      submitted_at: row.updated_at,
      landlord_id: row.landlord_id,
      landlord_name: partner
        ? (partner.display_name ?? partner.name)
        : (user?.display_name ?? 'Tài khoản mới'),
      landlord_phone_masked: maskPhone(user?.phone_e164 ?? null),
      landlord_is_new: Boolean(user && user.created_at >= sevenDaysAgo),
      landlord_created_at: user?.created_at ?? null,
      has_cccd_verification: false,
      costs_complete: costsComplete,
      costs_summary: costsComplete
        ? 'Đủ 5 khoản: điện, nước, xe, wifi, rác'
        : 'Thiếu thông tin chi phí bắt buộc',
      flags: rowFlags,
      photos: rowPhotos,
      bullet_highlights: highlights,
    };
  });

  return {
    tab,
    banned_phrases: bannedPhrases,
    counts: {
      pending: pendingTotal,
      changes: changesListingIds.length,
      handled: handledTotal,
      sidebar,
    },
    items,
  };
}

export async function applyAdminListingDecision(
  db: Database,
  params: {
    listingId: string;
    admin: SessionUser;
    decision: 'approve' | 'reject' | 'request_changes';
    reason?: string;
    blockPhone30d?: boolean;
    actorIpHash?: string | null;
    auditVia?: string;
  }
): Promise<{
  listing: { id: string; public_id: string; status: string };
  auditId: string;
  blockedPhone: boolean;
}> {
  const [listing] = await db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      status: listings.status,
      area_id: listings.area_id,
      landlord_id: listings.landlord_id,
      published_at: listings.published_at,
    })
    .from(listings)
    .where(eq(listings.id, params.listingId))
    .limit(1);

  if (!listing) {
    throw new ModerationError('LISTING_NOT_FOUND', 404, 'Không tìm thấy tin đăng.');
  }

  const reason = params.reason?.trim() ?? '';
  if ((params.decision === 'reject' || params.decision === 'request_changes') && !reason) {
    throw new ModerationError(
      'REASON_REQUIRED',
      400,
      'Vui lòng nhập lý do gửi người đăng khi từ chối hoặc yêu cầu sửa.'
    );
  }

  const now = Math.floor(Date.now() / 1000);
  let nextStatus: 'active' | 'rejected' | 'draft';
  let blockedPhone = false;

  if (params.decision === 'approve') {
    nextStatus = 'active';
    await db
      .update(listings)
      .set({
        status: 'active',
        published_at: listing.published_at ?? now,
        available_confirmed_at: now,
        updated_at: now,
      })
      .where(eq(listings.id, listing.id));

    await db
      .update(moderationFlags)
      .set({ resolved_by: params.admin.id, resolved_at: now, updated_at: now })
      .where(and(eq(moderationFlags.listing_id, listing.id), isNull(moderationFlags.resolved_at)));
  } else if (params.decision === 'reject') {
    nextStatus = 'rejected';
    await db
      .update(listings)
      .set({ status: 'rejected', updated_at: now })
      .where(eq(listings.id, listing.id));

    await db
      .update(moderationFlags)
      .set({ resolved_by: params.admin.id, resolved_at: now, updated_at: now })
      .where(and(eq(moderationFlags.listing_id, listing.id), isNull(moderationFlags.resolved_at)));

    if (params.blockPhone30d && listing.landlord_id) {
      const [landlord] = await db
        .select({ phone_e164: users.phone_e164 })
        .from(users)
        .where(eq(users.id, listing.landlord_id))
        .limit(1);
      if (landlord?.phone_e164) {
        await db.insert(blocklist).values({
          id: `blk_${newId()}`,
          kind: 'phone',
          value: landlord.phone_e164,
          reason: `Chặn 30 ngày từ duyệt tin #${listing.public_id}: ${reason}`,
          created_at: now,
          updated_at: now,
        });
        blockedPhone = true;
      }
    }
  } else {
    nextStatus = 'draft';
    await db
      .update(listings)
      .set({ status: 'draft', updated_at: now })
      .where(eq(listings.id, listing.id));

    await db.insert(moderationFlags).values({
      id: newId(),
      listing_id: listing.id,
      code: 'CHANGES_REQUESTED',
      severity: 2,
      detail: reason,
      auto: false,
      created_at: now,
      updated_at: now,
    });
  }

  const auditId = await recordAuditLog(db, {
    actorUserId: params.admin.id,
    actorIpHash: params.actorIpHash,
    action: `listing.${params.decision}`,
    entity: 'listing',
    entityId: listing.id,
    diff: {
      from_status: listing.status,
      to_status: nextStatus,
      reason: reason || null,
      block_phone_30d: blockedPhone,
      ...(params.auditVia ? { via: params.auditVia } : {}),
    },
  });

  if (nextStatus === 'active' || listing.status === 'active') {
    await bumpCacheVersion(db, { areaId: listing.area_id });
  }

  return {
    listing: { id: listing.id, public_id: listing.public_id, status: nextStatus },
    auditId,
    blockedPhone,
  };
}

/**
 * Shared helper used by both `/api/v1/admin/listings/:id/decision` and
 * `/api/admin/listings/:id/decision` (plus `/approve`, `/reject`) so they
 * cannot diverge: applies the decision, records audit, bumps cache, and
 * submits IndexNow.
 */
export async function executeAdminListingDecision(
  db: Database,
  params: {
    listingId: string;
    admin: SessionUser;
    decision: 'approve' | 'reject' | 'request_changes';
    reason?: string;
    blockPhone30d?: boolean;
    actorIpHash: string;
    auditVia?: string;
  },
  runtime: {
    env: Env;
    ctx?: Pick<ExecutionContext, 'waitUntil'>;
  }
) {
  const result = await applyAdminListingDecision(db, params);
  await submitListingIndexNowById(db, result.listing.id, {
    env: runtime.env,
    ctx: runtime.ctx,
  });
  return result;
}
