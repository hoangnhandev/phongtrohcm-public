import type { Database } from '@/db';
import { areas, schools, wardArea, wards } from '@/db/schema';
import { haversineKm, parseAddressInput } from '@/lib/geo-location';

export interface AddressSuggestion {
  label: string;
  sublabel: string;
  street: string;
  house_number: string | null;
  ward_id: string;
  ward_name: string;
  area_id: string;
  area_name: string;
  lat: number;
  lng: number;
  source: 'local' | 'nominatim';
}

export interface AddressSearchResult {
  items: AddressSuggestion[];
  source: 'local' | 'nominatim' | 'cache' | 'throttled';
  throttled: boolean;
}

interface LocalStreetSeed {
  street: string;
  wardSlug: string;
  areaSlug: string;
  lat: number;
  lng: number;
}

const LOCAL_HCMC_STREETS: readonly LocalStreetSeed[] = [
  { street: 'Ung Văn Khiêm', wardSlug: 'phuong-thanh-my-tay', areaSlug: 'quan-binh-thanh', lat: 10.8037, lng: 106.7163 },
  { street: 'Ung Văn Khiêm', wardSlug: 'phuong-binh-thanh', areaSlug: 'quan-binh-thanh', lat: 10.8051, lng: 106.7124 },
  { street: 'Điện Biên Phủ', wardSlug: 'phuong-thanh-my-tay', areaSlug: 'quan-binh-thanh', lat: 10.8012, lng: 106.7145 },
  { street: 'Xô Viết Nghệ Tĩnh', wardSlug: 'phuong-binh-thanh', areaSlug: 'quan-binh-thanh', lat: 10.8032, lng: 106.7112 },
  { street: 'Nguyễn Gia Trí', wardSlug: 'phuong-thanh-my-tay', areaSlug: 'quan-binh-thanh', lat: 10.8024, lng: 106.7168 },
  { street: 'Phan Đăng Lưu', wardSlug: 'phuong-gia-dinh', areaSlug: 'quan-binh-thanh', lat: 10.8019, lng: 106.6948 },
  { street: 'Phan Xích Long', wardSlug: 'phuong-cau-kieu', areaSlug: 'quan-phu-nhuan', lat: 10.7995, lng: 106.6889 },
  { street: 'Lê Văn Sỹ', wardSlug: 'phuong-nhieu-loc', areaSlug: 'quan-3', lat: 10.7888, lng: 106.6782 },
  { street: 'Cách Mạng Tháng 8', wardSlug: 'phuong-hoa-hung', areaSlug: 'quan-10', lat: 10.7782, lng: 106.6716 },
  { street: 'Sư Vạn Hạnh', wardSlug: 'phuong-hoa-hung', areaSlug: 'quan-10', lat: 10.7745, lng: 106.6677 },
  { street: 'Võ Văn Ngân', wardSlug: 'phuong-thu-duc', areaSlug: 'tp-thu-duc', lat: 10.8504, lng: 106.7652 },
  { street: 'Kha Vạn Cân', wardSlug: 'phuong-linh-xuan', areaSlug: 'tp-thu-duc', lat: 10.8698, lng: 106.7641 },
  { street: 'Nguyễn Hữu Thọ', wardSlug: 'phuong-tan-hung', areaSlug: 'quan-7', lat: 10.7379, lng: 106.7018 },
  { street: 'Lê Văn Lương', wardSlug: 'phuong-tan-hung', areaSlug: 'quan-7', lat: 10.7426, lng: 106.7042 },
  { street: 'Quang Trung', wardSlug: 'phuong-go-vap', areaSlug: 'quan-go-vap', lat: 10.8316, lng: 106.6669 },
  { street: 'Cộng Hòa', wardSlug: 'phuong-tan-binh', areaSlug: 'quan-tan-binh', lat: 10.8017, lng: 106.6479 },
];

export function normalizeViSearch(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface NominatimController {
  lastRequestAt: number;
  cache: Map<string, { expiresAt: number; items: AddressSuggestion[] }>;
}

const DEFAULT_NOMINATIM_STATE: NominatimController = {
  lastRequestAt: 0,
  cache: new Map(),
};

const NOMINATIM_MIN_INTERVAL_MS = 1000;
const NOMINATIM_CACHE_TTL_MS = 10 * 60 * 1000;
const NOMINATIM_USER_AGENT = 'phongtrohcm.com/1.0 (https://phongtrohcm.com)';

export function resetNominatimState(state: NominatimController = DEFAULT_NOMINATIM_STATE): void {
  state.lastRequestAt = 0;
  state.cache.clear();
}

export interface SearchAddressOptions {
  nowMs?: () => number;
  fetchFn?: typeof fetch;
  nominatimState?: NominatimController;
  allowNominatim?: boolean;
  limit?: number;
}

interface NominatimRawItem {
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: {
    road?: string;
    house_number?: string;
    suburb?: string;
    quarter?: string;
  };
}

function formatWardSublabel(wardName: string, areaName: string): string {
  const wardShort = wardName.replace(/^Phường\s+/i, '').trim();
  const areaShort = /^Quận\s+\d+$/i.test(areaName.trim())
    ? areaName.trim()
    : areaName.replace(/^(Quận|Huyện|TP\.)\s+/i, '').trim();
  return `P. ${wardShort} (${areaShort} cũ), TP.HCM`;
}

export async function searchAddresses(
  db: Database,
  rawQuery: string,
  options?: SearchAddressOptions
): Promise<AddressSearchResult> {
  const query = rawQuery.trim();
  const limit = options?.limit ?? 6;
  if (query.length < 2) {
    return { items: [], source: 'local', throttled: false };
  }

  const [wardRows, areaRows, wardAreaRows, schoolRows] = await Promise.all([
    db.select().from(wards),
    db.select().from(areas),
    db.select().from(wardArea),
    db.select().from(schools),
  ]);

  const wardBySlug = new Map(wardRows.map((w) => [w.slug, w]));
  const areaById = new Map(areaRows.map((a) => [a.id, a]));
  const areaBySlug = new Map(areaRows.map((a) => [a.slug, a]));

  const areaForWardId = new Map<string, typeof areaRows[number]>();
  for (const link of wardAreaRows) {
    if (!areaForWardId.has(link.ward_id)) {
      const a = areaById.get(link.area_id);
      if (a) areaForWardId.set(link.ward_id, a);
    }
  }

  const parsedInput = parseAddressInput(query);
  const normQuery = normalizeViSearch(query);
  const normStreet = normalizeViSearch(parsedInput.street || query);

  const localItems: AddressSuggestion[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (item: AddressSuggestion) => {
    const key = `${normalizeViSearch(item.label)}|${item.ward_id}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    localItems.push(item);
  };

  // 1. Local HCMC street index
  for (const s of LOCAL_HCMC_STREETS) {
    const normSeed = normalizeViSearch(s.street);
    if (!normSeed.includes(normStreet) && !normStreet.includes(normSeed) && !normSeed.includes(normQuery)) {
      continue;
    }
    const ward = wardBySlug.get(s.wardSlug) ?? wardRows[0];
    const area = areaBySlug.get(s.areaSlug) ?? (ward ? areaForWardId.get(ward.id) : undefined) ?? areaRows[0];
    if (!ward || !area) continue;

    const sublabel = formatWardSublabel(ward.name, area.name);

    if (parsedInput.house_number) {
      const hasAlley = /^hẻm\s+/i.test(parsedInput.house_number);
      const label = hasAlley
        ? `${parsedInput.house_number} ${s.street}`
        : `${parsedInput.house_number} ${s.street}`;
      pushUnique({
        label,
        sublabel,
        street: s.street,
        house_number: parsedInput.house_number,
        ward_id: ward.id,
        ward_name: ward.name,
        area_id: area.id,
        area_name: area.name,
        lat: s.lat,
        lng: s.lng,
        source: 'local',
      });
    } else {
      pushUnique({
        label: s.street,
        sublabel,
        street: s.street,
        house_number: null,
        ward_id: ward.id,
        ward_name: ward.name,
        area_id: area.id,
        area_name: area.name,
        lat: s.lat,
        lng: s.lng,
        source: 'local',
      });
    }
  }

  // 2. Match wards in DB
  for (const ward of wardRows) {
    if (localItems.length >= limit) break;
    const normWard = normalizeViSearch(ward.name);
    if (normWard.includes(normQuery) || normQuery.includes(normWard)) {
      const area = areaForWardId.get(ward.id) ?? areaRows[0];
      if (!area) continue;
      const areaShort = area.name.replace(/^(Quận|Huyện|TP\.)\s+/i, '');
      pushUnique({
        label: `Phường ${ward.name}`,
        sublabel: `${areaShort} cũ, TP.HCM`,
        street: parsedInput.street || `Phường ${ward.name}`,
        house_number: parsedInput.house_number,
        ward_id: ward.id,
        ward_name: ward.name,
        area_id: area.id,
        area_name: area.name,
        lat: ward.centroid_lat,
        lng: ward.centroid_lng,
        source: 'local',
      });
    }
  }

  // 3. Match schools in DB
  for (const school of schoolRows) {
    if (localItems.length >= limit) break;
    const normSchool = normalizeViSearch(`${school.name} ${school.short_name}`);
    if (normSchool.includes(normQuery)) {
      const nearestWard = findNearestWard(school.lat, school.lng, wardRows);
      const area = areaById.get(school.area_id) ?? (nearestWard ? areaForWardId.get(nearestWard.id) : undefined) ?? areaRows[0];
      if (!nearestWard || !area) continue;
      const sublabel = formatWardSublabel(nearestWard.name, area.name);
      pushUnique({
        label: `Gần ${school.short_name}`,
        sublabel,
        street: `Khu vực ${school.short_name}`,
        house_number: null,
        ward_id: nearestWard.id,
        ward_name: nearestWard.name,
        area_id: area.id,
        area_name: area.name,
        lat: school.lat,
        lng: school.lng,
        source: 'local',
      });
    }
  }

  if (localItems.length >= 2 || query.length < 3 || options?.allowNominatim === false) {
    return { items: localItems.slice(0, limit), source: 'local', throttled: false };
  }

  // 4. Nominatim fallback (cached + ≤ 1 req/s throttle)
  const state = options?.nominatimState ?? DEFAULT_NOMINATIM_STATE;
  const nowMs = options?.nowMs ? options.nowMs() : Date.now();
  const cacheKey = normQuery;

  const cached = state.cache.get(cacheKey);
  if (cached && cached.expiresAt > nowMs) {
    return {
      items: mergeUnique(localItems, cached.items, limit),
      source: 'cache',
      throttled: false,
    };
  }

  if (state.lastRequestAt > 0 && nowMs - state.lastRequestAt < NOMINATIM_MIN_INTERVAL_MS) {
    return {
      items: localItems.slice(0, limit),
      source: 'throttled',
      throttled: true,
    };
  }

  state.lastRequestAt = nowMs;

  const fetchFn = options?.fetchFn ?? fetch;
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', `${query}, Ho Chi Minh City, Vietnam`);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('countrycodes', 'vn');
    url.searchParams.set('viewbox', '106.35,11.16,107.02,10.38');
    url.searchParams.set('bounded', '1');
    url.searchParams.set('limit', '4');

    const res = await fetchFn(url.toString(), {
      headers: {
        'User-Agent': NOMINATIM_USER_AGENT,
        'Accept-Language': 'vi',
      },
    });
    if (!res.ok) {
      return { items: localItems.slice(0, limit), source: 'local', throttled: false };
    }

    const rawList = (await res.json()) as NominatimRawItem[];
    const nomItems: AddressSuggestion[] = [];

    for (const item of rawList) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const nearestWard = findNearestWard(lat, lng, wardRows);
      if (!nearestWard) continue;
      const area = areaForWardId.get(nearestWard.id) ?? areaRows[0];
      if (!area) continue;

      const road = item.address?.road?.trim() || parsedInput.street || query;
      const houseNumber = item.address?.house_number?.trim() || parsedInput.house_number || null;
      const label = houseNumber ? `${houseNumber} ${road}` : road;
      nomItems.push({
        label,
        sublabel: formatWardSublabel(nearestWard.name, area.name),
        street: road,
        house_number: houseNumber,
        ward_id: nearestWard.id,
        ward_name: nearestWard.name,
        area_id: area.id,
        area_name: area.name,
        lat,
        lng,
        source: 'nominatim',
      });
    }

    state.cache.set(cacheKey, {
      expiresAt: nowMs + NOMINATIM_CACHE_TTL_MS,
      items: nomItems,
    });

    // Keep cache bounded
    if (state.cache.size > 200) {
      const firstKey = state.cache.keys().next().value;
      if (firstKey) state.cache.delete(firstKey);
    }

    return {
      items: mergeUnique(localItems, nomItems, limit),
      source: 'nominatim',
      throttled: false,
    };
  } catch {
    return { items: localItems.slice(0, limit), source: 'local', throttled: false };
  }
}

function findNearestWard<T extends { centroid_lat: number; centroid_lng: number }>(
  lat: number,
  lng: number,
  wardList: readonly T[]
): T | null {
  let best: T | null = null;
  let bestDist = Infinity;
  for (const w of wardList) {
    const d = haversineKm(lat, lng, w.centroid_lat, w.centroid_lng);
    if (d < bestDist) {
      bestDist = d;
      best = w;
    }
  }
  return best;
}

function mergeUnique(
  primary: readonly AddressSuggestion[],
  secondary: readonly AddressSuggestion[],
  limit: number
): AddressSuggestion[] {
  const out: AddressSuggestion[] = [];
  const seen = new Set<string>();
  for (const item of [...primary, ...secondary]) {
    const key = `${normalizeViSearch(item.label)}|${item.ward_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export async function loadWardAreaOptions(db: Database): Promise<{
  wards: Array<{
    id: string;
    slug: string;
    name: string;
    centroid_lat: number;
    centroid_lng: number;
    area_id: string;
    area_name: string;
  }>;
  areas: Array<{ id: string; slug: string; name: string }>;
  schools: Array<{
    id: string;
    slug: string;
    name: string;
    short_name: string;
    lat: number;
    lng: number;
    area_id: string;
  }>;
}> {
  const [wardRows, areaRows, wardAreaRows, schoolRows] = await Promise.all([
    db.select().from(wards),
    db.select().from(areas),
    db.select().from(wardArea),
    db.select().from(schools),
  ]);

  const areaById = new Map(areaRows.map((a) => [a.id, a]));
  const primaryAreaByWard = new Map<string, { id: string; name: string }>();
  for (const link of wardAreaRows) {
    if (!primaryAreaByWard.has(link.ward_id)) {
      const a = areaById.get(link.area_id);
      if (a) primaryAreaByWard.set(link.ward_id, { id: a.id, name: a.name });
    }
  }

  const wardOptions = wardRows
    .map((w) => {
      const area = primaryAreaByWard.get(w.id) ?? areaRows[0];
      return {
        id: w.id,
        slug: w.slug,
        name: w.name,
        centroid_lat: w.centroid_lat,
        centroid_lng: w.centroid_lng,
        area_id: area?.id ?? '',
        area_name: area?.name ?? '',
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  const areaOptions = areaRows
    .map((a) => ({ id: a.id, slug: a.slug, name: a.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  const schoolOptions = schoolRows.map((s) => ({
    id: s.id,
    slug: s.slug,
    name: s.name,
    short_name: s.short_name,
    lat: s.lat,
    lng: s.lng,
    area_id: s.area_id,
  }));

  return {
    wards: wardOptions,
    areas: areaOptions,
    schools: schoolOptions,
  };
}
