import { desc, eq, isNull } from 'drizzle-orm';
import type { Database } from '@/db';
import {
  areas,
  crmEvents,
  leads,
  listings,
  partners,
  viewings,
  wards,
} from '@/db/schema';
import { normalizeVnMobilePhone } from '@/lib/booking';
import {
  CRM_BOARD_COLUMNS,
  computeCrmKpis,
  computeOverdueMinutes,
  formatViewingSlotVi,
  formatVndShort,
  isBoardVisibleLeadSource,
  isCrmStage,
  isCrmViewingStatus,
  resolveLeadSourceBadge,
  stageToBoardColumn,
  suggestCommissionAmount,
  type CrmBoardColumnKey,
  type CrmKpiSummary,
  type CrmStage,
  type CrmViewingStatus,
} from '@/lib/crm';
import { newId } from '@/lib/id';
import { getPartnerPublicName } from '@/lib/partners';
import { getAdminSidebarCounts } from '@/server/admin-sidebar';
import type { SessionUser } from '@/server/auth';
import { recordAuditLog } from '@/server/moderation';

export class CrmError extends Error {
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

export interface CrmBoardCard {
  id: string;
  tenant_name: string;
  tenant_phone_e164: string | null;
  source: string;
  source_badge: { label: string; tone: 'website' | 'fb' | 'zalo' | 'hotline' | 'consign' };
  stage: CrmStage;
  column: CrmBoardColumnKey | null;
  listing_id: string | null;
  listing_summary: string;
  listing_price_month: number | null;
  partner_id: string | null;
  partner_name: string | null;
  partner_commission_rate_bp: number | null;
  suggested_commission_amount: number | null;
  commission_amount: number | null;
  lost_reason: string | null;
  message: string | null;
  overdue_minutes: number | null;
  footer_icon: 'phone' | 'clock' | 'calendar' | 'banknote' | 'check';
  footer_text: string;
  latest_viewing_id: string | null;
  latest_viewing_status: CrmViewingStatus | null;
  latest_viewing_slot_start: number | null;
  exact_location_sent_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface CrmViewingItem {
  id: string;
  lead_id: string;
  tenant_name: string;
  tenant_phone_e164: string | null;
  listing_id: string;
  listing_title: string;
  exact_address: string | null;
  partner_id: string | null;
  partner_name: string | null;
  slot_start: number;
  slot_end: number;
  slot_label: string;
  status: CrmViewingStatus;
  exact_location_sent_at: number | null;
  created_at: number;
}

export interface CrmBoardResponse {
  kpis: CrmKpiSummary;
  columns: Array<{
    key: CrmBoardColumnKey;
    label: string;
    count: number;
    leads: CrmBoardCard[];
  }>;
  closed_lost: CrmBoardCard[];
  viewings: CrmViewingItem[];
  partners: Array<{ id: string; name: string; commission_rate_bp: number | null }>;
  listings: Array<{
    id: string;
    title: string;
    price_month: number;
    partner_id: string | null;
  }>;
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

export async function getAdminCrmBoard(
  db: Database,
  filters: {
    q?: string;
    period?: 'week' | 'month' | 'all';
    partnerId?: string;
  } = {}
): Promise<CrmBoardResponse> {
  const nowSec = Math.floor(Date.now() / 1000);
  const q = (filters.q ?? '').trim().toLowerCase();
  const period = filters.period ?? 'all';
  const partnerIdFilter = (filters.partnerId ?? '').trim();

  const [
    leadRows,
    viewingRows,
    eventRows,
    listingRows,
    partnerRows,
    wardRows,
    areaRows,
    sidebar,
  ] = await Promise.all([
    db.select().from(leads).where(isNull(leads.deleted_at)).orderBy(desc(leads.created_at)),
    db.select().from(viewings).orderBy(desc(viewings.slot_start)),
    db.select().from(crmEvents).orderBy(desc(crmEvents.at)),
    db
      .select({
        id: listings.id,
        title: listings.title,
        area_m2: listings.area_m2,
        price_month: listings.price_month,
        house_number: listings.house_number,
        street: listings.street,
        ward_id: listings.ward_id,
        area_id: listings.area_id,
        partner_id: listings.partner_id,
        owner_kind: listings.owner_kind,
      })
      .from(listings)
      .where(isNull(listings.deleted_at)),
    db
      .select({
        id: partners.id,
        name: partners.name,
        display_name: partners.display_name,
        commission_rate_bp: partners.commission_rate_bp,
      })
      .from(partners)
      .where(isNull(partners.deleted_at)),
    db.select({ id: wards.id, name: wards.name }).from(wards),
    db.select({ id: areas.id, name: areas.name }).from(areas),
    getAdminSidebarCounts(db),
  ]);

  const listingById = new Map(listingRows.map((l) => [l.id, l]));
  const partnerById = new Map(partnerRows.map((p) => [p.id, p]));
  const wardById = new Map(wardRows.map((w) => [w.id, w.name]));
  const areaById = new Map(areaRows.map((a) => [a.id, a.name]));

  // Map earliest crm_event per lead for avg response time, and latest note per lead
  const firstEventAtByLeadId = new Map<string, number>();
  const latestNoteByLeadId = new Map<string, string>();
  for (const ev of eventRows) {
    const prev = firstEventAtByLeadId.get(ev.lead_id);
    if (prev === undefined || ev.at < prev) {
      firstEventAtByLeadId.set(ev.lead_id, ev.at);
    }
    if (!latestNoteByLeadId.has(ev.lead_id) && ev.note && ev.note.trim()) {
      latestNoteByLeadId.set(ev.lead_id, ev.note.trim());
    }
  }

  // Latest viewing per lead
  const latestViewingByLeadId = new Map<string, (typeof viewingRows)[number]>();
  for (const v of viewingRows) {
    if (!latestViewingByLeadId.has(v.lead_id)) {
      latestViewingByLeadId.set(v.lead_id, v);
    }
  }

  // Filter out click-only leads (zalo_click, call_click)
  const visibleLeads = leadRows.filter((l) => isBoardVisibleLeadSource(l.source));

  // Partner filter applies to both KPIs and board
  const partnerFilteredLeads = visibleLeads.filter((l) => {
    if (!partnerIdFilter) return true;
    if (partnerIdFilter === 'self') return !l.partner_id;
    return l.partner_id === partnerIdFilter;
  });

  const kpis = computeCrmKpis({
    leads: partnerFilteredLeads.map((l) => ({
      id: l.id,
      stage: l.stage as CrmStage,
      created_at: l.created_at,
    })),
    firstEventAtByLeadId,
    nowSec,
  });

  const periodCutoff =
    period === 'week' ? nowSec - 7 * 86400 : period === 'month' ? nowSec - 30 * 86400 : 0;

  const cards: CrmBoardCard[] = [];
  for (const lead of partnerFilteredLeads) {
    if (periodCutoff > 0 && lead.created_at < periodCutoff) continue;

    const listing = lead.listing_id ? listingById.get(lead.listing_id) : undefined;
    const partner = lead.partner_id ? partnerById.get(lead.partner_id) : undefined;
    const wardName = listing?.ward_id ? wardById.get(listing.ward_id) : undefined;
    const areaName = listing?.area_id ? areaById.get(listing.area_id) : undefined;
    const locLabel = wardName || areaName || '';

    const listingSummary = listing
      ? locLabel
        ? `${listing.title} · ${locLabel}`
        : listing.title
      : lead.source === 'consign_form'
        ? 'Ký gửi phòng cho thuê'
        : 'Chưa gắn phòng';

    const tenantName = (lead.tenant_name ?? '').trim() || 'Khách chưa rõ tên';

    if (q) {
      const hay = `${tenantName} ${lead.tenant_phone_e164 ?? ''} ${listingSummary} ${lead.message ?? ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    const stage = lead.stage as CrmStage;
    const col = stageToBoardColumn(stage);
    const overdueMinutes = computeOverdueMinutes(stage, lead.created_at, nowSec);
    const latestViewing = latestViewingByLeadId.get(lead.id);
    const latestNote = latestNoteByLeadId.get(lead.id);
    const suggestedCommission = suggestCommissionAmount(
      listing?.price_month,
      partner?.commission_rate_bp
    );

    let footerIcon: CrmBoardCard['footer_icon'] = 'clock';
    let footerText = latestNote || lead.message?.trim() || 'Chưa có ghi chú';

    if (overdueMinutes !== null) {
      footerIcon = 'clock';
      footerText = `Chưa liên hệ · ${overdueMinutes} phút`;
    } else if (stage === 'viewing_scheduled' || stage === 'viewed') {
      footerIcon = 'calendar';
      footerText = latestViewing
        ? formatViewingSlotVi(latestViewing.slot_start, nowSec)
        : latestNote || 'Đã hẹn xem phòng';
    } else if (stage === 'deposited') {
      footerIcon = 'banknote';
      footerText =
        latestNote ||
        (listing?.price_month
          ? `Cọc ${formatVndShort(listing.price_month)} · chờ ký HĐ`
          : 'Đã đặt cọc');
    } else if (stage === 'closed_won') {
      footerIcon = 'check';
      footerText =
        lead.commission_amount != null
          ? `Hoa hồng ${formatVndShort(lead.commission_amount)}`
          : latestNote || 'Đã chốt · hoa hồng chờ đối soát';
    } else if (stage === 'contacted') {
      footerIcon = 'phone';
      footerText = latestNote || lead.message?.trim() || 'Đã liên hệ khách';
    } else if (lead.message?.trim()) {
      footerIcon = 'phone';
      footerText = lead.message.trim();
    }

    cards.push({
      id: lead.id,
      tenant_name: tenantName,
      tenant_phone_e164: lead.tenant_phone_e164,
      source: lead.source,
      source_badge: resolveLeadSourceBadge(lead.source, lead.utm_source),
      stage,
      column: col,
      listing_id: lead.listing_id,
      listing_summary: listingSummary,
      listing_price_month: listing?.price_month ?? null,
      partner_id: lead.partner_id,
      partner_name: partner ? getPartnerPublicName(partner) : null,
      partner_commission_rate_bp: partner?.commission_rate_bp ?? null,
      suggested_commission_amount: suggestedCommission,
      commission_amount: lead.commission_amount,
      lost_reason: lead.lost_reason,
      message: lead.message,
      overdue_minutes: overdueMinutes,
      footer_icon: footerIcon,
      footer_text: footerText,
      latest_viewing_id: latestViewing?.id ?? null,
      latest_viewing_status: (latestViewing?.status as CrmViewingStatus) ?? null,
      latest_viewing_slot_start: latestViewing?.slot_start ?? null,
      exact_location_sent_at: latestViewing?.exact_location_sent_at ?? null,
      created_at: lead.created_at,
      updated_at: lead.updated_at,
    });
  }

  const columns = CRM_BOARD_COLUMNS.map((colDef) => {
    const colCards = cards.filter((c) => c.column === colDef.key);
    return {
      key: colDef.key,
      label: colDef.label,
      count: colCards.length,
      leads: colCards,
    };
  });

  const closedLost = cards.filter((c) => c.stage === 'closed_lost');

  // Build viewings list (filtered by partnerIdFilter & q)
  const leadById = new Map(leadRows.map((l) => [l.id, l]));
  const viewingItems: CrmViewingItem[] = [];
  for (const v of viewingRows) {
    const lead = leadById.get(v.lead_id);
    if (!lead || lead.deleted_at) continue;
    if (partnerIdFilter === 'self' && lead.partner_id) continue;
    if (partnerIdFilter && partnerIdFilter !== 'self' && lead.partner_id !== partnerIdFilter) {
      continue;
    }
    const listing = listingById.get(v.listing_id);
    const partner = lead.partner_id ? partnerById.get(lead.partner_id) : undefined;
    const tenantName = (lead.tenant_name ?? '').trim() || 'Khách chưa rõ tên';
    const listingTitle = listing?.title ?? 'Phòng trọ';
    if (q) {
      const hay = `${tenantName} ${lead.tenant_phone_e164 ?? ''} ${listingTitle}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    const addrParts = [
      listing?.house_number,
      listing?.street,
      listing?.ward_id ? wardById.get(listing.ward_id) : null,
      listing?.area_id ? areaById.get(listing.area_id) : null,
    ].filter(Boolean);

    viewingItems.push({
      id: v.id,
      lead_id: v.lead_id,
      tenant_name: tenantName,
      tenant_phone_e164: lead.tenant_phone_e164,
      listing_id: v.listing_id,
      listing_title: listingTitle,
      exact_address: addrParts.length > 0 ? addrParts.join(', ') : null,
      partner_id: lead.partner_id,
      partner_name: partner ? getPartnerPublicName(partner) : null,
      slot_start: v.slot_start,
      slot_end: v.slot_end,
      slot_label: formatViewingSlotVi(v.slot_start, nowSec),
      status: v.status as CrmViewingStatus,
      exact_location_sent_at: v.exact_location_sent_at,
      created_at: v.created_at,
    });
  }

  return {
    kpis,
    columns,
    closed_lost: closedLost,
    viewings: viewingItems,
    partners: partnerRows.map((p) => ({
      id: p.id,
      name: getPartnerPublicName(p),
      commission_rate_bp: p.commission_rate_bp,
    })),
    listings: listingRows.slice(0, 100).map((l) => ({
      id: l.id,
      title: l.title,
      price_month: l.price_month,
      partner_id: l.partner_id,
    })),
    sidebar,
  };
}

export async function getAdminLeadDetail(db: Database, leadId: string) {
  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!lead || lead.deleted_at) {
    throw new CrmError('NOT_FOUND', 404, 'Không tìm thấy lead.');
  }

  const [leadViewings, events, listingRows, partnerRows] = await Promise.all([
    db.select().from(viewings).where(eq(viewings.lead_id, leadId)).orderBy(desc(viewings.slot_start)),
    db.select().from(crmEvents).where(eq(crmEvents.lead_id, leadId)).orderBy(desc(crmEvents.at)),
    lead.listing_id
      ? db.select().from(listings).where(eq(listings.id, lead.listing_id)).limit(1)
      : Promise.resolve([]),
    lead.partner_id
      ? db.select().from(partners).where(eq(partners.id, lead.partner_id)).limit(1)
      : Promise.resolve([]),
  ]);

  const listing = listingRows[0] ?? null;
  const partner = partnerRows[0] ?? null;

  let exactAddress: string | null = null;
  if (listing) {
    const [wardRow, areaRow] = await Promise.all([
      listing.ward_id
        ? db.select({ name: wards.name }).from(wards).where(eq(wards.id, listing.ward_id)).limit(1)
        : Promise.resolve([]),
      db.select({ name: areas.name }).from(areas).where(eq(areas.id, listing.area_id)).limit(1),
    ]);
    const parts = [
      listing.house_number,
      listing.street,
      wardRow[0]?.name,
      areaRow[0]?.name,
    ].filter(Boolean);
    exactAddress = parts.length > 0 ? parts.join(', ') : null;
  }

  const suggestedCommission = suggestCommissionAmount(
    listing?.price_month,
    partner?.commission_rate_bp
  );

  return {
    lead: {
      id: lead.id,
      tenant_name: (lead.tenant_name ?? '').trim() || 'Khách chưa rõ tên',
      tenant_phone_e164: lead.tenant_phone_e164,
      source: lead.source,
      source_badge: resolveLeadSourceBadge(lead.source, lead.utm_source),
      stage: lead.stage as CrmStage,
      lost_reason: lead.lost_reason,
      message: lead.message,
      partner_id: lead.partner_id,
      partner_name: partner ? getPartnerPublicName(partner) : null,
      partner_commission_rate_bp: partner?.commission_rate_bp ?? null,
      commission_amount: lead.commission_amount,
      suggested_commission_amount: suggestedCommission,
      utm_source: lead.utm_source,
      utm_medium: lead.utm_medium,
      utm_campaign: lead.utm_campaign,
      created_at: lead.created_at,
      updated_at: lead.updated_at,
    },
    listing: listing
      ? {
          id: listing.id,
          public_id: listing.public_id,
          slug: listing.slug,
          title: listing.title,
          price_month: listing.price_month,
          exact_address: exactAddress,
        }
      : null,
    viewings: leadViewings.map((v) => ({
      id: v.id,
      slot_start: v.slot_start,
      slot_end: v.slot_end,
      slot_label: formatViewingSlotVi(v.slot_start, Math.floor(Date.now() / 1000)),
      status: v.status as CrmViewingStatus,
      exact_location_sent_at: v.exact_location_sent_at,
      created_at: v.created_at,
    })),
    events: events.map((e) => ({
      id: e.id,
      type: e.type,
      from_stage: e.from_stage,
      to_stage: e.to_stage,
      note: e.note,
      at: e.at,
    })),
  };
}

export async function createAdminManualLead(
  db: Database,
  actor: SessionUser,
  input: {
    tenant_name: string;
    tenant_phone: string;
    listing_id?: string | null;
    partner_id?: string | null;
    stage?: string;
    message?: string | null;
  }
) {
  const tenantName = (input.tenant_name ?? '').trim();
  if (tenantName.length < 2) {
    throw new CrmError('INVALID_NAME', 400, 'Vui lòng nhập tên khách thuê (tối thiểu 2 ký tự).');
  }
  const phoneE164 = normalizeVnMobilePhone(input.tenant_phone ?? '');
  if (!phoneE164) {
    throw new CrmError('INVALID_PHONE', 400, 'Số điện thoại di động Việt Nam không hợp lệ.');
  }

  const stage: CrmStage =
    input.stage && isCrmStage(input.stage) ? input.stage : 'new';

  let partnerId: string | null = input.partner_id?.trim() || null;
  let landlordId: string | null = null;
  const listingId: string | null = input.listing_id?.trim() || null;

  if (listingId) {
    const [listing] = await db
      .select({
        id: listings.id,
        partner_id: listings.partner_id,
        landlord_id: listings.landlord_id,
      })
      .from(listings)
      .where(eq(listings.id, listingId))
      .limit(1);
    if (!listing) {
      throw new CrmError('LISTING_NOT_FOUND', 404, 'Không tìm thấy phòng đã chọn.');
    }
    // Always copy partner_id from listing at creation (spec §4 / §5.1)
    partnerId = listing.partner_id;
    landlordId = listing.landlord_id;
  }

  const now = Math.floor(Date.now() / 1000);
  const leadId = `lead_${newId()}`;
  const noteText = (input.message ?? '').trim() || null;

  await db.insert(leads).values({
    id: leadId,
    listing_id: listingId,
    source: 'hotline_manual',
    tenant_name: tenantName,
    tenant_phone_e164: phoneE164,
    message: noteText,
    stage,
    assigned_to: actor.id,
    partner_id: partnerId,
    landlord_id: landlordId,
    created_at: now,
    updated_at: now,
  });

  // Append-only crm_event
  await db.insert(crmEvents).values({
    id: `cevt_${newId()}`,
    lead_id: leadId,
    actor_user_id: actor.id,
    type: 'stage_change',
    from_stage: null,
    to_stage: stage,
    note: noteText ? `Tạo lead thủ công: ${noteText}` : 'Tạo lead thủ công từ hotline',
    at: now,
    created_at: now,
    updated_at: now,
  });

  await recordAuditLog(db, {
    actorUserId: actor.id,
    action: 'crm_lead_create',
    entity: 'lead',
    entityId: leadId,
    diff: { stage, partner_id: partnerId, listing_id: listingId },
  });

  return { id: leadId, stage, partner_id: partnerId };
}

export async function updateAdminLeadStage(
  db: Database,
  actor: SessionUser,
  leadId: string,
  input: {
    stage: string;
    lost_reason?: string | null;
    commission_amount?: number | null;
    note?: string | null;
  }
) {
  if (!isCrmStage(input.stage)) {
    throw new CrmError('INVALID_STAGE', 400, 'Trạng thái CRM không hợp lệ.');
  }

  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!lead || lead.deleted_at) {
    throw new CrmError('NOT_FOUND', 404, 'Không tìm thấy lead.');
  }

  const nextStage = input.stage;
  const fromStage = lead.stage as CrmStage;
  const now = Math.floor(Date.now() / 1000);

  let commissionAmount = lead.commission_amount;
  if (input.commission_amount !== undefined) {
    if (input.commission_amount === null) {
      commissionAmount = null;
    } else if (
      typeof input.commission_amount !== 'number' ||
      !Number.isFinite(input.commission_amount) ||
      input.commission_amount < 0
    ) {
      throw new CrmError('INVALID_COMMISSION', 400, 'Số tiền hoa hồng không hợp lệ.');
    } else {
      commissionAmount = Math.round(input.commission_amount);
    }
  }

  const lostReason =
    nextStage === 'closed_lost'
      ? (input.lost_reason ?? '').trim() || lead.lost_reason || null
      : null;

  await db
    .update(leads)
    .set({
      stage: nextStage,
      lost_reason: lostReason,
      commission_amount: commissionAmount,
      updated_at: now,
    })
    .where(eq(leads.id, leadId));

  const eventId = `cevt_${newId()}`;
  const noteParts: string[] = [];
  if (input.note?.trim()) noteParts.push(input.note.trim());
  if (nextStage === 'closed_won' && commissionAmount != null) {
    noteParts.push(`Hoa hồng: ${formatVndShort(commissionAmount)}`);
  }
  if (nextStage === 'closed_lost' && lostReason) {
    noteParts.push(`Lý do: ${lostReason}`);
  }

  await db.insert(crmEvents).values({
    id: eventId,
    lead_id: leadId,
    actor_user_id: actor.id,
    type: 'stage_change',
    from_stage: fromStage,
    to_stage: nextStage,
    note: noteParts.length > 0 ? noteParts.join(' · ') : null,
    at: now,
    created_at: now,
    updated_at: now,
  });

  await recordAuditLog(db, {
    actorUserId: actor.id,
    action: 'crm_stage_change',
    entity: 'lead',
    entityId: leadId,
    diff: {
      from_stage: fromStage,
      to_stage: nextStage,
      commission_amount: commissionAmount,
      lost_reason: lostReason,
    },
  });

  return {
    id: leadId,
    from_stage: fromStage,
    stage: nextStage,
    commission_amount: commissionAmount,
    lost_reason: lostReason,
    event_id: eventId,
  };
}

export async function addAdminLeadNote(
  db: Database,
  actor: SessionUser,
  leadId: string,
  input: { note: string; type?: 'note' | 'call' }
) {
  const text = (input.note ?? '').trim();
  if (!text) {
    throw new CrmError('EMPTY_NOTE', 400, 'Vui lòng nhập nội dung ghi chú.');
  }
  if (text.length > 1000) {
    throw new CrmError('NOTE_TOO_LONG', 400, 'Ghi chú tối đa 1.000 ký tự.');
  }

  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!lead || lead.deleted_at) {
    throw new CrmError('NOT_FOUND', 404, 'Không tìm thấy lead.');
  }

  const now = Math.floor(Date.now() / 1000);
  const eventType = input.type === 'call' ? 'call' : 'note';
  const eventId = `cevt_${newId()}`;

  await db.insert(crmEvents).values({
    id: eventId,
    lead_id: leadId,
    actor_user_id: actor.id,
    type: eventType,
    from_stage: null,
    to_stage: null,
    note: text,
    at: now,
    created_at: now,
    updated_at: now,
  });

  await db.update(leads).set({ updated_at: now }).where(eq(leads.id, leadId));

  return {
    id: eventId,
    lead_id: leadId,
    type: eventType,
    note: text,
    at: now,
  };
}

export async function updateAdminViewing(
  db: Database,
  actor: SessionUser,
  viewingId: string,
  input: {
    status?: string;
    send_exact_location?: boolean;
    note?: string | null;
  }
) {
  const [viewing] = await db
    .select()
    .from(viewings)
    .where(eq(viewings.id, viewingId))
    .limit(1);
  if (!viewing) {
    throw new CrmError('NOT_FOUND', 404, 'Không tìm thấy lịch xem phòng.');
  }

  const now = Math.floor(Date.now() / 1000);
  const nextStatus: CrmViewingStatus = input.status
    ? isCrmViewingStatus(input.status)
      ? input.status
      : (() => {
          throw new CrmError('INVALID_STATUS', 400, 'Trạng thái lịch xem không hợp lệ.');
        })()
    : (viewing.status as CrmViewingStatus);

  const exactLocationSentAt = input.send_exact_location
    ? now
    : viewing.exact_location_sent_at;
  const confirmedBy =
    nextStatus === 'confirmed' ? actor.id : viewing.confirmed_by;

  await db
    .update(viewings)
    .set({
      status: nextStatus,
      confirmed_by: confirmedBy,
      exact_location_sent_at: exactLocationSentAt,
      updated_at: now,
    })
    .where(eq(viewings.id, viewingId));

  const noteParts: string[] = [];
  if (input.status && input.status !== viewing.status) {
    noteParts.push(`Lịch xem: ${viewing.status} → ${nextStatus}`);
  }
  if (input.send_exact_location) {
    noteParts.push('Đã gửi địa chỉ chính xác cho khách');
  }
  if (input.note?.trim()) {
    noteParts.push(input.note.trim());
  }

  const eventId = `cevt_${newId()}`;
  await db.insert(crmEvents).values({
    id: eventId,
    lead_id: viewing.lead_id,
    actor_user_id: actor.id,
    type: 'viewing',
    from_stage: null,
    to_stage: null,
    note: noteParts.length > 0 ? noteParts.join(' · ') : 'Cập nhật lịch xem phòng',
    at: now,
    created_at: now,
    updated_at: now,
  });

  await recordAuditLog(db, {
    actorUserId: actor.id,
    action: input.send_exact_location ? 'viewing_exact_location_sent' : 'viewing_status_update',
    entity: 'viewing',
    entityId: viewingId,
    diff: {
      from_status: viewing.status,
      to_status: nextStatus,
      exact_location_sent_at: exactLocationSentAt,
    },
  });

  return {
    id: viewingId,
    lead_id: viewing.lead_id,
    status: nextStatus,
    exact_location_sent_at: exactLocationSentAt,
    event_id: eventId,
  };
}
