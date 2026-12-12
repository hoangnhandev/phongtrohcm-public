import { and, desc, eq, gt, gte, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { getAreaStats, type AreaStatsSummary } from '@/db/area-stats';
import { AREAS_SEED } from '@/db/data/geo-areas';
import { SCHOOLS_SEED } from '@/db/data/geo-schools';
import { WARDS_SEED } from '@/db/data/geo-wards';
import type { Database } from '@/db/index';
import type { HomeAreaCount, PublicListingSummary } from '@/db/public-listings';
import {
  areas,
  landlordProfiles,
  listingCosts,
  listings,
  pageIndexState,
  partners,
  photos,
  schools,
  settings,
  videos,
  wardArea,
  wards,
} from '@/db/schema';
import {
  clampIndexMin,
  DEFAULT_INDEX_MIN,
  type PageIndexRowLike,
} from '@/lib/collections';
import { haversineKm } from '@/lib/home-helpers';
import {
  SCHOOL_RADIUS_KM,
  type FurnitureValue,
  type ListingType,
  type SortValue,
} from '@/server/listings-search';

export interface CollectionAreaRecord {
  id: string;
  slug: string;
  name: string;
  kind: string;
  centroid_lat: number;
  centroid_lng: number;
}

export interface CollectionWardRecord {
  id: string;
  slug: string;
  name: string;
  area_id: string;
  area_slug: string;
  area_name: string;
}

export interface CollectionSchoolRecord {
  id: string;
  slug: string;
  name: string;
  short_name: string;
  lat: number;
  lng: number;
  area_id: string;
  area_slug: string;
  area_name: string;
}

export interface WardWithCount {
  id: string;
  slug: string;
  name: string;
  count: number;
}

export interface CollectionListingItem extends PublicListingSummary {
  public_lat: number;
  public_lng: number;
  distance_km?: number;
}

export interface CollectionQueryFilters {
  areaId?: string;
  wardId?: string;
  school?: { lat: number; lng: number; short_name: string; name: string };
  dbType?: ListingType | null;
  forceEmpty?: boolean;
  priceMin?: number;
  priceMax?: number;
  areaM2Min?: number;
  areaM2Max?: number;
  furniture?: FurnitureValue;
  verified?: boolean;
  sort?: SortValue;
  limit?: number;
}

export async function getAreaBySlug(
  db: Database,
  dbSlug: string
): Promise<CollectionAreaRecord | null> {
  const rows = await db
    .select({
      id: areas.id,
      slug: areas.slug,
      name: areas.name,
      kind: areas.kind,
      centroid_lat: areas.centroid_lat,
      centroid_lng: areas.centroid_lng,
    })
    .from(areas)
    .where(eq(areas.slug, dbSlug))
    .limit(1);
  if (rows[0]) return rows[0];
  const fallback = AREAS_SEED.find((a) => a.slug === dbSlug);
  return fallback ?? null;
}

export async function getWardBySlug(
  db: Database,
  wardSlug: string
): Promise<CollectionWardRecord | null> {
  const rows = await db
    .select({
      id: wards.id,
      slug: wards.slug,
      name: wards.name,
      area_id: wardArea.area_id,
      area_slug: areas.slug,
      area_name: areas.name,
    })
    .from(wards)
    .innerJoin(wardArea, eq(wards.id, wardArea.ward_id))
    .innerJoin(areas, eq(wardArea.area_id, areas.id))
    .where(eq(wards.slug, wardSlug))
    .limit(1);
  if (rows[0]) return rows[0];
  const fallback = WARDS_SEED.find((w) => w.slug === wardSlug);
  if (!fallback) return null;
  const area = AREAS_SEED.find((a) => a.id === fallback.area_ids[0]);
  if (!area) return null;
  return {
    id: fallback.id,
    slug: fallback.slug,
    name: fallback.name,
    area_id: area.id,
    area_slug: area.slug,
    area_name: area.name,
  };
}

export async function getSchoolBySlug(
  db: Database,
  schoolSlug: string
): Promise<CollectionSchoolRecord | null> {
  const rows = await db
    .select({
      id: schools.id,
      slug: schools.slug,
      name: schools.name,
      short_name: schools.short_name,
      lat: schools.lat,
      lng: schools.lng,
      area_id: schools.area_id,
      area_slug: areas.slug,
      area_name: areas.name,
    })
    .from(schools)
    .innerJoin(areas, eq(schools.area_id, areas.id))
    .where(eq(schools.slug, schoolSlug))
    .limit(1);
  if (rows[0]) return rows[0];
  const fallback = SCHOOLS_SEED.find((s) => s.slug === schoolSlug);
  if (!fallback) return null;
  const area = AREAS_SEED.find((a) => a.id === fallback.area_id);
  if (!area) return null;
  return {
    id: fallback.id,
    slug: fallback.slug,
    name: fallback.name,
    short_name: fallback.short_name,
    lat: fallback.lat,
    lng: fallback.lng,
    area_id: area.id,
    area_slug: area.slug,
    area_name: area.name,
  };
}

export async function getPageIndexRow(
  db: Database,
  cleanPath: string
): Promise<PageIndexRowLike | null> {
  const rows = await db
    .select({
      state: pageIndexState.state,
      override: pageIndexState.override,
      real_count: pageIndexState.real_count,
    })
    .from(pageIndexState)
    .where(eq(pageIndexState.path, cleanPath))
    .limit(1);
  return rows[0] ?? null;
}

export async function getIndexMinSetting(db: Database): Promise<number> {
  const rows = await db
    .select({ value_json: settings.value_json })
    .from(settings)
    .where(eq(settings.key, 'INDEX_MIN'))
    .limit(1);
  if (!rows[0]) return DEFAULT_INDEX_MIN;
  try {
    const parsed = JSON.parse(rows[0].value_json) as unknown;
    return clampIndexMin(typeof parsed === 'number' ? parsed : Number(parsed));
  } catch {
    return DEFAULT_INDEX_MIN;
  }
}

export async function getAreaWardsWithCounts(
  db: Database,
  areaId: string
): Promise<WardWithCount[]> {
  const [wardRows, countRows] = await Promise.all([
    db
      .select({ id: wards.id, slug: wards.slug, name: wards.name })
      .from(wards)
      .innerJoin(wardArea, eq(wards.id, wardArea.ward_id))
      .where(eq(wardArea.area_id, areaId)),
    db
      .select({
        ward_id: listings.ward_id,
        count: sql<number>`count(*)`.as('count'),
      })
      .from(listings)
      .where(
        and(
          eq(listings.area_id, areaId),
          eq(listings.status, 'active'),
          isNull(listings.deleted_at)
        )
      )
      .groupBy(listings.ward_id),
  ]);

  const countMap = new Map<string, number>(
    countRows.map((r) => [r.ward_id, Number(r.count) || 0])
  );

  return wardRows
    .map((w) => ({
      id: w.id,
      slug: w.slug,
      name: w.name,
      count: countMap.get(w.id) ?? 0,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
}

export async function getAllAreasWithCounts(db: Database): Promise<HomeAreaCount[]> {
  const [allAreas, countRows] = await Promise.all([
    db.select({ id: areas.id, slug: areas.slug, name: areas.name }).from(areas),
    db
      .select({
        area_id: listings.area_id,
        count: sql<number>`count(*)`.as('count'),
      })
      .from(listings)
      .where(and(eq(listings.status, 'active'), isNull(listings.deleted_at)))
      .groupBy(listings.area_id),
  ]);

  const countMap = new Map<string, number>(
    countRows.map((r) => [r.area_id, Number(r.count) || 0])
  );

  return allAreas
    .map((a) => ({
      id: a.id,
      slug: a.slug,
      name: a.name,
      count: countMap.get(a.id) ?? 0,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
}

export async function getCollectionListings(
  db: Database,
  filters: CollectionQueryFilters
): Promise<{
  items: CollectionListingItem[];
  totalCount: number;
  verifiedCount: number;
  stats: AreaStatsSummary | null;
}> {
  if (filters.forceEmpty) {
    const stats = filters.areaId ? await getAreaStats(db, filters.areaId) : null;
    return { items: [], totalCount: 0, verifiedCount: 0, stats };
  }

  const conditions: SQL[] = [eq(listings.status, 'active'), isNull(listings.deleted_at)];

  if (filters.areaId) {
    conditions.push(eq(listings.area_id, filters.areaId));
  }
  if (filters.wardId) {
    conditions.push(eq(listings.ward_id, filters.wardId));
  }
  if (filters.dbType) {
    conditions.push(eq(listings.type, filters.dbType));
  }
  if (filters.priceMin !== undefined) {
    conditions.push(gte(listings.price_month, filters.priceMin));
  }
  if (filters.priceMax !== undefined) {
    conditions.push(lte(listings.price_month, filters.priceMax));
  }
  if (filters.areaM2Min !== undefined) {
    conditions.push(gte(listings.area_m2, filters.areaM2Min));
  }
  if (filters.areaM2Max !== undefined) {
    conditions.push(gt(listings.area_m2, 0));
    conditions.push(lte(listings.area_m2, filters.areaM2Max));
  }
  if (filters.furniture) {
    conditions.push(eq(listings.furniture, filters.furniture));
  }
  if (filters.verified === true) {
    conditions.push(
      or(
        eq(listings.owner_kind, 'partner'),
        eq(landlordProfiles.verified_level, 'owner')
      )!
    );
  }

  const rawRows = await db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      slug: listings.slug,
      owner_kind: listings.owner_kind,
      title: listings.title,
      type: listings.type,
      furniture: listings.furniture,
      price_month: listings.price_month,
      area_m2: listings.area_m2,
      public_lat: listings.public_lat,
      public_lng: listings.public_lng,
      is_demo: listings.is_demo,
      published_at: listings.published_at,
      ward_name: wards.name,
      area_name: areas.name,
      area_slug: areas.slug,
      partner_name: partners.name,
      partner_display_name: partners.display_name,
      partner_slug: partners.slug,
      verified_level: landlordProfiles.verified_level,
      elec_mode: listingCosts.elec_mode,
      elec_price: listingCosts.elec_price,
      water_mode: listingCosts.water_mode,
      water_price: listingCosts.water_price,
      parking_mode: listingCosts.parking_mode,
      parking_price: listingCosts.parking_price,
      wifi_mode: listingCosts.wifi_mode,
      wifi_price: listingCosts.wifi_price,
      trash_mode: listingCosts.trash_mode,
      trash_price: listingCosts.trash_price,
      service_mode: listingCosts.service_mode,
      service_price: listingCosts.service_price,
      other_fees_json: listingCosts.other_fees_json,
    })
    .from(listings)
    .innerJoin(wards, eq(listings.ward_id, wards.id))
    .innerJoin(areas, eq(listings.area_id, areas.id))
    .leftJoin(partners, eq(listings.partner_id, partners.id))
    .leftJoin(landlordProfiles, eq(listings.landlord_id, landlordProfiles.user_id))
    .leftJoin(listingCosts, eq(listings.id, listingCosts.listing_id))
    .where(and(...conditions))
    .orderBy(desc(listings.published_at), desc(listings.id));

  let filtered = rawRows.map((row) => {
    const distance_km = filters.school
      ? haversineKm(filters.school.lat, filters.school.lng, row.public_lat, row.public_lng)
      : undefined;
    return { ...row, distance_km };
  });

  if (filters.school) {
    filtered = filtered.filter(
      (r) => r.distance_km !== undefined && r.distance_km <= SCHOOL_RADIUS_KM
    );
  }

  const sort = filters.sort ?? (filters.school ? 'gan-truong' : 'moi');
  filtered.sort((a, b) => {
    if (sort === 'gia-tang') {
      return a.price_month - b.price_month || b.id.localeCompare(a.id);
    }
    if (sort === 'gia-giam') {
      return b.price_month - a.price_month || b.id.localeCompare(a.id);
    }
    if (sort === 'gan-truong' && a.distance_km !== undefined && b.distance_km !== undefined) {
      return a.distance_km - b.distance_km || b.id.localeCompare(a.id);
    }
    const pa = a.published_at ?? 0;
    const pb = b.published_at ?? 0;
    return pb - pa || b.id.localeCompare(a.id);
  });

  const totalCount = filtered.length;
  const verifiedCount = filtered.filter(
    (r) => r.owner_kind === 'partner' || r.verified_level === 'owner'
  ).length;

  const limit = filters.limit ?? 24;
  const sliced = filtered.slice(0, limit);
  const stats = filters.areaId ? await getAreaStats(db, filters.areaId) : null;

  if (sliced.length === 0) {
    return { items: [], totalCount, verifiedCount, stats };
  }

  const ids = sliced.map((r) => r.id);
  const [photoRows, videoRows, allSchools] = await Promise.all([
    db
      .select({
        listing_id: photos.listing_id,
        r2_key: photos.r2_key_base,
        source: photos.captured_at_source,
        captured_at: photos.captured_at,
        width: photos.width,
        height: photos.height,
        sort_order: photos.sort,
      })
      .from(photos)
      .where(inArray(photos.listing_id, ids)),
    db
      .select({ listing_id: videos.listing_id })
      .from(videos)
      .where(inArray(videos.listing_id, ids)),
    db
      .select({
        name: schools.name,
        short_name: schools.short_name,
        lat: schools.lat,
        lng: schools.lng,
      })
      .from(schools),
  ]);

  const photoMap = new Map<
    string,
    {
      cover: (typeof photoRows)[number];
      count: number;
    }
  >();
  for (const p of photoRows) {
    const existing = photoMap.get(p.listing_id);
    if (!existing) {
      photoMap.set(p.listing_id, { cover: p, count: 1 });
    } else {
      existing.count += 1;
      if (p.sort_order < existing.cover.sort_order) {
        existing.cover = p;
      }
    }
  }

  const videoSet = new Set(videoRows.map((v) => v.listing_id));

  const items: CollectionListingItem[] = sliced.map((row) => {
    const pm = photoMap.get(row.id);
    let nearestName: string | null = null;
    let nearestKm: number | null = null;

    if (filters.school && row.distance_km !== undefined) {
      nearestName = filters.school.short_name;
      nearestKm = row.distance_km;
    } else if (allSchools.length > 0) {
      for (const s of allSchools) {
        const km = haversineKm(row.public_lat, row.public_lng, s.lat, s.lng);
        if (nearestKm === null || km < nearestKm) {
          nearestKm = km;
          nearestName = s.short_name;
        }
      }
      if (nearestKm !== null && nearestKm > 5) {
        nearestKm = null;
        nearestName = null;
      }
    }

    const isManaged = row.owner_kind === 'partner';
    const isVerified = isManaged || row.verified_level === 'owner';

    return {
      id: row.id,
      public_id: row.public_id,
      slug: row.slug,
      owner_kind: row.owner_kind,
      title: row.title,
      type: row.type,
      furniture: row.furniture,
      price_month: row.price_month,
      area_m2: row.area_m2,
      ward_name: row.ward_name,
      area_name: row.area_name,
      area_slug: row.area_slug,
      is_managed: isManaged,
      verified_landlord: isVerified,
      is_demo: Boolean(row.is_demo),
      cover_key: pm?.cover.r2_key ?? null,
      cover_alt: null,
      cover_source: pm?.cover.source ?? null,
      cover_captured_at: pm?.cover.captured_at ?? null,
      cover_width: pm?.cover.width ?? null,
      cover_height: pm?.cover.height ?? null,
      photo_count: pm?.count ?? 0,
      has_video: videoSet.has(row.id),
      nearest_school_name: nearestName,
      nearest_school_km: nearestKm,
      costs:
        row.elec_mode !== null
          ? {
              elec_mode: row.elec_mode,
              elec_price: row.elec_price ?? 0,
              water_mode: row.water_mode ?? 'unknown',
              water_price: row.water_price ?? 0,
              parking_mode: row.parking_mode ?? 'unknown',
              parking_price: row.parking_price ?? 0,
              wifi_mode: row.wifi_mode ?? 'unknown',
              wifi_price: row.wifi_price ?? 0,
              trash_mode: row.trash_mode ?? 'unknown',
              trash_price: row.trash_price ?? 0,
              service_mode: row.service_mode ?? 'unknown',
              service_price: row.service_price ?? null,
              other_fees_json: row.other_fees_json ?? '[]',
            }
          : null,
      partner_name: row.partner_display_name ?? row.partner_name ?? null,
      partner_slug: row.partner_slug ?? null,
      public_lat: row.public_lat,
      public_lng: row.public_lng,
      distance_km: row.distance_km,
    };
  });

  return { items, totalCount, verifiedCount, stats };
}

export interface MapSchoolMarker {
  slug: string;
  short_name: string;
  lat: number;
  lng: number;
}

export async function getAreaSchools(
  db: Database,
  areaId?: string
): Promise<MapSchoolMarker[]> {
  const query = db
    .select({
      slug: schools.slug,
      short_name: schools.short_name,
      lat: schools.lat,
      lng: schools.lng,
    })
    .from(schools);

  if (areaId) {
    return query.where(eq(schools.area_id, areaId)).all();
  }
  return query.limit(10).all();
}
