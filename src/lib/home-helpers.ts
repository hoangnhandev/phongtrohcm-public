import { toCanonicalAreaSlug } from './collections';
import { buildCostDisplayLines } from './costs';
import { formatIctDMY, normalizeTimestampMs as normalizeTsMs } from './date-ict';
import { calculateMonthlyEstimate } from './monthly-estimate';
import { toSlug } from './slug';

export interface ListingCostsSummary {
  elec_mode: string;
  elec_price: number;
  water_mode: string;
  water_price: number;
  parking_mode: string;
  parking_price: number;
  wifi_mode: string;
  wifi_price: number;
  trash_mode: string;
  trash_price: number;
  service_mode?: string;
  service_price?: number | null;
  other_fees_json?: string | null;
}

export interface FormattedCardCosts {
  elec: string;
  water: string;
  parking: string;
  wifi: string;
  trash: string;
}

export interface SearchAreaOption {
  slug: string;
  name: string;
}

export interface SearchSchoolOption {
  slug: string;
  name: string;
  short_name: string;
}

export const PRICE_RANGE_OPTIONS = [
  { value: '', label: 'Mọi mức giá' },
  { value: 'duoi-3', label: 'Dưới 3 triệu' },
  { value: '3-5', label: '3–5 triệu' },
  { value: '5-7', label: '5–7 triệu' },
  { value: 'tren-7', label: 'Trên 7 triệu' },
] as const;

export const DESKTOP_DEFAULT_PRICE_RANGE = '3-5';

export const MOBILE_AREA_CHIP_SLUGS = [
  'binh-thanh',
  'go-vap',
  'quan-10',
  'phu-nhuan',
  'tan-binh',
  'thu-duc',
] as const;

export function abbreviateWardName(wardName: string): string {
  const trimmed = wardName.trim();
  if (/^Phường\s+/i.test(trimmed)) {
    return trimmed.replace(/^Phường\s+/i, 'P. ');
  }
  if (/^Xã\s+/i.test(trimmed)) {
    return trimmed.replace(/^Xã\s+/i, 'X. ');
  }
  if (/^Thị\s+trấn\s+/i.test(trimmed)) {
    return trimmed.replace(/^Thị\s+trấn\s+/i, 'TT. ');
  }
  return trimmed;
}

export function formatPriceCard(priceMonth: number): string {
  if (priceMonth % 10_000 !== 0) {
    return `${priceMonth.toLocaleString('vi-VN')}đ`;
  }
  const trieu = priceMonth / 1_000_000;
  const formatted = Number.isInteger(trieu)
    ? String(trieu)
    : trieu.toFixed(2).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
  return `${formatted} triệu`;
}

export function formatPriceShort(priceMonth: number): string {
  if (priceMonth % 10_000 !== 0) {
    return `${priceMonth.toLocaleString('vi-VN')}đ`;
  }
  const trieu = priceMonth / 1_000_000;
  const formatted = Number.isInteger(trieu)
    ? String(trieu)
    : trieu.toFixed(2).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
  return `${formatted}tr`;
}

export function formatK(amount: number): string {
  if (amount <= 0) return 'Hỏi chủ nhà';
  if (amount >= 1000 && amount % 1000 === 0) {
    return `${amount / 1000}k`;
  }
  return `${amount.toLocaleString('vi-VN')}đ`;
}

export function formatCardCosts(costs: ListingCostsSummary): FormattedCardCosts {
  const lines = buildCostDisplayLines({
    ...costs,
    service_mode: costs.service_mode ?? 'unknown',
    service_price: costs.service_price ?? null,
    other_fees_json: costs.other_fees_json ?? '[]',
  });
  const byKey = new Map(lines.map((l) => [l.key, l.valueText]));
  return {
    elec: byKey.get('elec') ?? 'Hỏi chủ nhà',
    water: byKey.get('water') ?? 'Hỏi chủ nhà',
    parking: byKey.get('parking') ?? 'Hỏi chủ nhà',
    wifi: byKey.get('wifi') ?? 'Hỏi chủ nhà',
    trash: byKey.get('trash') ?? 'Hỏi chủ nhà',
  };
}

export function estimateMonthlyTrieu(priceMonth: number, costs: ListingCostsSummary | null): string {
  if (!costs) return formatPriceCard(priceMonth);
  const est = calculateMonthlyEstimate(priceMonth, costs);
  return formatPriceCard(Math.round(est.total / 100_000) * 100_000);
}

export function normalizeTimestampMs(ts: number): number {
  return normalizeTsMs(ts);
}

export function formatCaptureDate(capturedAt: number | null | undefined): string | null {
  return formatIctDMY(capturedAt);
}

export function formatPhotoDateLabel(
  source: 'exif' | 'manual' | 'admin' | null | undefined,
  dateStr: string,
  compact = false
): string {
  if (source === 'admin') {
    return compact ? `Cập nhật ${dateStr}` : `Cập nhật ngày ${dateStr}`;
  }
  return compact ? `Chụp ${dateStr}` : `Chụp ngày ${dateStr}`;
}

export function formatDistanceKm(km: number): string {
  return `${km.toFixed(1).replace('.', ',')} km`;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function areaCollectionHref(areaSlug: string, query?: Record<string, string>): string {
  const base = `/phong-tro/${toCanonicalAreaSlug(areaSlug)}`;
  if (!query) return base;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v) sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `${base}?${qs}` : base;
}

export function schoolCollectionHref(schoolSlug: string, query?: Record<string, string>): string {
  const base = `/phong-tro/gan-${schoolSlug}`;
  if (!query) return base;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v) sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `${base}?${qs}` : base;
}

export function buildHomeSearchUrl(params: {
  mode: 'area' | 'school';
  query?: string;
  priceRange?: string;
  areas?: SearchAreaOption[];
  schools?: SearchSchoolOption[];
}): string {
  const q = (params.query ?? '').trim();
  const normalized = toSlug(q);
  const price = (params.priceRange ?? '').trim();
  const qs = new URLSearchParams();
  if (price) qs.set('gia', price);

  if (q && params.mode === 'school' && params.schools?.length) {
    const matchedSchool = params.schools.find(
      (s) =>
        s.slug === normalized ||
        toSlug(s.short_name) === normalized ||
        toSlug(s.name).includes(normalized) ||
        normalized.includes(toSlug(s.short_name))
    );
    if (matchedSchool) {
      const suffix = qs.toString();
      return suffix
        ? `/phong-tro/gan-${matchedSchool.slug}?${suffix}`
        : `/phong-tro/gan-${matchedSchool.slug}`;
    }
  }

  if (q && params.areas?.length) {
    const matchedArea = params.areas.find(
      (a) =>
        a.slug === normalized ||
        toSlug(a.name) === normalized ||
        normalized.includes(a.slug) ||
        toSlug(a.name).includes(normalized)
    );
    if (matchedArea) {
      const suffix = qs.toString();
      const canonicalArea = toCanonicalAreaSlug(matchedArea.slug);
      return suffix ? `/phong-tro/${canonicalArea}?${suffix}` : `/phong-tro/${canonicalArea}`;
    }
  }

  if (q && params.mode === 'area' && params.schools?.length) {
    const matchedSchool = params.schools.find(
      (s) =>
        s.slug === normalized ||
        toSlug(s.short_name) === normalized ||
        toSlug(s.name).includes(normalized)
    );
    if (matchedSchool) {
      const suffix = qs.toString();
      return suffix
        ? `/phong-tro/gan-${matchedSchool.slug}?${suffix}`
        : `/phong-tro/gan-${matchedSchool.slug}`;
    }
  }

  if (q) qs.set('q', q);
  if (params.mode === 'school') qs.set('che-do', 'gan-truong');
  const suffix = qs.toString();
  return suffix ? `/phong-tro?${suffix}` : '/phong-tro';
}
