import { and, asc, desc, eq, gte, inArray, isNull, lte, ne } from 'drizzle-orm';
import type { Database } from '@/db';
import {
  listActivePublicListings,
  type PublicListingSummary,
} from '@/db/public-listings';
import {
  areas,
  leads,
  listings,
  listingStatsDaily,
  partners,
  viewings,
  wards,
} from '@/db/schema';
import { bumpCacheVersion } from '@/lib/cache-version';
import { DEFAULT_HOTLINE_DISPLAY, DEFAULT_HOTLINE_E164, DEFAULT_HOTLINE_ZALO_URL } from '@/lib/contact-routing';
import { newId } from '@/lib/id';
import {
  createPartnerSchema,
  csvEscape,
  formatCommissionBp,
  getPartnerInitials,
  getPartnerPublicName,
  partnerBulkActionSchema,
  parseCoverageAreaIds,
  updatePartnerSchema,
  type PartnerBulkAction,
  type PartnerStatus,
} from '@/lib/partners';
import { toSlug } from '@/lib/slug';
import { getAdminSidebarCounts } from '@/server/admin-sidebar';
import type { SessionUser } from '@/server/auth';
import { recordAuditLog } from '@/server/moderation';

export class PartnerError extends Error {
  readonly code: string;
  readonly status: 400 | 403 | 404 | 409;
  readonly message_vi: string;

  constructor(code: string, status: 400 | 403 | 404 | 409, message_vi: string) {
    super(message_vi);
    this.code = code;
    this.status = status;
    this.message_vi = message_vi;
  }
}

export interface AdminPartnerListItemDto {
  id: string;
  slug: string;
  name: string;
  display_name: string | null;
  public_name: string;
  initials: string;
  intro: string | null;
  coverage_area_ids: string[];
  coverage_area_names: string[];
  commission_rate_bp: number | null;
  commission_note: string | null;
  status: PartnerStatus;
  is_demo: boolean;
  room_count: number;
  available_count: number;
  leads_30d: number;
  viewings_30d: number;
  closed_30d: number;
  private_phone_e164: string | null;
  private_zalo: string | null;
  private_address: string | null;
  private_note: string | null;
  created_at: number;
  updated_at: number;
}

export interface AdminPartnerListingItemDto {
  id: string;
  public_id: string;
  slug: string;
  title: string;
  price_month: number;
  area_m2: number;
  status: string;
  available: boolean;
  area_name: string;
  ward_name: string;
  street: string;
  available_confirmed_at: number | null;
  updated_at: number;
}

export interface AdminPartnerReportDto {
  partner_id: string;
  partner_name: string;
  month: string;
  total_listings: number;
  active_listings: number;
  available_listings: number;
  views_total: number;
  leads_total: number;
  leads_by_source: Record<string, number>;
  viewings_total: number;
  viewings_done: number;
  closed_won: number;
  commission_rate_bp: number | null;
  commission_total_vnd: number;
}

export interface AdminPartnersListResponse {
  items: AdminPartnerListItemDto[];
  all_areas: Array<{ id: string; slug: string; name: string }>;
  kpis: {
    active_partners: number;
    paused_partners: number;
    available_rooms: number;
    total_rooms: number;
    leads_month: number;
    closed_month: number;
    commission_month_vnd: number;
    month_number: number;
    month_iso: string;
  };
  has_demo_partners: boolean;
  sidebar: {
    queue: number;
    leads: number;
    viewings: number;
    managed: number;
    partners: number;
    self: number;
    reports: number;
  };
}

export interface PublicPartnerPayload {
  partner: {
    id: string;
    slug: string;
    name: string;
    public_name: string;
    initials: string;
    intro: string | null;
    logo_key: string | null;
    badge_label: string;
    coverage_areas: Array<{ id: string; slug: string; name: string }>;
  };
  contact: {
    hotline_display: string;
    hotline_e164: string;
    zalo_url: string;
    notice_vi: string;
  };
  stats: {
    buildings: number;
    total_rooms: number;
    available_rooms: number;
  };
  areas: Array<{ slug: string; name: string; count: number }>;
  listings: PublicListingSummary[];
}

function currentMonthIso(nowDate = new Date()): string {
  const y = nowDate.getUTCFullYear();
  const m = String(nowDate.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function monthBoundsUnix(monthIso: string): { startSec: number; endSec: number; startDay: string; endDay: string } {
  const match = monthIso.match(/^(\d{4})-(\d{2})$/);
  const now = new Date();
  const year = match ? Number(match[1]) : now.getUTCFullYear();
  const monthIdx = match ? Math.min(12, Math.max(1, Number(match[2]))) - 1 : now.getUTCMonth();

  const startMs = Date.UTC(year, monthIdx, 1, 0, 0, 0);
  const endMs = Date.UTC(year, monthIdx + 1, 1, 0, 0, 0) - 1000;
  const lastDay = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const mm = String(monthIdx + 1).padStart(2, '0');

  return {
    startSec: Math.floor(startMs / 1000),
    endSec: Math.floor(endMs / 1000),
    startDay: `${year}-${mm}-01`,
    endDay: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export async function listAdminPartners(
  db: Database,
  filters: {
    status?: string;
    area?: string;
    hasVacancy?: boolean;
    q?: string;
  } = {}
): Promise<AdminPartnersListResponse> {
  const nowSec = Math.floor(Date.now() / 1000);
  const thirtyDaysAgo = nowSec - 30 * 86400;
  const monthIso = currentMonthIso();
  const monthBounds = monthBoundsUnix(monthIso);

  const [partnerRows, areaRows, listingRows, leadRows, viewingRows, sidebar] = await Promise.all([
    db
      .select()
      .from(partners)
      .where(isNull(partners.deleted_at))
      .orderBy(asc(partners.created_at)),
    db
      .select({ id: areas.id, slug: areas.slug, name: areas.name })
      .from(areas)
      .orderBy(asc(areas.name)),
    db
      .select({
        id: listings.id,
        partner_id: listings.partner_id,
        status: listings.status,
        area_id: listings.area_id,
      })
      .from(listings)
      .where(and(eq(listings.owner_kind, 'partner'), isNull(listings.deleted_at))),
    db
      .select({
        id: leads.id,
        partner_id: leads.partner_id,
        stage: leads.stage,
        commission_amount: leads.commission_amount,
        created_at: leads.created_at,
      })
      .from(leads),
    db
      .select({
        id: viewings.id,
        lead_id: viewings.lead_id,
        created_at: viewings.created_at,
      })
      .from(viewings),
    getAdminSidebarCounts(db),
  ]);

  const areaById = new Map(areaRows.map((a) => [a.id, a]));
  const areaBySlug = new Map(areaRows.map((a) => [a.slug, a]));
  const leadPartnerMap = new Map(leadRows.map((l) => [l.id, l.partner_id]));

  const allItems: AdminPartnerListItemDto[] = partnerRows.map((p) => {
    const pListings = listingRows.filter((l) => l.partner_id === p.id && l.status !== 'draft');
    const roomCount = pListings.length;
    const availableCount = pListings.filter((l) => l.status === 'active').length;

    const pLeads30d = leadRows.filter(
      (l) => l.partner_id === p.id && l.created_at >= thirtyDaysAgo
    );
    const pViewings30d = viewingRows.filter(
      (v) => leadPartnerMap.get(v.lead_id) === p.id && v.created_at >= thirtyDaysAgo
    );
    const pClosed30d = pLeads30d.filter((l) => l.stage === 'closed_won').length;

    const coverageIds = parseCoverageAreaIds(p.coverage_area_ids_json);
    const coverageNames = coverageIds
      .map((cid) => areaById.get(cid)?.name ?? areaBySlug.get(cid)?.name ?? cid)
      .filter(Boolean);

    const publicName = getPartnerPublicName(p);

    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      display_name: p.display_name ?? null,
      public_name: publicName,
      initials: getPartnerInitials(publicName),
      intro: p.intro ?? null,
      coverage_area_ids: coverageIds,
      coverage_area_names: coverageNames,
      commission_rate_bp: p.commission_rate_bp ?? null,
      commission_note: p.commission_note ?? null,
      status: p.status as PartnerStatus,
      is_demo: Boolean(p.is_demo),
      room_count: roomCount,
      available_count: availableCount,
      leads_30d: pLeads30d.length,
      viewings_30d: pViewings30d.length,
      closed_30d: pClosed30d,
      private_phone_e164: p.private_phone_e164 ?? null,
      private_zalo: p.private_zalo ?? null,
      private_address: p.private_address ?? null,
      private_note: p.private_note ?? null,
      created_at: p.created_at,
      updated_at: p.updated_at,
    };
  });

  // Compute global KPIs across all partners
  const activePartners = allItems.filter((p) => p.status === 'active').length;
  const pausedPartners = allItems.filter((p) => p.status === 'paused').length;
  const availableRooms = allItems.reduce((acc, p) => acc + p.available_count, 0);
  const totalRooms = allItems.reduce((acc, p) => acc + p.room_count, 0);
  const monthPartnerLeads = leadRows.filter(
    (l) => l.partner_id && l.created_at >= monthBounds.startSec && l.created_at <= monthBounds.endSec
  );
  const closedMonth = monthPartnerLeads.filter((l) => l.stage === 'closed_won').length;
  const commissionMonthVnd = monthPartnerLeads.reduce((acc, l) => acc + (l.commission_amount ?? 0), 0);

  // Apply filters
  let filtered = allItems;
  if (filters.status && filters.status !== 'all') {
    filtered = filtered.filter((p) => p.status === filters.status);
  }
  if (filters.hasVacancy) {
    filtered = filtered.filter((p) => p.available_count > 0);
  }
  if (filters.area) {
    const areaFilter = filters.area.trim().toLowerCase();
    filtered = filtered.filter(
      (p) =>
        p.coverage_area_ids.some((id) => id.toLowerCase() === areaFilter) ||
        p.coverage_area_names.some((name) => name.toLowerCase().includes(areaFilter))
    );
  }
  if (filters.q) {
    const q = filters.q.trim().toLowerCase();
    filtered = filtered.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.public_name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.coverage_area_names.some((n) => n.toLowerCase().includes(q))
    );
  }

  return {
    items: filtered,
    all_areas: areaRows,
    kpis: {
      active_partners: activePartners,
      paused_partners: pausedPartners,
      available_rooms: availableRooms,
      total_rooms: totalRooms,
      leads_month: monthPartnerLeads.length,
      closed_month: closedMonth,
      commission_month_vnd: commissionMonthVnd,
      month_number: Number(monthIso.split('-')[1] ?? 12),
      month_iso: monthIso,
    },
    has_demo_partners: allItems.some((p) => p.is_demo),
    sidebar,
  };
}

export async function createAdminPartner(
  db: Database,
  admin: SessionUser,
  rawInput: unknown,
  actorIpHash?: string
): Promise<AdminPartnerListItemDto> {
  const parsed = createPartnerSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PartnerError(
      'VALIDATION_ERROR',
      400,
      parsed.error.issues[0]?.message ?? 'Dữ liệu đối tác không hợp lệ.'
    );
  }

  const data = parsed.data;
  const baseSlug = data.slug?.trim() || toSlug(data.name) || `doi-tac-${newId().slice(0, 6).toLowerCase()}`;
  const existingSlug = await db
    .select({ id: partners.id })
    .from(partners)
    .where(eq(partners.slug, baseSlug))
    .get();

  const finalSlug = existingSlug ? `${baseSlug}-${newId().slice(0, 4).toLowerCase()}` : baseSlug;
  const now = Math.floor(Date.now() / 1000);
  const id = `prt_${newId()}`;

  await db.insert(partners).values({
    id,
    slug: finalSlug,
    name: data.name,
    display_name: data.display_name?.trim() || null,
    intro: data.intro?.trim() || null,
    logo_key: null,
    coverage_area_ids_json: JSON.stringify(data.coverage_area_ids ?? []),
    private_phone_e164: data.private_phone_e164?.trim() || null,
    private_zalo: data.private_zalo?.trim() || null,
    private_address: data.private_address?.trim() || null,
    private_note: data.private_note?.trim() || null,
    commission_rate_bp: data.commission_rate_bp ?? null,
    commission_note: data.commission_note?.trim() || null,
    status: data.status ?? 'active',
    is_demo: false,
    created_by: admin.id,
    deleted_at: null,
    created_at: now,
    updated_at: now,
  });

  await recordAuditLog(db, {
    actorUserId: admin.id,
    actorIpHash,
    action: 'partner.create',
    entity: 'partner',
    entityId: id,
    diff: {
      name: data.name,
      slug: finalSlug,
      status: data.status ?? 'active',
      commission_rate_bp: data.commission_rate_bp ?? null,
    },
  });

  await bumpCacheVersion(db);

  const list = await listAdminPartners(db);
  const created = list.items.find((item) => item.id === id);
  if (!created) {
    throw new PartnerError('NOT_FOUND', 404, 'Không tìm thấy đối tác vừa tạo.');
  }
  return created;
}

export async function getAdminPartnerDetail(
  db: Database,
  partnerId: string,
  month?: string
): Promise<{
  partner: AdminPartnerListItemDto;
  listings: AdminPartnerListingItemDto[];
  report: AdminPartnerReportDto;
  all_areas: Array<{ id: string; slug: string; name: string }>;
  sidebar: AdminPartnersListResponse['sidebar'];
}> {
  const listRes = await listAdminPartners(db);
  const partner = listRes.items.find((p) => p.id === partnerId);
  if (!partner) {
    throw new PartnerError('NOT_FOUND', 404, 'Không tìm thấy đối tác.');
  }

  const listingRows = await db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      slug: listings.slug,
      title: listings.title,
      price_month: listings.price_month,
      area_m2: listings.area_m2,
      status: listings.status,
      street: listings.street,
      available_confirmed_at: listings.available_confirmed_at,
      updated_at: listings.updated_at,
      area_name: areas.name,
      ward_name: wards.name,
    })
    .from(listings)
    .leftJoin(areas, eq(areas.id, listings.area_id))
    .leftJoin(wards, eq(wards.id, listings.ward_id))
    .where(and(eq(listings.partner_id, partnerId), isNull(listings.deleted_at)))
    .orderBy(desc(listings.updated_at));

  const targetMonth = month?.trim() || currentMonthIso();
  const report = await getAdminPartnerReport(db, partnerId, targetMonth);

  return {
    partner,
    listings: listingRows.map((row) => ({
      id: row.id,
      public_id: row.public_id,
      slug: row.slug,
      title: row.title,
      price_month: row.price_month,
      area_m2: row.area_m2,
      status: row.status,
      available: row.status === 'active',
      area_name: row.area_name ?? '',
      ward_name: row.ward_name ?? '',
      street: row.street,
      available_confirmed_at: row.available_confirmed_at ?? null,
      updated_at: row.updated_at,
    })),
    report,
    all_areas: listRes.all_areas,
    sidebar: listRes.sidebar,
  };
}

export async function updateAdminPartner(
  db: Database,
  partnerId: string,
  admin: SessionUser,
  rawInput: unknown,
  actorIpHash?: string
): Promise<AdminPartnerListItemDto> {
  const existing = await db
    .select()
    .from(partners)
    .where(and(eq(partners.id, partnerId), isNull(partners.deleted_at)))
    .get();

  if (!existing) {
    throw new PartnerError('NOT_FOUND', 404, 'Không tìm thấy đối tác.');
  }

  const parsed = updatePartnerSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PartnerError(
      'VALIDATION_ERROR',
      400,
      parsed.error.issues[0]?.message ?? 'Dữ liệu cập nhật đối tác không hợp lệ.'
    );
  }

  const data = parsed.data;
  const now = Math.floor(Date.now() / 1000);
  const updateSet: Record<string, unknown> = { updated_at: now };
  const diff: Record<string, unknown> = {};

  if (data.name !== undefined) {
    updateSet.name = data.name;
    diff.name = { from: existing.name, to: data.name };
  }
  if (data.display_name !== undefined) {
    const next = data.display_name?.trim() || null;
    updateSet.display_name = next;
    diff.display_name = { from: existing.display_name, to: next };
  }
  if (data.intro !== undefined) {
    updateSet.intro = data.intro?.trim() || null;
    diff.intro_updated = true;
  }
  if (data.coverage_area_ids !== undefined) {
    updateSet.coverage_area_ids_json = JSON.stringify(data.coverage_area_ids);
    diff.coverage_area_ids = data.coverage_area_ids;
  }
  if (data.private_phone_e164 !== undefined) {
    updateSet.private_phone_e164 = data.private_phone_e164?.trim() || null;
    diff.private_phone_updated = true;
  }
  if (data.private_zalo !== undefined) {
    updateSet.private_zalo = data.private_zalo?.trim() || null;
    diff.private_zalo_updated = true;
  }
  if (data.private_address !== undefined) {
    updateSet.private_address = data.private_address?.trim() || null;
    diff.private_address_updated = true;
  }
  if (data.private_note !== undefined) {
    updateSet.private_note = data.private_note?.trim() || null;
    diff.private_note_updated = true;
  }
  if (data.commission_rate_bp !== undefined) {
    updateSet.commission_rate_bp = data.commission_rate_bp;
    diff.commission_rate_bp = { from: existing.commission_rate_bp, to: data.commission_rate_bp };
  }
  if (data.commission_note !== undefined) {
    updateSet.commission_note = data.commission_note?.trim() || null;
    diff.commission_note_updated = true;
  }
  if (data.status !== undefined) {
    updateSet.status = data.status;
    diff.status = { from: existing.status, to: data.status };
  }

  await db.update(partners).set(updateSet).where(eq(partners.id, partnerId));

  // Spec: pause hides all their active listings; resume restores archived listings
  if (data.status && data.status !== existing.status) {
    if (data.status === 'paused' || data.status === 'ended') {
      await db
        .update(listings)
        .set({ status: 'archived', updated_at: now })
        .where(
          and(
            eq(listings.partner_id, partnerId),
            eq(listings.status, 'active'),
            isNull(listings.deleted_at)
          )
        );
    } else if (data.status === 'active' && existing.status === 'paused') {
      await db
        .update(listings)
        .set({ status: 'active', updated_at: now })
        .where(
          and(
            eq(listings.partner_id, partnerId),
            eq(listings.status, 'archived'),
            isNull(listings.deleted_at)
          )
        );
    }
  }

  await recordAuditLog(db, {
    actorUserId: admin.id,
    actorIpHash,
    action: 'partner.update',
    entity: 'partner',
    entityId: partnerId,
    diff,
  });

  await bumpCacheVersion(db);

  const list = await listAdminPartners(db);
  const updated = list.items.find((p) => p.id === partnerId);
  if (!updated) {
    throw new PartnerError('NOT_FOUND', 404, 'Không tìm thấy đối tác.');
  }
  return updated;
}

export async function applyPartnerBulkAction(
  db: Database,
  partnerId: string,
  admin: SessionUser,
  rawInput: unknown,
  actorIpHash?: string
): Promise<{
  action: PartnerBulkAction;
  affected_count: number;
  audit_id: string;
}> {
  const existing = await db
    .select({ id: partners.id, status: partners.status })
    .from(partners)
    .where(and(eq(partners.id, partnerId), isNull(partners.deleted_at)))
    .get();

  if (!existing) {
    throw new PartnerError('NOT_FOUND', 404, 'Không tìm thấy đối tác.');
  }

  const parsed = partnerBulkActionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PartnerError(
      'VALIDATION_ERROR',
      400,
      parsed.error.issues[0]?.message ?? 'Thao tác hàng loạt không hợp lệ.'
    );
  }

  const { action, listingIds } = parsed.data;
  const now = Math.floor(Date.now() / 1000);

  const conditions = [
    eq(listings.partner_id, partnerId),
    isNull(listings.deleted_at),
    ne(listings.status, 'draft'),
  ];
  if (listingIds && listingIds.length > 0) {
    conditions.push(inArray(listings.id, listingIds));
  }

  const targetRows = await db
    .select({ id: listings.id, status: listings.status })
    .from(listings)
    .where(and(...conditions));

  const targetIds = targetRows.map((r) => r.id);
  let affected = 0;

  if (targetIds.length > 0) {
    switch (action) {
      case 'confirm_all':
        await db
          .update(listings)
          .set({ available_confirmed_at: now, updated_at: now })
          .where(inArray(listings.id, targetIds));
        affected = targetIds.length;
        break;
      case 'mark_rented':
        await db
          .update(listings)
          .set({ status: 'rented', updated_at: now })
          .where(inArray(listings.id, targetIds));
        affected = targetIds.length;
        break;
      case 'mark_available':
        await db
          .update(listings)
          .set({
            status: 'active',
            available_confirmed_at: now,
            updated_at: now,
          })
          .where(inArray(listings.id, targetIds));
        affected = targetIds.length;
        break;
      case 'pause':
        await db
          .update(listings)
          .set({ status: 'archived', updated_at: now })
          .where(inArray(listings.id, targetIds));
        affected = targetIds.length;
        break;
      case 'resume':
        await db
          .update(listings)
          .set({ status: 'active', updated_at: now })
          .where(inArray(listings.id, targetIds));
        affected = targetIds.length;
        break;
    }
  }

  const auditId = await recordAuditLog(db, {
    actorUserId: admin.id,
    actorIpHash,
    action: `partner.bulk.${action}`,
    entity: 'partner',
    entityId: partnerId,
    diff: {
      action,
      listing_ids: targetIds,
      affected_count: affected,
    },
  });

  await bumpCacheVersion(db);

  return {
    action,
    affected_count: affected,
    audit_id: auditId,
  };
}

export async function getAdminPartnerReport(
  db: Database,
  partnerId: string,
  month?: string
): Promise<AdminPartnerReportDto> {
  const partner = await db
    .select()
    .from(partners)
    .where(and(eq(partners.id, partnerId), isNull(partners.deleted_at)))
    .get();

  if (!partner) {
    throw new PartnerError('NOT_FOUND', 404, 'Không tìm thấy đối tác.');
  }

  const monthIso = month?.trim() || currentMonthIso();
  const bounds = monthBoundsUnix(monthIso);

  const pListings = await db
    .select({
      id: listings.id,
      status: listings.status,
    })
    .from(listings)
    .where(
      and(
        eq(listings.partner_id, partnerId),
        isNull(listings.deleted_at),
        ne(listings.status, 'draft')
      )
    );

  const listingIds = pListings.map((l) => l.id);

  let viewsTotal = 0;
  if (listingIds.length > 0) {
    const statsRows = await db
      .select({ views: listingStatsDaily.views })
      .from(listingStatsDaily)
      .where(
        and(
          inArray(listingStatsDaily.listing_id, listingIds),
          gte(listingStatsDaily.date, bounds.startDay),
          lte(listingStatsDaily.date, bounds.endDay)
        )
      );
    viewsTotal = statsRows.reduce((acc, s) => acc + s.views, 0);
  }

  const pLeads = await db
    .select({
      id: leads.id,
      source: leads.source,
      stage: leads.stage,
      commission_amount: leads.commission_amount,
    })
    .from(leads)
    .where(
      and(
        eq(leads.partner_id, partnerId),
        gte(leads.created_at, bounds.startSec),
        lte(leads.created_at, bounds.endSec)
      )
    );

  const leadsBySource: Record<string, number> = {};
  for (const lead of pLeads) {
    leadsBySource[lead.source] = (leadsBySource[lead.source] ?? 0) + 1;
  }

  const leadIds = pLeads.map((l) => l.id);
  let viewingsTotal = 0;
  let viewingsDone = 0;
  if (leadIds.length > 0) {
    const viewingRows = await db
      .select({ status: viewings.status })
      .from(viewings)
      .where(inArray(viewings.lead_id, leadIds));
    viewingsTotal = viewingRows.length;
    viewingsDone = viewingRows.filter((v) => v.status === 'done').length;
  }

  const closedWon = pLeads.filter((l) => l.stage === 'closed_won').length;
  const commissionTotalVnd = pLeads.reduce((acc, l) => acc + (l.commission_amount ?? 0), 0);

  return {
    partner_id: partner.id,
    partner_name: getPartnerPublicName(partner),
    month: monthIso,
    total_listings: pListings.length,
    active_listings: pListings.filter((l) => l.status === 'active').length,
    available_listings: pListings.filter((l) => l.status === 'active').length,
    views_total: viewsTotal,
    leads_total: pLeads.length,
    leads_by_source: leadsBySource,
    viewings_total: viewingsTotal,
    viewings_done: viewingsDone,
    closed_won: closedWon,
    commission_rate_bp: partner.commission_rate_bp ?? null,
    commission_total_vnd: commissionTotalVnd,
  };
}

export function buildPartnerReportCsv(report: AdminPartnerReportDto): string {
  const header = [
    'Tháng',
    'Đối tác',
    'Tổng phòng',
    'Đang hiển thị',
    'Còn trống',
    'Lượt xem',
    'Tổng lead',
    'Lịch xem',
    'Đã xem',
    'Đã chốt',
    'Tỷ lệ hoa hồng',
    'Hoa hồng (VND)',
  ];
  const row = [
    report.month,
    report.partner_name,
    report.total_listings,
    report.active_listings,
    report.available_listings,
    report.views_total,
    report.leads_total,
    report.viewings_total,
    report.viewings_done,
    report.closed_won,
    formatCommissionBp(report.commission_rate_bp),
    report.commission_total_vnd,
  ];
  return `${header.map(csvEscape).join(',')}\n${row.map(csvEscape).join(',')}\n`;
}

export async function buildAllPartnersMonthlyCsv(db: Database, month?: string): Promise<string> {
  const monthIso = month?.trim() || currentMonthIso();
  const list = await listAdminPartners(db);
  const header = [
    'Tháng',
    'Đối tác',
    'Trạng thái',
    'Tổng phòng',
    'Còn trống',
    'Hoa hồng',
    'Lead 30 ngày',
    'Lịch xem 30 ngày',
    'Đã chốt 30 ngày',
  ];
  const lines = [header.map(csvEscape).join(',')];
  for (const item of list.items) {
    lines.push(
      [
        monthIso,
        item.public_name,
        item.status,
        item.room_count,
        item.available_count,
        formatCommissionBp(item.commission_rate_bp),
        item.leads_30d,
        item.viewings_30d,
        item.closed_30d,
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  return `${lines.join('\n')}\n`;
}

export async function getPublicPartnerPayload(
  db: Database,
  slug: string,
  opts: { appEnv?: string } = {}
): Promise<PublicPartnerPayload | null> {
  const includeDemo = opts.appEnv !== 'production';
  const partnerRow = await db
    .select({
      id: partners.id,
      slug: partners.slug,
      name: partners.name,
      display_name: partners.display_name,
      intro: partners.intro,
      logo_key: partners.logo_key,
      coverage_area_ids_json: partners.coverage_area_ids_json,
      status: partners.status,
      is_demo: partners.is_demo,
    })
    .from(partners)
    .where(and(eq(partners.slug, slug), eq(partners.status, 'active'), isNull(partners.deleted_at)))
    .get();

  if (!partnerRow) return null;
  if (!includeDemo && partnerRow.is_demo) return null;

  const activeListings = await listActivePublicListings(db, {
    partnerId: partnerRow.id,
    includeDemo,
  });

  // Distinct buildings approximated by unique (ward_name, area_name) or street count
  const buildingRows = await db
    .select({ street: listings.street, ward_id: listings.ward_id })
    .from(listings)
    .where(
      and(
        eq(listings.partner_id, partnerRow.id),
        eq(listings.status, 'active'),
        isNull(listings.deleted_at)
      )
    );
  const buildingSet = new Set(
    buildingRows.map((b) => `${b.ward_id}:${b.street.trim().toLowerCase()}`)
  );
  const buildingsCount = buildingSet.size > 0 ? buildingSet.size : activeListings.length > 0 ? 1 : 0;

  // Area chips from active listings
  const areaCountMap = new Map<string, { slug: string; name: string; count: number }>();
  for (const item of activeListings) {
    const existing = areaCountMap.get(item.area_slug);
    if (existing) {
      existing.count += 1;
    } else {
      areaCountMap.set(item.area_slug, {
        slug: item.area_slug,
        name: item.area_name,
        count: 1,
      });
    }
  }

  const coverageIds = parseCoverageAreaIds(partnerRow.coverage_area_ids_json);
  const allAreas = coverageIds.length
    ? await db
        .select({ id: areas.id, slug: areas.slug, name: areas.name })
        .from(areas)
        .where(inArray(areas.id, coverageIds))
    : [];

  const publicName = getPartnerPublicName(partnerRow);

  return {
    partner: {
      id: partnerRow.id,
      slug: partnerRow.slug,
      name: partnerRow.name,
      public_name: publicName,
      initials: getPartnerInitials(publicName),
      intro: partnerRow.intro ?? null,
      logo_key: partnerRow.logo_key ?? null,
      badge_label: 'Do phongtrohcm.com quản lý',
      coverage_areas: allAreas,
    },
    contact: {
      hotline_display: DEFAULT_HOTLINE_DISPLAY,
      hotline_e164: DEFAULT_HOTLINE_E164,
      zalo_url: DEFAULT_HOTLINE_ZALO_URL,
      notice_vi: `Mọi liên hệ về phòng của đối tác này đều qua phongtrohcm.com: ${DEFAULT_HOTLINE_DISPLAY} (gọi hoặc Zalo).`,
    },
    stats: {
      buildings: buildingsCount,
      total_rooms: activeListings.length,
      available_rooms: activeListings.length,
    },
    areas: [...areaCountMap.values()],
    listings: activeListings,
  };
}
