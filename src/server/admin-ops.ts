import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { Database } from '@/db';
import { isListingManaged } from '@/lib/badges';
import {
  areas,
  auditLog,
  crosspostLog,
  leads,
  listingCosts,
  listingStatsDaily,
  listings,
  pageIndexState,
  partners,
  photos,
  reports,
  settings,
  viewings,
  wards,
} from '@/db/schema';
import {
  ADMIN_SETTING_KEYS,
  parseAdminSettingsFromRows,
  validateAdminSettingsPayload,
  type AdminSettingsData,
} from '@/lib/admin-settings';
import {
  buildCrosspostTemplates,
  type CrosspostChannel,
  type CrosspostTemplateResult,
} from '@/lib/crosspost';
import { bumpCacheVersion } from '@/lib/cache-version';
import { newId } from '@/lib/id';
import { getPartnerPublicName } from '@/lib/partners';
import { getAdminSidebarCounts, type AdminSidebarCounts } from '@/server/admin-sidebar';
import type { SessionUser } from '@/server/auth';

export class AdminOpsError extends Error {
  status: 400 | 404 | 409;
  code: string;
  message_vi: string;

  constructor(status: 400 | 404 | 409, code: string, message_vi: string) {
    super(message_vi);
    this.status = status;
    this.code = code;
    this.message_vi = message_vi;
  }
}

export type AdminOpsSidebarCounts = AdminSidebarCounts;

export async function getAdminOpsSidebarCounts(db: Database): Promise<AdminOpsSidebarCounts> {
  return getAdminSidebarCounts(db);
}

function formatDateVi(unixSeconds: number): string {
  const ms = unixSeconds > 1e12 ? unixSeconds : unixSeconds * 1000;
  const d = new Date(ms);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export async function listCrosspostListings(db: Database, partnerId?: string) {
  const conditions = [isNull(listings.deleted_at), inArray(listings.status, ['active', 'pending'])];
  if (partnerId === 'self') {
    conditions.push(eq(listings.owner_kind, 'self'));
  } else if (partnerId) {
    conditions.push(eq(listings.partner_id, partnerId));
  }

  const rows = await db
    .select({
      id: listings.id,
      slug: listings.slug,
      title: listings.title,
      price_vnd: listings.price_month,
      status: listings.status,
      partner_id: listings.partner_id,
      owner_kind: listings.owner_kind,
      area_name: areas.name,
    })
    .from(listings)
    .leftJoin(areas, eq(areas.id, listings.area_id))
    .where(and(...conditions))
    .orderBy(desc(listings.updated_at))
    .limit(100);

  return rows;
}

export interface AdminCrosspostResponse {
  listing: {
    id: string;
    slug: string;
    title: string;
    areaName: string;
    wardName: string | null;
    priceVnd: number;
    status: string;
    ownerKind: string;
  };
  templates: CrosspostTemplateResult;
  photos: Array<{
    id: string;
    url960: string;
    filename: string;
    alt: string;
  }>;
  logs: Array<{
    id: string;
    channel: CrosspostChannel;
    groupName: string;
    url: string | null;
    postedAt: number;
  }>;
}

export async function getAdminCrosspostData(
  db: Database,
  listingId: string,
  options: { baseUrl: string; groupName?: string; hotline?: string }
): Promise<AdminCrosspostResponse> {
  const [row] = await db
    .select({
      id: listings.id,
      slug: listings.slug,
      title: listings.title,
      price_vnd: listings.price_month,
      deposit_vnd: listings.deposit_amount,
      deposit_months: listings.deposit_months,
      status: listings.status,
      owner_kind: listings.owner_kind,
      is_managed: listings.is_managed,
      created_at: listings.created_at,
      area_name: areas.name,
      area_slug: areas.slug,
      ward_name: wards.name,
    })
    .from(listings)
    .leftJoin(areas, eq(areas.id, listings.area_id))
    .leftJoin(wards, eq(wards.id, listings.ward_id))
    .where(and(eq(listings.id, listingId), isNull(listings.deleted_at)))
    .limit(1);

  if (!row) {
    throw new AdminOpsError(404, 'LISTING_NOT_FOUND', 'Không tìm thấy tin đăng.');
  }

  const [costRow] = await db
    .select()
    .from(listingCosts)
    .where(eq(listingCosts.listing_id, listingId))
    .limit(1);

  const photoRows = await db
    .select({
      id: photos.id,
      r2_key_base: photos.r2_key_base,
      captured_at: photos.captured_at,
      alt: photos.alt,
      sort: photos.sort,
    })
    .from(photos)
    .where(eq(photos.listing_id, listingId))
    .orderBy(asc(photos.sort));

  const logRows = await db
    .select({
      id: crosspostLog.id,
      channel: crosspostLog.channel,
      group_name: crosspostLog.group_name,
      url: crosspostLog.url,
      posted_at: crosspostLog.posted_at,
    })
    .from(crosspostLog)
    .where(eq(crosspostLog.listing_id, listingId))
    .orderBy(desc(crosspostLog.posted_at))
    .limit(30);

  const badgeParts: string[] = [];
  if (isListingManaged(row.owner_kind, row.is_managed)) {
    badgeParts.push('Do phongtrohcm.com quản lý');
  } else {
    badgeParts.push('Tin đã kiểm duyệt');
  }

  const latestPhotoTs = photoRows[0]?.captured_at ?? row.created_at;
  const resolvedDepositVnd =
    row.deposit_vnd ?? (row.deposit_months ? row.deposit_months * row.price_vnd : null);

  const templates = buildCrosspostTemplates({
    title: row.title,
    slug: row.slug,
    wardName: row.ward_name ?? null,
    areaName: row.area_name ?? 'TP.HCM',
    areaSlug: row.area_slug ?? 'hcm',
    priceVnd: row.price_vnd,
    depositVnd: resolvedDepositVnd,
    costs: {
      elecMode: costRow?.elec_mode,
      elecPrice: costRow?.elec_price,
      waterMode: costRow?.water_mode,
      waterPrice: costRow?.water_price,
      parkingMode: costRow?.parking_mode,
      parkingPrice: costRow?.parking_price,
      wifiMode: costRow?.wifi_mode,
      wifiPrice: costRow?.wifi_price,
      trashMode: costRow?.trash_mode,
      trashPrice: costRow?.trash_price,
    },
    badgeLine: badgeParts.join(' · '),
    photoDateLabel: formatDateVi(latestPhotoTs),
    baseUrl: options.baseUrl,
    groupName: options.groupName,
    hotline: options.hotline,
  });

  return {
    listing: {
      id: row.id,
      slug: row.slug,
      title: row.title,
      areaName: row.area_name ?? 'TP.HCM',
      wardName: row.ward_name ?? null,
      priceVnd: row.price_vnd,
      status: row.status,
      ownerKind: row.owner_kind,
    },
    templates,
    photos: photoRows.map((p, idx) => ({
      id: p.id,
      url960: `/media/${p.r2_key_base}-960.webp`,
      filename: `${row.slug}-${String(idx + 1).padStart(2, '0')}.webp`,
      alt: p.alt || row.title,
    })),
    logs: logRows.map((l) => ({
      id: l.id,
      channel: l.channel,
      groupName: l.group_name,
      url: l.url,
      postedAt: l.posted_at,
    })),
  };
}

export async function logAdminCrosspost(
  db: Database,
  listingId: string,
  admin: SessionUser,
  body: unknown,
  ipHash: string
) {
  if (!body || typeof body !== 'object') {
    throw new AdminOpsError(400, 'INVALID_BODY', 'Dữ liệu ghi nhận không hợp lệ.');
  }
  const obj = body as Record<string, unknown>;
  const channel = obj.channel;
  if (channel !== 'facebook_group' && channel !== 'zalo_group' && channel !== 'other') {
    throw new AdminOpsError(400, 'INVALID_CHANNEL', 'Kênh đăng chéo không hợp lệ.');
  }
  const groupName = typeof obj.groupName === 'string' ? obj.groupName.trim() : '';
  if (!groupName || groupName.length > 160) {
    throw new AdminOpsError(400, 'INVALID_GROUP', 'Vui lòng nhập tên nhóm hợp lệ (1–160 ký tự).');
  }
  const urlRaw = typeof obj.url === 'string' ? obj.url.trim() : '';
  let cleanUrl: string | null = null;
  if (urlRaw) {
    try {
      const parsed = new URL(urlRaw);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('protocol');
      }
      cleanUrl = parsed.toString();
    } catch {
      throw new AdminOpsError(400, 'INVALID_URL', 'Link bài đăng phải bắt đầu bằng http:// hoặc https://.');
    }
  }

  const [existing] = await db
    .select({ id: listings.id })
    .from(listings)
    .where(and(eq(listings.id, listingId), isNull(listings.deleted_at)))
    .limit(1);
  if (!existing) {
    throw new AdminOpsError(404, 'LISTING_NOT_FOUND', 'Không tìm thấy tin đăng.');
  }

  const now = Math.floor(Date.now() / 1000);
  const id = newId();

  await db.insert(crosspostLog).values({
    id,
    listing_id: listingId,
    channel,
    group_name: groupName,
    posted_by: admin.id,
    posted_at: now,
    url: cleanUrl,
    created_at: now,
    updated_at: now,
  });

  await db.insert(auditLog).values({
    id: newId(),
    actor_user_id: admin.id,
    actor_ip_hash: ipHash,
    action: 'crosspost.logged',
    entity: 'crosspost_log',
    entity_id: id,
    diff_json: JSON.stringify({ listing_id: listingId, channel, group_name: groupName, url: cleanUrl }),
    at: now,
    created_at: now,
    updated_at: now,
  });

  return {
    id,
    listingId,
    channel,
    groupName,
    url: cleanUrl,
    postedAt: now,
  };
}

// ---------------------------------------------------------------------------
// Reports (/admin/bao-cao)
// ---------------------------------------------------------------------------

export const REPORT_REASON_LABELS_VI: Record<string, string> = {
  scam: 'Nghi lừa đảo',
  wrong_price: 'Sai giá / chi phí',
  rented: 'Đã cho thuê',
  fake_photos: 'Ảnh giả / không đúng thực tế',
  other: 'Lý do khác',
};

export const REPORT_STATUS_LABELS_VI: Record<string, string> = {
  open: 'Chờ xử lý',
  resolved: 'Đã giải quyết',
  dismissed: 'Đã bỏ qua',
};

export async function getAdminReports(
  db: Database,
  filters: { status?: string; partnerId?: string } = {}
) {
  const conditions = [];
  if (filters.status === 'open' || filters.status === 'resolved' || filters.status === 'dismissed') {
    conditions.push(eq(reports.status, filters.status));
  }
  if (filters.partnerId === 'self') {
    conditions.push(eq(listings.owner_kind, 'self'));
  } else if (filters.partnerId) {
    conditions.push(eq(listings.partner_id, filters.partnerId));
  }

  const rows = await db
    .select({
      id: reports.id,
      listing_id: reports.listing_id,
      reason: reports.reason,
      detail: reports.detail,
      reporter_phone: reports.reporter_phone,
      status: reports.status,
      created_at: reports.created_at,
      listing_title: listings.title,
      listing_slug: listings.slug,
      listing_status: listings.status,
      listing_partner_id: listings.partner_id,
      partner_name: partners.name,
      partner_display_name: partners.display_name,
    })
    .from(reports)
    .innerJoin(listings, eq(listings.id, reports.listing_id))
    .leftJoin(partners, eq(partners.id, listings.partner_id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(reports.created_at))
    .limit(100);

  return rows.map((r) => ({
    id: r.id,
    listingId: r.listing_id,
    listingTitle: r.listing_title,
    listingSlug: r.listing_slug,
    listingStatus: r.listing_status,
    partnerName: r.partner_name
      ? getPartnerPublicName({ name: r.partner_name, display_name: r.partner_display_name })
      : null,
    reason: r.reason,
    reasonLabel: REPORT_REASON_LABELS_VI[r.reason] ?? r.reason,
    detail: r.detail,
    reporterPhone: r.reporter_phone,
    status: r.status,
    statusLabel: REPORT_STATUS_LABELS_VI[r.status] ?? r.status,
    createdAt: r.created_at,
  }));
}

export async function handleAdminReport(
  db: Database,
  admin: SessionUser,
  body: unknown,
  ipHash: string
) {
  if (!body || typeof body !== 'object') {
    throw new AdminOpsError(400, 'INVALID_BODY', 'Dữ liệu xử lý báo cáo không hợp lệ.');
  }
  const obj = body as Record<string, unknown>;
  const reportId = typeof obj.reportId === 'string' ? obj.reportId.trim() : '';
  const action = obj.action;
  const hideListing = Boolean(obj.hideListing);

  if (!reportId) {
    throw new AdminOpsError(400, 'MISSING_REPORT_ID', 'Thiếu mã báo cáo.');
  }
  if (action !== 'resolve' && action !== 'dismiss') {
    throw new AdminOpsError(400, 'INVALID_ACTION', 'Hành động xử lý không hợp lệ.');
  }

  const [existing] = await db
    .select({
      id: reports.id,
      listing_id: reports.listing_id,
      status: reports.status,
    })
    .from(reports)
    .where(eq(reports.id, reportId))
    .limit(1);

  if (!existing) {
    throw new AdminOpsError(404, 'REPORT_NOT_FOUND', 'Không tìm thấy báo cáo vi phạm.');
  }

  const now = Math.floor(Date.now() / 1000);
  const nextStatus = action === 'resolve' ? 'resolved' : 'dismissed';

  await db
    .update(reports)
    .set({ status: nextStatus, updated_at: now })
    .where(eq(reports.id, reportId));

  let hiddenAreaId: string | null = null;
  let hiddenFromStatus: string | null = null;
  if (action === 'resolve' && hideListing) {
    const [targetListing] = await db
      .select({ id: listings.id, status: listings.status, area_id: listings.area_id })
      .from(listings)
      .where(eq(listings.id, existing.listing_id))
      .limit(1);
    hiddenAreaId = targetListing?.area_id ?? null;
    hiddenFromStatus = targetListing?.status ?? null;
    await db
      .update(listings)
      .set({ status: 'admin_hidden', updated_at: now })
      .where(eq(listings.id, existing.listing_id));
  }

  await db.insert(auditLog).values({
    id: newId(),
    actor_user_id: admin.id,
    actor_ip_hash: ipHash,
    action: `report.${action}`,
    entity: 'reports',
    entity_id: reportId,
    diff_json: JSON.stringify({
      from: existing.status,
      to: nextStatus,
      listing_id: existing.listing_id,
      hide_listing: action === 'resolve' && hideListing,
      ...(action === 'resolve' && hideListing
        ? { listing_from_status: hiddenFromStatus, listing_to_status: 'admin_hidden' }
        : {}),
    }),
    at: now,
    created_at: now,
    updated_at: now,
  });

  if (action === 'resolve' && hideListing) {
    await bumpCacheVersion(db, { areaId: hiddenAreaId });
  }

  return {
    id: reportId,
    status: nextStatus,
    listingHidden: action === 'resolve' && hideListing,
  };
}

export async function restoreAdminHiddenListing(
  db: Database,
  listingId: string,
  admin: SessionUser,
  ipHash: string
): Promise<{ id: string; status: 'active' }> {
  const [target] = await db
    .select({ id: listings.id, status: listings.status, area_id: listings.area_id })
    .from(listings)
    .where(eq(listings.id, listingId))
    .limit(1);

  if (!target) {
    throw new AdminOpsError(404, 'LISTING_NOT_FOUND', 'Không tìm thấy tin đăng.');
  }
  if (target.status !== 'admin_hidden') {
    throw new AdminOpsError(
      409,
      'NOT_ADMIN_HIDDEN',
      'Tin đăng không ở trạng thái bị quản trị viên ẩn.'
    );
  }

  const now = Math.floor(Date.now() / 1000);
  await db
    .update(listings)
    .set({ status: 'active', updated_at: now })
    .where(eq(listings.id, target.id));

  await db.insert(auditLog).values({
    id: newId(),
    actor_user_id: admin.id,
    actor_ip_hash: ipHash,
    action: 'listing.admin_restore',
    entity: 'listings',
    entity_id: target.id,
    diff_json: JSON.stringify({ from: 'admin_hidden', to: 'active' }),
    at: now,
    created_at: now,
    updated_at: now,
  });

  await bumpCacheVersion(db, { areaId: target.area_id });

  return { id: target.id, status: 'active' };
}

// ---------------------------------------------------------------------------
// Settings (/admin/cai-dat)
// ---------------------------------------------------------------------------

export async function getAdminSettings(db: Database): Promise<AdminSettingsData> {
  const keys = Object.values(ADMIN_SETTING_KEYS);
  const rows = await db
    .select({ key: settings.key, value_json: settings.value_json })
    .from(settings)
    .where(inArray(settings.key, keys));

  return parseAdminSettingsFromRows(rows);
}

export async function updateAdminSettings(
  db: Database,
  admin: SessionUser,
  body: unknown,
  ipHash: string
): Promise<AdminSettingsData> {
  const validated = validateAdminSettingsPayload(body);
  if (!validated.ok) {
    throw new AdminOpsError(400, 'INVALID_SETTINGS', validated.message_vi);
  }

  const now = Math.floor(Date.now() / 1000);
  const entries: Array<[string, unknown]> = [
    [ADMIN_SETTING_KEYS.indexRule, validated.data.indexRule],
    [ADMIN_SETTING_KEYS.expiryDays, validated.data.expiryDays],
    [ADMIN_SETTING_KEYS.bannedPhrases, validated.data.bannedPhrases],
  ];

  for (const [key, value] of entries) {
    const valueJson = JSON.stringify(value);
    await db
      .insert(settings)
      .values({
        key,
        value_json: valueJson,
        created_at: now,
        updated_at: now,
      })
      .onConflictDoUpdate({
        target: settings.key,
        set: {
          value_json: valueJson,
          updated_at: now,
        },
      });
  }

  await db.insert(auditLog).values({
    id: newId(),
    actor_user_id: admin.id,
    actor_ip_hash: ipHash,
    action: 'settings.updated',
    entity: 'settings',
    entity_id: 'admin_settings',
    diff_json: JSON.stringify(validated.data),
    at: now,
    created_at: now,
    updated_at: now,
  });

  return validated.data;
}

// ---------------------------------------------------------------------------
// Weekly stats + per-partner breakdown (/admin/so-lieu & GET /admin/stats)
// ---------------------------------------------------------------------------

function currentMonthYm(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export async function getAdminWeeklyStats(
  db: Database,
  options: { days?: number; month?: string } = {}
) {
  const days = options.days && options.days >= 1 && options.days <= 90 ? options.days : 7;
  const month =
    options.month && /^\d{4}-\d{2}$/.test(options.month) ? options.month : currentMonthYm();
  const nowSec = Math.floor(Date.now() / 1000);
  const sinceSec = nowSec - days * 86400;
  const sinceDateStr = new Date(sinceSec * 1000).toISOString().slice(0, 10);

  const [
    newRealRow,
    activeRow,
    flaggedRow,
    rejectedRow,
    indexableRow,
    leadRows,
    viewingRows,
    topListingRows,
    partnerRows,
    allPartnerListings,
    allPartnerStats,
  ] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(listings)
      .where(
        and(
          eq(listings.is_demo, false),
          isNull(listings.deleted_at),
          gte(listings.created_at, sinceSec)
        )
      ),
    db
      .select({ count: sql<number>`count(*)` })
      .from(listings)
      .where(and(eq(listings.status, 'active'), isNull(listings.deleted_at))),
    db
      .select({ count: sql<number>`count(*)` })
      .from(listings)
      .where(and(gte(listings.risk_score, 40), isNull(listings.deleted_at))),
    db
      .select({ count: sql<number>`count(*)` })
      .from(listings)
      .where(
        and(
          eq(listings.status, 'rejected'),
          isNull(listings.deleted_at),
          gte(listings.updated_at, sinceSec)
        )
      ),
    db
      .select({ count: sql<number>`count(*)` })
      .from(pageIndexState)
      .where(eq(pageIndexState.state, 'index')),
    db
      .select({
        id: leads.id,
        source: leads.source,
        stage: leads.stage,
        partner_id: leads.partner_id,
        commission_amount: leads.commission_amount,
        created_at: leads.created_at,
      })
      .from(leads)
      .where(and(isNull(leads.deleted_at), gte(leads.created_at, sinceSec))),
    db
      .select({
        id: viewings.id,
        status: viewings.status,
        listing_id: viewings.listing_id,
      })
      .from(viewings)
      .where(gte(viewings.created_at, sinceSec)),
    db
      .select({
        listing_id: listingStatsDaily.listing_id,
        views: sql<number>`sum(${listingStatsDaily.views})`,
        zalo_clicks: sql<number>`sum(${listingStatsDaily.zalo_clicks})`,
        call_clicks: sql<number>`sum(${listingStatsDaily.call_clicks})`,
        bookings: sql<number>`sum(${listingStatsDaily.bookings})`,
        title: listings.title,
        slug: listings.slug,
      })
      .from(listingStatsDaily)
      .innerJoin(listings, eq(listings.id, listingStatsDaily.listing_id))
      .where(gte(listingStatsDaily.date, sinceDateStr))
      .groupBy(listingStatsDaily.listing_id, listings.title, listings.slug)
      .orderBy(desc(sql`sum(${listingStatsDaily.views})`))
      .limit(10),
    db
      .select({
        id: partners.id,
        name: partners.name,
        display_name: partners.display_name,
        status: partners.status,
      })
      .from(partners)
      .where(isNull(partners.deleted_at))
      .orderBy(asc(partners.name)),
    db
      .select({
        id: listings.id,
        partner_id: listings.partner_id,
        status: listings.status,
      })
      .from(listings)
      .where(isNull(listings.deleted_at)),
    db
      .select({
        listing_id: listingStatsDaily.listing_id,
        views: sql<number>`sum(${listingStatsDaily.views})`,
      })
      .from(listingStatsDaily)
      .where(and(gte(listingStatsDaily.date, sinceDateStr), lte(listingStatsDaily.date, '9999-12-31')))
      .groupBy(listingStatsDaily.listing_id),
  ]);

  const leadsBySource: Record<string, number> = {
    booking: 0,
    zalo_click: 0,
    call_click: 0,
    consign_form: 0,
    hotline_manual: 0,
  };
  let deposits = 0;
  let closedWon = 0;
  let commissionVnd = 0;

  for (const l of leadRows) {
    leadsBySource[l.source] = (leadsBySource[l.source] ?? 0) + 1;
    if (l.stage === 'deposited') deposits += 1;
    if (l.stage === 'closed_won') {
      closedWon += 1;
      commissionVnd += Number(l.commission_amount ?? 0);
    }
  }

  const viewingsSummary = {
    scheduled: 0,
    confirmed: 0,
    done: 0,
    noShow: 0,
  };
  for (const v of viewingRows) {
    if (v.status === 'requested') viewingsSummary.scheduled += 1;
    else if (v.status === 'confirmed') viewingsSummary.confirmed += 1;
    else if (v.status === 'done') viewingsSummary.done += 1;
    else if (v.status === 'no_show') viewingsSummary.noShow += 1;
  }

  // Per-partner breakdown
  const listingPartnerMap = new Map<string, string | null>();
  const partnerActiveCounts = new Map<string, number>();
  for (const l of allPartnerListings) {
    listingPartnerMap.set(l.id, l.partner_id);
    if (l.partner_id && l.status === 'active') {
      partnerActiveCounts.set(l.partner_id, (partnerActiveCounts.get(l.partner_id) ?? 0) + 1);
    }
  }

  const partnerViewsMap = new Map<string, number>();
  for (const st of allPartnerStats) {
    const pid = listingPartnerMap.get(st.listing_id);
    if (pid) {
      partnerViewsMap.set(pid, (partnerViewsMap.get(pid) ?? 0) + Number(st.views ?? 0));
    }
  }

  const partnerLeadsMap = new Map<string, { leads: number; closedWon: number; commissionVnd: number }>();
  for (const l of leadRows) {
    if (!l.partner_id) continue;
    const cur = partnerLeadsMap.get(l.partner_id) ?? { leads: 0, closedWon: 0, commissionVnd: 0 };
    cur.leads += 1;
    if (l.stage === 'closed_won') {
      cur.closedWon += 1;
      cur.commissionVnd += Number(l.commission_amount ?? 0);
    }
    partnerLeadsMap.set(l.partner_id, cur);
  }

  const partnerViewingsMap = new Map<string, number>();
  for (const v of viewingRows) {
    const pid = listingPartnerMap.get(v.listing_id);
    if (pid) {
      partnerViewingsMap.set(pid, (partnerViewingsMap.get(pid) ?? 0) + 1);
    }
  }

  const perPartner = partnerRows.map((p) => {
    const leadStats = partnerLeadsMap.get(p.id) ?? { leads: 0, closedWon: 0, commissionVnd: 0 };
    return {
      id: p.id,
      name: getPartnerPublicName(p),
      status: p.status,
      activeListings: partnerActiveCounts.get(p.id) ?? 0,
      views: partnerViewsMap.get(p.id) ?? 0,
      leads: leadStats.leads,
      viewings: partnerViewingsMap.get(p.id) ?? 0,
      closedWon: leadStats.closedWon,
      commissionVnd: leadStats.commissionVnd,
      csvUrl: `/api/v1/admin/partners/${p.id}/report?month=${month}&format=csv`,
    };
  });

  return {
    periodDays: days,
    month,
    summary: {
      newListingsReal: Number(newRealRow[0]?.count ?? 0),
      activeListings: Number(activeRow[0]?.count ?? 0),
      leadsTotal: leadRows.length,
      leadsBySource,
      viewings: viewingsSummary,
      deposits,
      closedWon,
      commissionVnd,
      indexablePages: Number(indexableRow[0]?.count ?? 0),
      flaggedCount: Number(flaggedRow[0]?.count ?? 0),
      rejectedCount: Number(rejectedRow[0]?.count ?? 0),
    },
    topPages: topListingRows.map((t) => ({
      listingId: t.listing_id,
      title: t.title,
      path: `/phong/${t.slug}`,
      views: Number(t.views ?? 0),
      inquiries: Number(t.zalo_clicks ?? 0) + Number(t.call_clicks ?? 0) + Number(t.bookings ?? 0),
    })),
    perPartner,
    combinedCsvUrl: `/api/v1/admin/partners/report.csv?month=${month}`,
  };
}
