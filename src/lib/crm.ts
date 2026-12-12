export const CRM_STAGES = [
  'new',
  'contacted',
  'viewing_scheduled',
  'viewed',
  'deposited',
  'closed_won',
  'closed_lost',
] as const;

export type CrmStage = (typeof CRM_STAGES)[number];

export const CRM_VIEWING_STATUSES = [
  'requested',
  'confirmed',
  'done',
  'no_show',
  'cancelled',
] as const;

export type CrmViewingStatus = (typeof CRM_VIEWING_STATUSES)[number];

export type CrmBoardColumnKey = 'new' | 'viewing' | 'deposited' | 'closed';

export const CRM_BOARD_COLUMNS: ReadonlyArray<{
  key: CrmBoardColumnKey;
  label: string;
  defaultStage: CrmStage;
  stages: readonly CrmStage[];
}> = [
  {
    key: 'new',
    label: 'Lead mới',
    defaultStage: 'new',
    stages: ['new', 'contacted'],
  },
  {
    key: 'viewing',
    label: 'Hẹn xem phòng',
    defaultStage: 'viewing_scheduled',
    stages: ['viewing_scheduled', 'viewed'],
  },
  {
    key: 'deposited',
    label: 'Đã cọc',
    defaultStage: 'deposited',
    stages: ['deposited'],
  },
  {
    key: 'closed',
    label: 'Đã chốt',
    defaultStage: 'closed_won',
    stages: ['closed_won'],
  },
];

export const CRM_STAGE_LABELS_VI: Record<CrmStage, string> = {
  new: 'Lead mới',
  contacted: 'Đã liên hệ',
  viewing_scheduled: 'Hẹn xem phòng',
  viewed: 'Đã xem phòng',
  deposited: 'Đã cọc',
  closed_won: 'Đã chốt',
  closed_lost: 'Đã hủy / mất',
};

export const CRM_VIEWING_STATUS_LABELS_VI: Record<CrmViewingStatus, string> = {
  requested: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  done: 'Đã xem',
  no_show: 'Không đến',
  cancelled: 'Đã hủy',
};

export function isCrmStage(value: string): value is CrmStage {
  return (CRM_STAGES as readonly string[]).includes(value);
}

export function isCrmViewingStatus(value: string): value is CrmViewingStatus {
  return (CRM_VIEWING_STATUSES as readonly string[]).includes(value);
}

export function isBoardVisibleLeadSource(source: string): boolean {
  // Click-only leads (zalo_click / call_click) have no phone and are hidden from CRM board by default (spec §4).
  return source !== 'zalo_click' && source !== 'call_click';
}

export function stageToBoardColumn(stage: CrmStage): CrmBoardColumnKey | null {
  switch (stage) {
    case 'new':
    case 'contacted':
      return 'new';
    case 'viewing_scheduled':
    case 'viewed':
      return 'viewing';
    case 'deposited':
      return 'deposited';
    case 'closed_won':
      return 'closed';
    case 'closed_lost':
      return null;
  }
}

export function columnToDefaultStage(col: CrmBoardColumnKey): CrmStage {
  const found = CRM_BOARD_COLUMNS.find((c) => c.key === col);
  return found ? found.defaultStage : 'new';
}

export function resolveLeadSourceBadge(
  source: string,
  utmSource?: string | null
): { label: string; tone: 'website' | 'fb' | 'zalo' | 'hotline' | 'consign' } {
  const utm = (utmSource ?? '').trim().toLowerCase();
  if (utm === 'facebook' || utm === 'fb') {
    return { label: 'Nhóm FB', tone: 'fb' };
  }
  if (utm === 'zalo') {
    return { label: 'Zalo', tone: 'zalo' };
  }
  if (source === 'hotline_manual') {
    return { label: 'Hotline', tone: 'hotline' };
  }
  if (source === 'consign_form') {
    return { label: 'Ký gửi', tone: 'consign' };
  }
  return { label: 'Website', tone: 'website' };
}

/**
 * Suggested commission amount in VND: price_month * partner.commission_rate_bp / 10000.
 * Returns null if either value is missing or non-positive.
 */
export function suggestCommissionAmount(
  priceMonth: number | null | undefined,
  commissionRateBp: number | null | undefined
): number | null {
  if (!priceMonth || priceMonth <= 0 || !commissionRateBp || commissionRateBp <= 0) {
    return null;
  }
  return Math.round((priceMonth * commissionRateBp) / 10000);
}

/**
 * Returns overdue minutes if a lead is still in 'new' stage for > 15 minutes, else null.
 */
export function computeOverdueMinutes(
  stage: CrmStage,
  createdAtSec: number,
  nowSec: number
): number | null {
  if (stage !== 'new') return null;
  const elapsedSec = nowSec - createdAtSec;
  if (elapsedSec <= 15 * 60) return null;
  return Math.floor(elapsedSec / 60);
}

const ICT_OFFSET_SEC = 7 * 3600;
const DAY_LABELS_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

export function formatViewingSlotVi(slotStartSec: number, nowSec: number): string {
  const slotDate = new Date((slotStartSec + ICT_OFFSET_SEC) * 1000);
  const nowDate = new Date((nowSec + ICT_OFFSET_SEC) * 1000);

  const hh = String(slotDate.getUTCHours()).padStart(2, '0');
  const mm = String(slotDate.getUTCMinutes()).padStart(2, '0');

  const sameDay =
    slotDate.getUTCFullYear() === nowDate.getUTCFullYear() &&
    slotDate.getUTCMonth() === nowDate.getUTCMonth() &&
    slotDate.getUTCDate() === nowDate.getUTCDate();

  if (sameDay) {
    return `Xem ${hh}:${mm}, hôm nay`;
  }

  const dow = DAY_LABELS_VI[slotDate.getUTCDay()];
  const dd = String(slotDate.getUTCDate()).padStart(2, '0');
  const mo = String(slotDate.getUTCMonth() + 1).padStart(2, '0');
  return `Xem ${hh}:${mm}, ${dow} ${dd}/${mo}`;
}

export function formatVndShort(amount: number | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return '—';
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

export interface CrmKpiSummary {
  leadsThisWeek: number;
  leadsDeltaVsLastWeek: number;
  leadToViewingPct: number;
  leadToViewingNumerator: number;
  leadToViewingDenominator: number;
  viewingToDepositPct: number;
  viewingToDepositNumerator: number;
  viewingToDepositDenominator: number;
  avgResponseMinutes: number | null;
}

const VIEWING_OR_BEYOND_STAGES = new Set<CrmStage>([
  'viewing_scheduled',
  'viewed',
  'deposited',
  'closed_won',
]);

const DEPOSIT_OR_BEYOND_STAGES = new Set<CrmStage>(['deposited', 'closed_won']);

export function computeCrmKpis(params: {
  leads: ReadonlyArray<{
    id: string;
    stage: CrmStage;
    created_at: number;
  }>;
  firstEventAtByLeadId: ReadonlyMap<string, number>;
  nowSec: number;
}): CrmKpiSummary {
  const { leads, firstEventAtByLeadId, nowSec } = params;
  const weekSec = 7 * 86400;
  const thisWeekStart = nowSec - weekSec;
  const lastWeekStart = nowSec - 2 * weekSec;

  const thisWeekLeads = leads.filter((l) => l.created_at >= thisWeekStart);
  const lastWeekLeads = leads.filter(
    (l) => l.created_at >= lastWeekStart && l.created_at < thisWeekStart
  );

  const denominator = leads.length;
  const viewingCount = leads.filter((l) => VIEWING_OR_BEYOND_STAGES.has(l.stage)).length;
  const depositCount = leads.filter((l) => DEPOSIT_OR_BEYOND_STAGES.has(l.stage)).length;

  const leadToViewingPct = denominator > 0 ? Math.round((viewingCount / denominator) * 100) : 0;
  const viewingToDepositPct =
    viewingCount > 0 ? Math.round((depositCount / viewingCount) * 100) : 0;

  let responseSumMin = 0;
  let responseCount = 0;
  for (const lead of leads) {
    const firstAt = firstEventAtByLeadId.get(lead.id);
    if (typeof firstAt === 'number' && firstAt >= lead.created_at) {
      responseSumMin += (firstAt - lead.created_at) / 60;
      responseCount += 1;
    }
  }

  return {
    leadsThisWeek: thisWeekLeads.length,
    leadsDeltaVsLastWeek: thisWeekLeads.length - lastWeekLeads.length,
    leadToViewingPct,
    leadToViewingNumerator: viewingCount,
    leadToViewingDenominator: denominator,
    viewingToDepositPct,
    viewingToDepositNumerator: depositCount,
    viewingToDepositDenominator: viewingCount,
    avgResponseMinutes: responseCount > 0 ? Math.round(responseSumMin / responseCount) : null,
  };
}
