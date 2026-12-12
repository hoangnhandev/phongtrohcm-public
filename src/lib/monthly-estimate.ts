import { resolveCostMode } from './costs';

export const DEFAULT_KWH_PER_PERSON = 80;
export const DEFAULT_M3_PER_PERSON = 4;

export interface OtherFeeItem {
  label?: string;
  name?: string;
  amount?: number;
  price?: number;
}

export interface MonthlyEstimateCosts {
  elec_mode: string;
  elec_price: number;
  water_mode: string;
  water_price: number;
  parking_mode?: string;
  parking_price: number;
  wifi_mode?: string;
  wifi_price: number;
  trash_mode?: string;
  trash_price: number;
  service_mode?: string;
  service_price?: number | null;
  other_fees_json?: string | null;
}

export interface MonthlyEstimateOptions {
  occupants?: number;
  vehicles?: number;
  kwhPerPerson?: number;
  m3PerPerson?: number;
}

export interface MonthlyEstimateResult {
  total: number;
  rent: number;
  elec: number;
  water: number;
  parking: number;
  wifi: number;
  trash: number;
  service: number;
  other: number;
  occupants: number;
  vehicles: number;
  kwhPerPerson: number;
  totalKwh: number;
  unknownItems: string[];
  unknownNote: string | null;
}

export function parseOtherFees(otherFeesJson?: string | null): number {
  if (!otherFeesJson) return 0;
  try {
    const parsed = JSON.parse(otherFeesJson) as unknown;
    if (!Array.isArray(parsed)) return 0;
    let sum = 0;
    for (const item of parsed) {
      if (item && typeof item === 'object') {
        const fee = item as OtherFeeItem;
        const val = typeof fee.amount === 'number' ? fee.amount : typeof fee.price === 'number' ? fee.price : 0;
        if (Number.isFinite(val) && val > 0) {
          sum += Math.round(val);
        }
      }
    }
    return sum;
  } catch {
    return 0;
  }
}

export function calculateMonthlyEstimate(
  priceMonth: number,
  costs: MonthlyEstimateCosts | null | undefined,
  options: MonthlyEstimateOptions = {}
): MonthlyEstimateResult {
  const occupants = Math.max(1, Math.floor(options.occupants ?? 1));
  const vehicles =
    options.vehicles !== undefined ? Math.max(0, Math.floor(options.vehicles)) : occupants;
  const kwhPerPerson =
    options.kwhPerPerson !== undefined && Number.isFinite(options.kwhPerPerson) && options.kwhPerPerson > 0
      ? options.kwhPerPerson
      : DEFAULT_KWH_PER_PERSON;
  const m3PerPerson =
    options.m3PerPerson !== undefined && Number.isFinite(options.m3PerPerson) && options.m3PerPerson > 0
      ? options.m3PerPerson
      : DEFAULT_M3_PER_PERSON;

  const rent = Math.max(0, Math.round(priceMonth));
  const totalKwh = kwhPerPerson * occupants;

  if (!costs) {
    return {
      total: rent,
      rent,
      elec: 0,
      water: 0,
      parking: 0,
      wifi: 0,
      trash: 0,
      service: 0,
      other: 0,
      occupants,
      vehicles,
      kwhPerPerson,
      totalKwh,
      unknownItems: ['Điện', 'Nước', 'Gửi xe', 'Wifi', 'Rác', 'Phí dịch vụ'],
      unknownNote: 'Chưa gồm: Điện, Nước, Gửi xe, Wifi, Rác, Phí dịch vụ (chưa có thông tin)',
    };
  }

  const unknownItems: string[] = [];

  let elec = 0;
  if (costs.elec_mode === 'included' || costs.elec_mode === 'state') {
    elec = costs.elec_mode === 'state' && costs.elec_price > 0
      ? Math.max(0, Math.round(costs.elec_price * kwhPerPerson * occupants))
      : 0;
  } else if (costs.elec_mode === 'unknown') {
    elec = 0;
    unknownItems.push('Điện');
  } else if (costs.elec_mode === 'fixed') {
    if (costs.elec_price > 0) {
      elec = Math.round(costs.elec_price);
    } else {
      unknownItems.push('Điện');
    }
  } else {
    // per_kwh
    if (costs.elec_price > 0) {
      elec = Math.round(costs.elec_price * kwhPerPerson * occupants);
    } else {
      unknownItems.push('Điện');
    }
  }

  let water = 0;
  if (costs.water_mode === 'included') {
    water = 0;
  } else if (costs.water_mode === 'unknown' || costs.water_mode === 'unit_unknown') {
    water = 0;
    unknownItems.push('Nước');
  } else if (costs.water_mode === 'per_person') {
    if (costs.water_price > 0) {
      water = Math.round(costs.water_price * occupants);
    } else {
      unknownItems.push('Nước');
    }
  } else if (costs.water_mode === 'per_m3') {
    if (costs.water_price > 0) {
      water = Math.round(costs.water_price * m3PerPerson * occupants);
    } else {
      unknownItems.push('Nước');
    }
  } else {
    // fixed
    if (costs.water_price > 0) {
      water = Math.round(costs.water_price);
    } else {
      unknownItems.push('Nước');
    }
  }

  const serviceMode = resolveCostMode(costs.service_mode, costs.service_price);
  const serviceIsPaid = serviceMode === 'paid' && typeof costs.service_price === 'number' && costs.service_price > 0;
  const service = serviceIsPaid ? Math.round(costs.service_price!) : 0;
  if (serviceMode === 'unknown' || (serviceMode === 'paid' && !serviceIsPaid)) {
    unknownItems.push('Phí dịch vụ');
  }

  const resolveSimple = (
    label: string,
    modeRaw: string | undefined,
    price: number,
    multiplier = 1
  ): number => {
    const mode = resolveCostMode(modeRaw, price);
    const effective = mode === 'included_service' && !serviceIsPaid ? 'unknown' : mode;
    if (effective === 'free' || effective === 'included_rent' || effective === 'included_service') {
      return 0;
    }
    if (effective === 'paid' && price > 0) {
      return Math.round(price * multiplier);
    }
    unknownItems.push(label);
    return 0;
  };

  const parking = resolveSimple('Gửi xe', costs.parking_mode, costs.parking_price, vehicles);
  const wifi = resolveSimple('Wifi', costs.wifi_mode, costs.wifi_price);
  const trash = resolveSimple('Rác', costs.trash_mode, costs.trash_price);
  const other = parseOtherFees(costs.other_fees_json);

  const total = rent + elec + water + parking + wifi + trash + service + other;
  const unknownNote =
    unknownItems.length > 0
      ? `Chưa gồm: ${unknownItems.join(', ')} (chưa có thông tin)`
      : null;

  return {
    total,
    rent,
    elec,
    water,
    parking,
    wifi,
    trash,
    service,
    other,
    occupants,
    vehicles,
    kwhPerPerson,
    totalKwh,
    unknownItems,
    unknownNote,
  };
}
