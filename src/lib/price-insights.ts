import { normalizeTimestampMs } from './home-helpers';

export const MIN_INSIGHTS_LISTINGS = 3;

export interface PriceInsightListingRow {
  id: string;
  area_id: string;
  price_month: number;
  deposit_months: number | null;
  furniture: 'none' | 'basic' | 'full';
  updated_at: number;
  status?: string;
  deleted_at?: number | null;
  is_demo?: boolean | number;
  elec_mode?: 'per_kwh' | 'state' | 'fixed' | 'included' | 'unknown' | null;
  elec_price?: number | null;
  water_mode?: 'per_person' | 'per_m3' | 'fixed' | 'included' | 'unknown' | 'unit_unknown' | null;
  water_price?: number | null;
  parking_mode?: string | null;
  parking_price?: number | null;
  wifi_mode?: string | null;
  wifi_price?: number | null;
}

export interface DistrictPriceInsights {
  areaId: string;
  areaSlug: string;
  areaName: string;
  count: number;
  hasEnoughData: boolean;
  minPrice: number | null;
  medianPrice: number | null;
  maxPrice: number | null;
  elecMedianPerKwh: number | null;
  elecPerKwhCount: number;
  elecStateOrIncludedCount: number;
  elecStateOrIncludedShare: number | null;
  waterMedianPerPerson: number | null;
  waterPerPersonCount: number;
  waterMedianPerM3: number | null;
  waterPerM3Count: number;
  parkingMedian: number | null;
  parkingFreeCount: number;
  parkingFreeShare: number | null;
  wifiMedian: number | null;
  wifiFreeCount: number;
  wifiFreeShare: number | null;
  furnishedCount: number;
  furnishedShare: number | null;
  typicalDepositMonths: number | null;
  latestUpdatedAt: number | null;
  latestUpdatedLabel: string | null;
}

export interface HcmDistrictSummaryRow {
  areaId: string;
  areaSlug: string;
  areaName: string;
  count: number;
  hasEnoughData: boolean;
  minPrice: number | null;
  medianPrice: number | null;
  maxPrice: number | null;
  latestUpdatedLabel: string | null;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? null;
  }
  const left = sorted[mid - 1] ?? 0;
  const right = sorted[mid] ?? 0;
  return Math.round((left + right) / 2);
}

export function mode(values: number[]): number | null {
  if (values.length === 0) return null;
  const counts = new Map<number, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let bestVal: number | null = null;
  let bestCount = -1;
  for (const [val, count] of counts.entries()) {
    if (count > bestCount || (count === bestCount && bestVal !== null && val < bestVal)) {
      bestVal = val;
      bestCount = count;
    }
  }
  return bestVal;
}

export function formatUpdatedDateVi(ts: number | null | undefined): string | null {
  if (!ts || !Number.isFinite(ts)) return null;
  const ms = normalizeTimestampMs(ts);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

function isQualifyingRow(row: PriceInsightListingRow): boolean {
  if (row.status !== undefined && row.status !== 'active') return false;
  if (row.deleted_at !== undefined && row.deleted_at !== null) return false;
  if (row.is_demo === true || row.is_demo === 1) return false;
  return Number.isFinite(row.price_month) && row.price_month > 0;
}

export function computeDistrictPriceInsights(
  rows: PriceInsightListingRow[],
  area: { id: string; slug: string; name: string }
): DistrictPriceInsights {
  const qualifying = rows.filter(isQualifyingRow);
  const count = qualifying.length;

  let latestUpdatedAt: number | null = null;
  for (const r of qualifying) {
    if (Number.isFinite(r.updated_at)) {
      const ms = normalizeTimestampMs(r.updated_at);
      if (latestUpdatedAt === null || ms > latestUpdatedAt) {
        latestUpdatedAt = ms;
      }
    }
  }
  const latestUpdatedLabel = formatUpdatedDateVi(latestUpdatedAt);

  if (count < MIN_INSIGHTS_LISTINGS) {
    return {
      areaId: area.id,
      areaSlug: area.slug,
      areaName: area.name,
      count,
      hasEnoughData: false,
      minPrice: null,
      medianPrice: null,
      maxPrice: null,
      elecMedianPerKwh: null,
      elecPerKwhCount: 0,
      elecStateOrIncludedCount: 0,
      elecStateOrIncludedShare: null,
      waterMedianPerPerson: null,
      waterPerPersonCount: 0,
      waterMedianPerM3: null,
      waterPerM3Count: 0,
      parkingMedian: null,
      parkingFreeCount: 0,
      parkingFreeShare: null,
      wifiMedian: null,
      wifiFreeCount: 0,
      wifiFreeShare: null,
      furnishedCount: 0,
      furnishedShare: null,
      typicalDepositMonths: null,
      latestUpdatedAt,
      latestUpdatedLabel,
    };
  }

  const prices = qualifying.map((r) => r.price_month);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const medianPrice = median(prices);

  const elecPerKwhPrices = qualifying
    .filter((r) => r.elec_mode === 'per_kwh' && typeof r.elec_price === 'number' && r.elec_price > 0)
    .map((r) => r.elec_price as number);
  const elecWithMode = qualifying.filter((r) => r.elec_mode != null);
  const elecStateOrIncludedCount = elecWithMode.filter(
    (r) => r.elec_mode === 'state' || r.elec_mode === 'included'
  ).length;

  const waterPerPersonPrices = qualifying
    .filter(
      (r) => r.water_mode === 'per_person' && typeof r.water_price === 'number' && r.water_price > 0
    )
    .map((r) => r.water_price as number);
  const waterPerM3Prices = qualifying
    .filter((r) => r.water_mode === 'per_m3' && typeof r.water_price === 'number' && r.water_price > 0)
    .map((r) => r.water_price as number);

  const parkingRows = qualifying.filter(
    (r) =>
      r.parking_mode === 'free' ||
      (r.parking_mode === 'paid' && typeof r.parking_price === 'number' && r.parking_price > 0)
  );
  const parkingValues = parkingRows.map((r) =>
    r.parking_mode === 'free' ? 0 : (r.parking_price ?? 0)
  );
  const parkingFreeCount = parkingRows.filter((r) => r.parking_mode === 'free').length;

  const wifiRows = qualifying.filter(
    (r) =>
      r.wifi_mode === 'free' ||
      (r.wifi_mode === 'paid' && typeof r.wifi_price === 'number' && r.wifi_price > 0)
  );
  const wifiValues = wifiRows.map((r) =>
    r.wifi_mode === 'free' ? 0 : (r.wifi_price ?? 0)
  );
  const wifiFreeCount = wifiRows.filter((r) => r.wifi_mode === 'free').length;

  const furnishedCount = qualifying.filter((r) => r.furniture !== 'none').length;
  const depositMonthsList = qualifying
    .map((r) => r.deposit_months)
    .filter((d): d is number => typeof d === 'number' && Number.isInteger(d) && d > 0);

  return {
    areaId: area.id,
    areaSlug: area.slug,
    areaName: area.name,
    count,
    hasEnoughData: true,
    minPrice,
    medianPrice,
    maxPrice,
    elecMedianPerKwh: median(elecPerKwhPrices),
    elecPerKwhCount: elecPerKwhPrices.length,
    elecStateOrIncludedCount,
    elecStateOrIncludedShare:
      elecWithMode.length > 0 ? elecStateOrIncludedCount / elecWithMode.length : null,
    waterMedianPerPerson: median(waterPerPersonPrices),
    waterPerPersonCount: waterPerPersonPrices.length,
    waterMedianPerM3: median(waterPerM3Prices),
    waterPerM3Count: waterPerM3Prices.length,
    parkingMedian: median(parkingValues),
    parkingFreeCount,
    parkingFreeShare: parkingRows.length > 0 ? parkingFreeCount / parkingRows.length : null,
    wifiMedian: median(wifiValues),
    wifiFreeCount,
    wifiFreeShare: wifiRows.length > 0 ? wifiFreeCount / wifiRows.length : null,
    furnishedCount,
    furnishedShare: count > 0 ? furnishedCount / count : null,
    typicalDepositMonths:
      depositMonthsList.length >= MIN_INSIGHTS_LISTINGS ? mode(depositMonthsList) : null,
    latestUpdatedAt,
    latestUpdatedLabel,
  };
}

export function computeHcmDistrictSummary(
  rows: PriceInsightListingRow[],
  areas: Array<{ id: string; slug: string; name: string }>
): HcmDistrictSummaryRow[] {
  const byArea = new Map<string, PriceInsightListingRow[]>();
  for (const row of rows) {
    if (!isQualifyingRow(row)) continue;
    const list = byArea.get(row.area_id) ?? [];
    list.push(row);
    byArea.set(row.area_id, list);
  }

  const result: HcmDistrictSummaryRow[] = [];
  for (const area of areas) {
    const areaRows = byArea.get(area.id);
    if (!areaRows || areaRows.length === 0) continue;
    const insights = computeDistrictPriceInsights(areaRows, area);
    result.push({
      areaId: area.id,
      areaSlug: area.slug,
      areaName: area.name,
      count: insights.count,
      hasEnoughData: insights.hasEnoughData,
      minPrice: insights.minPrice,
      medianPrice: insights.medianPrice,
      maxPrice: insights.maxPrice,
      latestUpdatedLabel: insights.latestUpdatedLabel,
    });
  }

  result.sort((a, b) => b.count - a.count || a.areaName.localeCompare(b.areaName, 'vi'));
  return result;
}
