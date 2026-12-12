export const COST_MODES = [
  'unknown',
  'free',
  'included_rent',
  'included_service',
  'paid',
] as const;
export type CostMode = (typeof COST_MODES)[number];

export const ELEC_MODES = ['per_kwh', 'state', 'fixed', 'included', 'unknown'] as const;
export type ElecMode = (typeof ELEC_MODES)[number];

export const WATER_MODES = [
  'per_person',
  'per_m3',
  'fixed',
  'included',
  'unknown',
  'unit_unknown',
] as const;
export type WaterMode = (typeof WATER_MODES)[number];

export type CostState =
  | 'unknown'
  | 'unit_unknown'
  | 'free'
  | 'included_rent'
  | 'included_service'
  | 'paid'
  | 'state';

export interface OtherFeeItem {
  name: string;
  price: number;
  unit?: string;
}

export interface ListingCostsInput {
  elec_mode: ElecMode | string;
  elec_price: number;
  water_mode: WaterMode | string;
  water_price: number;
  parking_mode: CostMode | string;
  parking_price: number;
  wifi_mode: CostMode | string;
  wifi_price: number;
  trash_mode: CostMode | string;
  trash_price: number;
  service_mode: CostMode | string;
  service_price: number | null;
  other_fees_json?: string | null;
}

export interface CostDisplayLine {
  key: 'elec' | 'water' | 'parking' | 'wifi' | 'trash' | 'service' | 'other';
  label: string;
  state: CostState;
  valueText: string;
  isMuted: boolean;
}

export function formatVndCompact(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

export function parseOtherFeesJson(raw: string | null | undefined): OtherFeeItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items: OtherFeeItem[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const name = typeof obj.name === 'string' ? obj.name.trim() : '';
      const rawPrice = typeof obj.price === 'number' ? obj.price : typeof obj.amount === 'number' ? obj.amount : 0;
      const price = Number.isFinite(rawPrice) ? Math.round(rawPrice) : 0;
      const unit = typeof obj.unit === 'string' ? obj.unit.trim() : undefined;
      if (name && price > 0) {
        items.push({ name, price, unit: unit || undefined });
      }
    }
    return items;
  } catch {
    return [];
  }
}

export function resolveCostMode(mode: string | null | undefined, price: number | null | undefined): CostMode {
  if (
    mode === 'unknown' ||
    mode === 'free' ||
    mode === 'included_rent' ||
    mode === 'included_service' ||
    mode === 'paid'
  ) {
    return mode;
  }
  return typeof price === 'number' && price > 0 ? 'paid' : 'unknown';
}

function formatSimpleCostLine(
  key: 'parking' | 'wifi' | 'trash' | 'service',
  label: string,
  mode: string | null | undefined,
  price: number | null | undefined,
  unitSuffix: string,
  serviceIsPaid: boolean
): CostDisplayLine {
  const resolved = resolveCostMode(mode, price);
  const effectiveMode =
    resolved === 'included_service' && !serviceIsPaid ? 'unknown' : resolved;

  switch (effectiveMode) {
    case 'free':
      return { key, label, state: 'free', valueText: 'Miễn phí', isMuted: false };
    case 'included_rent':
      return {
        key,
        label,
        state: 'included_rent',
        valueText: 'Đã gồm trong tiền phòng',
        isMuted: false,
      };
    case 'included_service':
      return {
        key,
        label,
        state: 'included_service',
        valueText: 'Đã gồm trong phí dịch vụ',
        isMuted: false,
      };
    case 'paid': {
      const amount = typeof price === 'number' && price > 0 ? price : 0;
      if (amount <= 0) {
        return { key, label, state: 'unknown', valueText: 'Hỏi chủ nhà', isMuted: true };
      }
      return {
        key,
        label,
        state: 'paid',
        valueText: `${formatVndCompact(amount)}${unitSuffix}`,
        isMuted: false,
      };
    }
    case 'unknown':
    default:
      return { key, label, state: 'unknown', valueText: 'Hỏi chủ nhà', isMuted: true };
  }
}

export function buildCostDisplayLines(costs: ListingCostsInput): CostDisplayLine[] {
  const lines: CostDisplayLine[] = [];

  // Điện
  switch (costs.elec_mode) {
    case 'per_kwh':
      if (costs.elec_price > 0) {
        lines.push({
          key: 'elec',
          label: 'Điện',
          state: 'paid',
          valueText: `${formatVndCompact(costs.elec_price)}/kWh`,
          isMuted: false,
        });
      } else {
        lines.push({
          key: 'elec',
          label: 'Điện',
          state: 'unknown',
          valueText: 'Hỏi chủ nhà',
          isMuted: true,
        });
      }
      break;
    case 'state':
      lines.push({
        key: 'elec',
        label: 'Điện',
        state: 'state',
        valueText: 'Theo giá nhà nước',
        isMuted: false,
      });
      break;
    case 'fixed':
      if (costs.elec_price > 0) {
        lines.push({
          key: 'elec',
          label: 'Điện',
          state: 'paid',
          valueText: `${formatVndCompact(costs.elec_price)}/tháng`,
          isMuted: false,
        });
      } else {
        lines.push({
          key: 'elec',
          label: 'Điện',
          state: 'unknown',
          valueText: 'Hỏi chủ nhà',
          isMuted: true,
        });
      }
      break;
    case 'included':
      lines.push({
        key: 'elec',
        label: 'Điện',
        state: 'included_rent',
        valueText: 'Đã bao gồm trong tiền phòng',
        isMuted: false,
      });
      break;
    case 'unknown':
    default:
      lines.push({
        key: 'elec',
        label: 'Điện',
        state: 'unknown',
        valueText: 'Hỏi chủ nhà',
        isMuted: true,
      });
      break;
  }

  // Nước
  switch (costs.water_mode) {
    case 'per_person':
      if (costs.water_price > 0) {
        lines.push({
          key: 'water',
          label: 'Nước',
          state: 'paid',
          valueText: `${formatVndCompact(costs.water_price)}/người/tháng`,
          isMuted: false,
        });
      } else {
        lines.push({
          key: 'water',
          label: 'Nước',
          state: 'unknown',
          valueText: 'Hỏi chủ nhà',
          isMuted: true,
        });
      }
      break;
    case 'per_m3':
      if (costs.water_price > 0) {
        lines.push({
          key: 'water',
          label: 'Nước',
          state: 'paid',
          valueText: `${formatVndCompact(costs.water_price)}/m³`,
          isMuted: false,
        });
      } else {
        lines.push({
          key: 'water',
          label: 'Nước',
          state: 'unknown',
          valueText: 'Hỏi chủ nhà',
          isMuted: true,
        });
      }
      break;
    case 'fixed':
      if (costs.water_price > 0) {
        lines.push({
          key: 'water',
          label: 'Nước',
          state: 'paid',
          valueText: `${formatVndCompact(costs.water_price)}/tháng`,
          isMuted: false,
        });
      } else {
        lines.push({
          key: 'water',
          label: 'Nước',
          state: 'unknown',
          valueText: 'Hỏi chủ nhà',
          isMuted: true,
        });
      }
      break;
    case 'unit_unknown':
      if (costs.water_price > 0) {
        lines.push({
          key: 'water',
          label: 'Nước',
          state: 'unit_unknown',
          valueText: `${formatVndCompact(costs.water_price)} (chưa rõ cách tính, hỏi chủ nhà)`,
          isMuted: true,
        });
      } else {
        lines.push({
          key: 'water',
          label: 'Nước',
          state: 'unknown',
          valueText: 'Hỏi chủ nhà',
          isMuted: true,
        });
      }
      break;
    case 'included':
      lines.push({
        key: 'water',
        label: 'Nước',
        state: 'included_rent',
        valueText: 'Đã bao gồm trong tiền phòng',
        isMuted: false,
      });
      break;
    case 'unknown':
    default:
      lines.push({
        key: 'water',
        label: 'Nước',
        state: 'unknown',
        valueText: 'Hỏi chủ nhà',
        isMuted: true,
      });
      break;
  }

  const serviceResolved = resolveCostMode(costs.service_mode, costs.service_price);
  const serviceIsPaid =
    serviceResolved === 'paid' && typeof costs.service_price === 'number' && costs.service_price > 0;

  // Gửi xe
  lines.push(
    formatSimpleCostLine('parking', 'Gửi xe', costs.parking_mode, costs.parking_price, '/xe', serviceIsPaid)
  );

  // Wifi
  lines.push(
    formatSimpleCostLine('wifi', 'Wifi', costs.wifi_mode, costs.wifi_price, '/tháng', serviceIsPaid)
  );

  // Rác
  lines.push(
    formatSimpleCostLine('trash', 'Rác', costs.trash_mode, costs.trash_price, '/tháng', serviceIsPaid)
  );

  // Phí dịch vụ
  lines.push(
    formatSimpleCostLine(
      'service',
      'Phí dịch vụ',
      costs.service_mode,
      costs.service_price,
      '/phòng/tháng',
      serviceIsPaid
    )
  );

  // Phí khác
  for (const fee of parseOtherFeesJson(costs.other_fees_json)) {
    const unit = fee.unit ? `/${fee.unit}` : '/phòng/tháng';
    lines.push({
      key: 'other',
      label: fee.name,
      state: 'paid',
      valueText: `${formatVndCompact(fee.price)}${unit}`,
      isMuted: false,
    });
  }

  return lines;
}

export function formatDepositText(
  depositMonths: number | null | undefined,
  depositAmount: number | null | undefined
): string {
  if (typeof depositAmount === 'number' && depositAmount > 0) {
    return formatVndCompact(depositAmount);
  }
  if (typeof depositMonths === 'number' && depositMonths > 0) {
    return `${depositMonths} tháng`;
  }
  return 'Hỏi chủ nhà';
}
