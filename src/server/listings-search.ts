import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { getAreaStats, type AreaStatsSummary } from '@/db/area-stats';
import type { Database } from '@/db/index';
import {
  areas,
  landlordProfiles,
  listings,
  partners,
  photos,
  schools,
  wards,
} from '@/db/schema';

export const LISTING_TYPES = [
  'phong-tro',
  'chung-cu-mini',
  'o-ghep',
  'nha-nguyen-can',
  'ky-tuc-xa',
] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

export const FURNITURE_VALUES = ['none', 'basic', 'full'] as const;
export type FurnitureValue = (typeof FURNITURE_VALUES)[number];

export const SORT_VALUES = ['moi', 'gia-tang', 'gia-giam', 'gan-truong'] as const;
export type SortValue = (typeof SORT_VALUES)[number];

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 20;
export const SCHOOL_RADIUS_KM = 3;

export interface SearchListingsParams {
  area?: string;
  ward?: string;
  school?: string;
  type?: ListingType;
  price_min?: number;
  price_max?: number;
  area_m2_min?: number;
  area_m2_max?: number;
  furniture?: FurnitureValue;
  verified?: boolean;
  managed?: boolean;
  sort: SortValue;
  cursor?: string;
  limit: number;
}

export interface SearchListingItem {
  id: string;
  public_id: string;
  slug: string;
  owner_kind: 'partner' | 'self';
  type: ListingType;
  title: string;
  price_month: number;
  area_m2: number;
  furniture: FurnitureValue;
  max_occupants: number;
  ward_id: string;
  ward_name: string;
  ward_slug: string;
  area_id: string;
  area_name: string;
  area_slug: string;
  street: string;
  public_lat: number;
  public_lng: number;
  is_managed: boolean;
  is_verified: boolean;
  is_demo: boolean;
  published_at: number | null;
  cover_key: string | null;
  cover_alt: string | null;
  cover_source: 'exif' | 'manual' | 'admin' | null;
  partner_name: string | null;
  partner_slug: string | null;
  distance_km?: number;
}

export interface SearchListingsResponse {
  items: SearchListingItem[];
  total: number;
  next_cursor: string | null;
  stats: AreaStatsSummary | null;
}

export class SearchValidationError extends Error {
  readonly code: string;
  readonly message_vi: string;

  constructor(code: string, message_vi: string) {
    super(message_vi);
    this.code = code;
    this.message_vi = message_vi;
  }
}

interface CursorPayload {
  s: SortValue;
  id: string;
  p?: number; // published_at for 'moi'
  v?: number; // price_month for 'gia-tang' / 'gia-giam'
  d?: number; // distance_km for 'gan-truong'
}

export function encodeCursor(payload: CursorPayload): string {
  const json = JSON.stringify(payload);
  // Cloudflare Workers + Node compatible base64url
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeCursor(raw: string, expectedSort: SortValue): CursorPayload {
  try {
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<CursorPayload>;
    if (!parsed || parsed.s !== expectedSort || typeof parsed.id !== 'string' || !parsed.id) {
      throw new Error('mismatch');
    }
    if (expectedSort === 'moi' && typeof parsed.p !== 'number') {
      throw new Error('missing p');
    }
    if ((expectedSort === 'gia-tang' || expectedSort === 'gia-giam') && typeof parsed.v !== 'number') {
      throw new Error('missing v');
    }
    if (expectedSort === 'gan-truong' && typeof parsed.d !== 'number') {
      throw new Error('missing d');
    }
    return parsed as CursorPayload;
  } catch {
    throw new SearchValidationError('INVALID_CURSOR', 'Cursor phân trang không hợp lệ.');
  }
}

/**
 * Great-circle distance in kilometers using the Haversine formula.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function parseBoolParam(raw: string | undefined): boolean | undefined {
  if (raw === undefined || raw === '') return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true') return true;
  if (normalized === '0' || normalized === 'false') return false;
  throw new SearchValidationError(
    'INVALID_BOOLEAN',
    'Tham số boolean chỉ chấp nhận 1, 0, true hoặc false.'
  );
}

function parseNonNegInt(raw: string | undefined, paramName: string): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  if (!/^\d+$/.test(raw.trim())) {
    throw new SearchValidationError(
      'INVALID_NUMBER',
      `Tham số ${paramName} phải là số nguyên không âm.`
    );
  }
  const n = Number(raw.trim());
  if (!Number.isSafeInteger(n)) {
    throw new SearchValidationError('INVALID_NUMBER', `Tham số ${paramName} không hợp lệ.`);
  }
  return n;
}

function parseNonNegNumber(raw: string | undefined, paramName: string): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || n < 0) {
    throw new SearchValidationError(
      'INVALID_NUMBER',
      `Tham số ${paramName} phải là số không âm.`
    );
  }
  return n;
}

function parseGiaAlias(raw: string): { price_min?: number; price_max?: number } {
  const val = raw.trim().toLowerCase();
  if (val === 'duoi-3' || val === 'duoi-3-trieu') {
    return { price_max: 2_999_999 };
  }
  if (val === '3-5' || val === '3-5-trieu') {
    return { price_min: 3_000_000, price_max: 5_000_000 };
  }
  if (val === '5-7' || val === '5-7-trieu') {
    return { price_min: 5_000_000, price_max: 7_000_000 };
  }
  if (val === 'tren-7' || val === 'tren-7-trieu') {
    return { price_min: 7_000_001 };
  }
  const match = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(val);
  if (match) {
    const minM = Number(match[1]);
    const maxM = Number(match[2]);
    if (Number.isFinite(minM) && Number.isFinite(maxM) && minM >= 0 && maxM >= minM) {
      return {
        price_min: Math.round(minM * 1_000_000),
        price_max: Math.round(maxM * 1_000_000),
      };
    }
  }
  throw new SearchValidationError(
    'INVALID_PRICE_RANGE',
    'Tham số gia không hợp lệ (ví dụ: duoi-3, 3-5, 5-7, tren-7).'
  );
}

export function parseSearchParams(
  query: Record<string, string | undefined>
): SearchListingsParams {
  const area = query.area?.trim() || undefined;
  const ward = query.ward?.trim() || undefined;
  const school = query.school?.trim() || undefined;

  let type: ListingType | undefined;
  if (query.type && query.type.trim() !== '') {
    const t = query.type.trim();
    if (!(LISTING_TYPES as readonly string[]).includes(t)) {
      throw new SearchValidationError('INVALID_TYPE', 'Loại phòng không hợp lệ.');
    }
    type = t as ListingType;
  }

  let furniture: FurnitureValue | undefined;
  if (query.furniture && query.furniture.trim() !== '') {
    const f = query.furniture.trim();
    if (!(FURNITURE_VALUES as readonly string[]).includes(f)) {
      throw new SearchValidationError(
        'INVALID_FURNITURE',
        'Tình trạng nội thất phải là none, basic hoặc full.'
      );
    }
    furniture = f as FurnitureValue;
  }

  let price_min = parseNonNegInt(query.price_min, 'price_min');
  let price_max = parseNonNegInt(query.price_max, 'price_max');

  if (query.gia && query.gia.trim() !== '') {
    const giaRange = parseGiaAlias(query.gia);
    if (price_min === undefined) price_min = giaRange.price_min;
    if (price_max === undefined) price_max = giaRange.price_max;
  }

  if (price_min !== undefined && price_max !== undefined && price_min > price_max) {
    throw new SearchValidationError(
      'INVALID_PRICE_RANGE',
      'Giá tối thiểu không được lớn hơn giá tối đa.'
    );
  }

  const area_m2_min = parseNonNegNumber(query.area_m2_min, 'area_m2_min');
  const area_m2_max = parseNonNegNumber(query.area_m2_max, 'area_m2_max');
  // T37: verified filter removed; legacy verified=1 is ignored.
  const verified = false;
  const managed = parseBoolParam(query.managed);

  let sort: SortValue = 'moi';
  if (query.sort && query.sort.trim() !== '') {
    const s = query.sort.trim();
    if (!(SORT_VALUES as readonly string[]).includes(s)) {
      throw new SearchValidationError(
        'INVALID_SORT',
        'Kiểu sắp xếp phải là moi, gia-tang, gia-giam hoặc gan-truong.'
      );
    }
    sort = s as SortValue;
  }

  if (sort === 'gan-truong' && !school) {
    throw new SearchValidationError(
      'SCHOOL_REQUIRED',
      'Sắp xếp gần trường (gan-truong) yêu cầu tham số school.'
    );
  }

  let limit = DEFAULT_PAGE_SIZE;
  if (query.limit && query.limit.trim() !== '') {
    const parsedLimit = parseNonNegInt(query.limit, 'limit');
    if (parsedLimit === undefined || parsedLimit < 1 || parsedLimit > MAX_PAGE_SIZE) {
      throw new SearchValidationError(
        'INVALID_LIMIT',
        `Tham số limit phải nằm trong khoảng 1 đến ${MAX_PAGE_SIZE}.`
      );
    }
    limit = parsedLimit;
  }

  const cursor = query.cursor?.trim() || undefined;
  if (cursor) {
    decodeCursor(cursor, sort);
  }

  return {
    area,
    ward,
    school,
    type,
    price_min,
    price_max,
    area_m2_min,
    area_m2_max,
    furniture,
    verified,
    managed,
    sort,
    cursor,
    limit,
  };
}

async function resolveAreaBySlug(db: Database, slug: string) {
  const normalized = slug.toLowerCase();
  const direct = await db.select().from(areas).where(eq(areas.slug, normalized)).get();
  if (direct) return direct;

  // Support aliases like `quan-binh-thanh` -> `binh-thanh`, `huyen-binh-chanh` -> `binh-chanh`
  const stripped = normalized.replace(/^(quan|huyen|thanh-pho|tp)-/, '');
  if (stripped !== normalized) {
    return (await db.select().from(areas).where(eq(areas.slug, stripped)).get()) ?? null;
  }
  return null;
}

export async function searchListings(
  db: Database,
  params: SearchListingsParams,
  options: { appEnv?: string } = {}
): Promise<SearchListingsResponse> {
  const isProduction = options.appEnv === 'production';
  const cursorPayload = params.cursor ? decodeCursor(params.cursor, params.sort) : null;

  let resolvedAreaId: string | undefined;
  if (params.area) {
    const areaRow = await resolveAreaBySlug(db, params.area);
    if (!areaRow) {
      return { items: [], total: 0, next_cursor: null, stats: null };
    }
    resolvedAreaId = areaRow.id;
  }

  let resolvedWardId: string | undefined;
  if (params.ward) {
    const wardRow = await db
      .select({ id: wards.id })
      .from(wards)
      .where(eq(wards.slug, params.ward.toLowerCase()))
      .get();
    if (!wardRow) {
      return { items: [], total: 0, next_cursor: null, stats: null };
    }
    resolvedWardId = wardRow.id;
  }

  let resolvedSchool: { id: string; lat: number; lng: number } | undefined;
  if (params.school) {
    const schoolRow = await db
      .select({ id: schools.id, lat: schools.lat, lng: schools.lng })
      .from(schools)
      .where(eq(schools.slug, params.school.toLowerCase()))
      .get();
    if (!schoolRow) {
      const stats = resolvedAreaId ? await getAreaStats(db, resolvedAreaId) : null;
      return { items: [], total: 0, next_cursor: null, stats };
    }
    resolvedSchool = schoolRow;
  }

  const conditions: SQL[] = [eq(listings.status, 'active'), isNull(listings.deleted_at)];

  if (isProduction) {
    conditions.push(eq(listings.is_demo, false));
  }
  if (resolvedAreaId) {
    conditions.push(eq(listings.area_id, resolvedAreaId));
  }
  if (resolvedWardId) {
    conditions.push(eq(listings.ward_id, resolvedWardId));
  }
  if (params.type) {
    conditions.push(eq(listings.type, params.type));
  }
  if (params.price_min !== undefined) {
    conditions.push(gte(listings.price_month, params.price_min));
  }
  if (params.price_max !== undefined) {
    conditions.push(lte(listings.price_month, params.price_max));
  }
  if (params.area_m2_min !== undefined) {
    conditions.push(gte(listings.area_m2, params.area_m2_min));
  }
  if (params.area_m2_max !== undefined) {
    conditions.push(gt(listings.area_m2, 0));
    conditions.push(lte(listings.area_m2, params.area_m2_max));
  }
  if (params.furniture) {
    conditions.push(eq(listings.furniture, params.furniture));
  }
  if (params.managed) {
    conditions.push(eq(listings.is_managed, true));
  }
  if (params.verified) {
    conditions.push(
      or(eq(listings.is_managed, true), eq(landlordProfiles.verified_level, 'owner'))!
    );
  }

  // Bounding-box pre-filter for school 3km radius
  if (resolvedSchool) {
    const latDelta = SCHOOL_RADIUS_KM / 111.0;
    const lngDelta = SCHOOL_RADIUS_KM / (111.0 * Math.cos((resolvedSchool.lat * Math.PI) / 180));
    conditions.push(gte(listings.lat, resolvedSchool.lat - latDelta));
    conditions.push(lte(listings.lat, resolvedSchool.lat + latDelta));
    conditions.push(gte(listings.lng, resolvedSchool.lng - lngDelta));
    conditions.push(lte(listings.lng, resolvedSchool.lng + lngDelta));
  }

  const filterConditions = [...conditions];

  // Apply SQL cursor condition for non-distance sorts
  if (cursorPayload && params.sort === 'moi') {
    const p = cursorPayload.p!;
    conditions.push(
      sql`(COALESCE(${listings.published_at}, 0) < ${p} OR (COALESCE(${listings.published_at}, 0) = ${p} AND ${listings.id} > ${cursorPayload.id}))`
    );
  } else if (cursorPayload && params.sort === 'gia-tang') {
    const v = cursorPayload.v!;
    conditions.push(
      sql`(${listings.price_month} > ${v} OR (${listings.price_month} = ${v} AND ${listings.id} > ${cursorPayload.id}))`
    );
  } else if (cursorPayload && params.sort === 'gia-giam') {
    const v = cursorPayload.v!;
    conditions.push(
      sql`(${listings.price_month} < ${v} OR (${listings.price_month} = ${v} AND ${listings.id} > ${cursorPayload.id}))`
    );
  }

  const orderByClauses =
    params.sort === 'gia-tang'
      ? [asc(listings.price_month), asc(listings.id)]
      : params.sort === 'gia-giam'
        ? [desc(listings.price_month), asc(listings.id)]
        : [desc(sql`COALESCE(${listings.published_at}, 0)`), asc(listings.id)];

  const baseQuery = db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      slug: listings.slug,
      owner_kind: listings.owner_kind,
      type: listings.type,
      title: listings.title,
      price_month: listings.price_month,
      area_m2: listings.area_m2,
      furniture: listings.furniture,
      max_occupants: listings.max_occupants,
      ward_id: listings.ward_id,
      ward_name: wards.name,
      ward_slug: wards.slug,
      area_id: listings.area_id,
      area_name: areas.name,
      area_slug: areas.slug,
      street: listings.street,
      lat: listings.lat,
      lng: listings.lng,
      public_lat: listings.public_lat,
      public_lng: listings.public_lng,
      is_managed: listings.is_managed,
      is_demo: listings.is_demo,
      published_at: listings.published_at,
      partner_name: partners.display_name,
      partner_slug: partners.slug,
      landlord_verified_level: landlordProfiles.verified_level,
    })
    .from(listings)
    .innerJoin(wards, eq(listings.ward_id, wards.id))
    .innerJoin(areas, eq(listings.area_id, areas.id))
    .leftJoin(partners, eq(listings.partner_id, partners.id))
    .leftJoin(landlordProfiles, eq(listings.landlord_id, landlordProfiles.user_id))
    .where(and(...conditions));

  // If school filter is active, fetch candidates within the 3km bounding box,
  // apply exact Haversine <= 3km, and paginate in memory (bounding box keeps set small).
  const rawRows = resolvedSchool
    ? await baseQuery.orderBy(...orderByClauses).all()
    : await baseQuery
        .orderBy(...orderByClauses)
        .limit(params.limit + 1)
        .all();

  let filteredRows = rawRows.map((r) => {
    const distance_km = resolvedSchool
      ? Math.round(haversineKm(resolvedSchool.lat, resolvedSchool.lng, r.lat, r.lng) * 1000) / 1000
      : undefined;
    return { ...r, distance_km };
  });

  if (resolvedSchool) {
    filteredRows = filteredRows.filter(
      (r) => r.distance_km !== undefined && r.distance_km <= SCHOOL_RADIUS_KM
    );

    if (params.sort === 'gan-truong') {
      filteredRows.sort((a, b) => {
        const diff = (a.distance_km ?? 0) - (b.distance_km ?? 0);
        if (diff !== 0) return diff;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
      if (cursorPayload) {
        const d = cursorPayload.d!;
        filteredRows = filteredRows.filter((r) => {
          const dist = r.distance_km ?? 0;
          return dist > d || (dist === d && r.id > cursorPayload.id);
        });
      }
    }
  }

  const hasMore = filteredRows.length > params.limit;
  const pageRows = hasMore ? filteredRows.slice(0, params.limit) : filteredRows;

  // Fetch cover photos only for the returned page
  const coverMap = new Map<
    string,
    { r2_key_base: string; alt: string | null; captured_at_source: 'exif' | 'manual' | 'admin' }
  >();
  if (pageRows.length > 0) {
    const ids = pageRows.map((r) => r.id);
    const covers = await db
      .select({
        listing_id: photos.listing_id,
        r2_key_base: photos.r2_key_base,
        alt: photos.alt,
        captured_at_source: photos.captured_at_source,
      })
      .from(photos)
      .where(and(inArray(photos.listing_id, ids), eq(photos.is_cover, true)))
      .all();
    for (const c of covers) {
      coverMap.set(c.listing_id, c);
    }
  }

  const items: SearchListingItem[] = pageRows.map((r) => {
    const cover = coverMap.get(r.id);
    const item: SearchListingItem = {
      id: r.id,
      public_id: r.public_id,
      slug: r.slug,
      owner_kind: r.owner_kind,
      type: r.type,
      title: r.title,
      price_month: r.price_month,
      area_m2: r.area_m2,
      furniture: r.furniture,
      max_occupants: r.max_occupants,
      ward_id: r.ward_id,
      ward_name: r.ward_name,
      ward_slug: r.ward_slug,
      area_id: r.area_id,
      area_name: r.area_name,
      area_slug: r.area_slug,
      street: r.street,
      public_lat: r.public_lat,
      public_lng: r.public_lng,
      is_managed: r.is_managed,
      is_verified: false,
      is_demo: r.is_demo,
      published_at: r.published_at,
      cover_key: cover?.r2_key_base ?? null,
      cover_alt: cover?.alt ?? null,
      cover_source: cover?.captured_at_source ?? null,
      partner_name: r.partner_name,
      partner_slug: r.partner_slug,
    };
    if (r.distance_km !== undefined) {
      item.distance_km = r.distance_km;
    }
    return item;
  });

  let next_cursor: string | null = null;
  if (hasMore && pageRows.length > 0) {
    const last = pageRows[pageRows.length - 1]!;
    if (params.sort === 'moi') {
      next_cursor = encodeCursor({ s: 'moi', p: last.published_at ?? 0, id: last.id });
    } else if (params.sort === 'gia-tang' || params.sort === 'gia-giam') {
      next_cursor = encodeCursor({ s: params.sort, v: last.price_month, id: last.id });
    } else if (params.sort === 'gan-truong') {
      next_cursor = encodeCursor({ s: 'gan-truong', d: last.distance_km ?? 0, id: last.id });
    }
  }

  let total: number;
  if (resolvedSchool) {
    total = filteredRows.length;
  } else if (!cursorPayload && !hasMore) {
    total = filteredRows.length;
  } else {
    const countRow = await db
      .select({ count: sql<number>`count(*)`.as('count') })
      .from(listings)
      .leftJoin(landlordProfiles, eq(listings.landlord_id, landlordProfiles.user_id))
      .where(and(...filterConditions))
      .get();
    total = Number(countRow?.count ?? filteredRows.length);
  }

  const stats = resolvedAreaId ? await getAreaStats(db, resolvedAreaId) : null;

  return {
    items,
    total,
    next_cursor,
    stats,
  };
}
