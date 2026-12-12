import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  DEFAULT_HOTLINE_DISPLAY,
  DEFAULT_HOTLINE_E164,
  DEFAULT_HOTLINE_ZALO_URL,
  resolveListingContact,
} from '@/lib/contact-routing';
import { haversineKm, type ListingCostsSummary } from '@/lib/home-helpers';
import { DEFAULT_KWH_PER_PERSON } from '@/lib/monthly-estimate';
import { parseFloorFromTitle } from '@/lib/seo';
import type { Database } from './index';
import {
  areas,
  landlordProfiles,
  listingAmenities,
  listingCosts,
  listings,
  partners,
  photos,
  schools,
  settings,
  videos,
  wards,
  users,
} from './schema';

export const HOTLINE_DISPLAY = DEFAULT_HOTLINE_DISPLAY;
export const HOTLINE_E164 = DEFAULT_HOTLINE_E164;
export const HOTLINE_ZALO_URL = DEFAULT_HOTLINE_ZALO_URL;

export interface PublicListingSummary {
  id: string;
  public_id: string;
  slug: string;
  owner_kind: 'partner' | 'self';
  title: string;
  type: string;
  furniture: string;
  price_month: number;
  area_m2: number;
  ward_name: string;
  area_name: string;
  area_slug: string;
  is_managed: boolean;
  verified_landlord: boolean;
  is_demo: boolean;
  cover_key: string | null;
  cover_alt: string | null;
  cover_source: 'exif' | 'manual' | 'admin' | null;
  cover_captured_at: number | null;
  cover_width: number | null;
  cover_height: number | null;
  photo_count: number;
  has_video: boolean;
  nearest_school_name: string | null;
  nearest_school_km: number | null;
  costs: ListingCostsSummary | null;
  partner_name: string | null;
  partner_slug: string | null;
}

export interface HomeAreaCount {
  id: string;
  slug: string;
  name: string;
  count: number;
}

export interface HomeSchoolItem {
  id: string;
  slug: string;
  name: string;
  short_name: string;
  display_label: string;
}

export interface PublicListingPhoto {
  id: string;
  r2_key_base: string;
  alt: string | null;
  captured_at: number;
  captured_at_source: 'exif' | 'manual' | 'admin';
  width: number;
  height: number;
  is_cover: boolean;
}

export interface PublicListingVideo {
  id: string;
  r2_key: string;
  duration_s: number;
  captured_at: number;
}

export interface NearbySchoolDistance {
  id: string;
  slug: string;
  name: string;
  short_name: string;
  lat: number;
  lng: number;
  distance_km: number;
  drive_minutes: number;
}

export interface PublicListingDetail extends PublicListingSummary {
  description: string;
  type: string;
  furniture: string;
  max_occupants: number;
  deposit_months: number | null;
  available_from: number | null;
  available_confirmed_at: number | null;
  updated_at: number;
  ward_id: string;
  ward_slug: string;
  area_id: string;
  street: string;
  public_lat: number;
  public_lng: number;
  verified_at: number | null;
  owner_listing_count: number;
  photos: PublicListingPhoto[];
  video: PublicListingVideo | null;
  amenities: string[];
  nearby_schools: NearbySchoolDistance[];
  costs: {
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
    service_mode: string;
    service_price: number | null;
    other_fees_json: string;
  } | null;
  contact: {
    label: string;
    phone_display: string;
    phone_href: string;
    zalo_href: string;
    is_managed: boolean;
  };
}

export interface PublicPartnerInfo {
  id: string;
  slug: string;
  name: string;
  display_name: string | null;
  intro: string | null;
}

export function formatPriceTrieu(priceMonth: number): string {
  const trieu = priceMonth / 1_000_000;
  const formatted = Number.isInteger(trieu) ? String(trieu) : trieu.toFixed(1).replace('.', ',');
  return `${formatted} triệu/tháng`;
}

export function formatVnd(amount: number): string {
  return `${amount.toLocaleString('vi-VN')}đ`;
}

export function listingHref(slug: string, publicId: string): string {
  return `/phong/${slug}-${publicId}`;
}

export function extractPublicIdFromSlugId(slugId: string): string | null {
  const idx = slugId.lastIndexOf('-');
  if (idx === -1) return null;
  const candidate = slugId.slice(idx + 1).trim();
  if (candidate.length !== 6) return null;
  return candidate;
}

export async function listActivePublicListings(
  db: Database,
  options?: { partnerId?: string; includeDemo?: boolean; limit?: number }
): Promise<PublicListingSummary[]> {
  const conditions = [eq(listings.status, 'active'), isNull(listings.deleted_at)];
  if (options?.partnerId) {
    conditions.push(eq(listings.partner_id, options.partnerId));
  }
  if (options?.includeDemo === false) {
    conditions.push(eq(listings.is_demo, false));
  }

  const baseQuery = db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      slug: listings.slug,
      owner_kind: listings.owner_kind,
      landlord_id: listings.landlord_id,
      title: listings.title,
      type: listings.type,
      furniture: listings.furniture,
      price_month: listings.price_month,
      area_m2: listings.area_m2,
      public_lat: listings.public_lat,
      public_lng: listings.public_lng,
      ward_name: wards.name,
      area_name: areas.name,
      area_slug: areas.slug,
      is_managed: listings.is_managed,
      is_demo: listings.is_demo,
      partner_name: partners.display_name,
      partner_slug: partners.slug,
      verified_level: landlordProfiles.verified_level,
    })
    .from(listings)
    .innerJoin(wards, eq(listings.ward_id, wards.id))
    .innerJoin(areas, eq(listings.area_id, areas.id))
    .leftJoin(partners, eq(listings.partner_id, partners.id))
    .leftJoin(landlordProfiles, eq(listings.landlord_id, landlordProfiles.user_id))
    .where(and(...conditions))
    .orderBy(desc(listings.published_at), listings.id);

  const rows = options?.limit ? await baseQuery.limit(options.limit).all() : await baseQuery.all();

  if (rows.length === 0) return [];

  const [allPhotos, allVideos, allCosts, allSchools] = await Promise.all([
    db
      .select({
        listing_id: photos.listing_id,
        r2_key_base: photos.r2_key_base,
        alt: photos.alt,
        captured_at: photos.captured_at,
        captured_at_source: photos.captured_at_source,
        width: photos.width,
        height: photos.height,
        is_cover: photos.is_cover,
      })
      .from(photos)
      .all(),
    db.select({ listing_id: videos.listing_id }).from(videos).all(),
    db.select().from(listingCosts).all(),
    db
      .select({
        name: schools.name,
        short_name: schools.short_name,
        lat: schools.lat,
        lng: schools.lng,
      })
      .from(schools)
      .all(),
  ]);

  const coverMap = new Map<string, (typeof allPhotos)[number]>();
  const photoCountMap = new Map<string, number>();
  for (const p of allPhotos) {
    photoCountMap.set(p.listing_id, (photoCountMap.get(p.listing_id) ?? 0) + 1);
    if (p.is_cover && !coverMap.has(p.listing_id)) {
      coverMap.set(p.listing_id, p);
    }
  }

  const videoListingIds = new Set(allVideos.map((v) => v.listing_id));
  const costMap = new Map(allCosts.map((c) => [c.listing_id, c]));

  return rows.map((r) => {
    const cover = coverMap.get(r.id);
    const c = costMap.get(r.id);

    let nearestSchoolName: string | null = null;
    let nearestSchoolKm: number | null = null;
    if (allSchools.length > 0 && Number.isFinite(r.public_lat) && Number.isFinite(r.public_lng)) {
      let bestDist = Infinity;
      let bestLabel: string | null = null;
      for (const s of allSchools) {
        const d = haversineKm(r.public_lat, r.public_lng, s.lat, s.lng);
        if (d < bestDist) {
          bestDist = d;
          bestLabel = `ĐH ${s.short_name}`;
        }
      }
      if (bestLabel && bestDist <= 5) {
        nearestSchoolName = bestLabel;
        nearestSchoolKm = Math.round(bestDist * 10) / 10;
      }
    }

    return {
      id: r.id,
      public_id: r.public_id,
      slug: r.slug,
      owner_kind: r.owner_kind,
      title: r.title,
      type: r.type,
      furniture: r.furniture,
      price_month: r.price_month,
      area_m2: r.area_m2,
      ward_name: r.ward_name,
      area_name: r.area_name,
      area_slug: r.area_slug,
      is_managed: r.is_managed,
      verified_landlord: r.verified_level !== null && r.verified_level !== 'none',
      is_demo: r.is_demo,
      partner_name: r.partner_name,
      partner_slug: r.partner_slug,
      cover_key: cover?.r2_key_base ?? null,
      cover_alt: cover?.alt ?? null,
      cover_source: cover?.captured_at_source ?? null,
      cover_captured_at: cover?.captured_at ?? null,
      cover_width: cover?.width ?? null,
      cover_height: cover?.height ?? null,
      photo_count: photoCountMap.get(r.id) ?? 0,
      has_video: videoListingIds.has(r.id),
      nearest_school_name: nearestSchoolName,
      nearest_school_km: nearestSchoolKm,
      costs: c
        ? {
            elec_mode: c.elec_mode,
            elec_price: c.elec_price,
            water_mode: c.water_mode,
            water_price: c.water_price,
            parking_mode: c.parking_mode,
            parking_price: c.parking_price,
            wifi_mode: c.wifi_mode,
            wifi_price: c.wifi_price,
            trash_mode: c.trash_mode,
            trash_price: c.trash_price,
            service_mode: c.service_mode,
            service_price: c.service_price ?? null,
            other_fees_json: c.other_fees_json ?? '[]',
          }
        : null,
    };
  });
}

const FEATURED_AREA_SLUGS = [
  'binh-thanh',
  'go-vap',
  'thu-duc',
  'tan-binh',
  'quan-10',
  'phu-nhuan',
  'binh-tan',
  'quan-7',
] as const;

export async function getHomeAreaCounts(
  db: Database,
  options: { includeDemo: boolean }
): Promise<HomeAreaCount[]> {
  const [allAreas, countRows] = await Promise.all([
    db.select({ id: areas.id, slug: areas.slug, name: areas.name }).from(areas).all(),
    db
      .select({
        area_id: listings.area_id,
        cnt: sql<number>`count(*)`.as('cnt'),
      })
      .from(listings)
      .where(
        options.includeDemo
          ? and(eq(listings.status, 'active'), isNull(listings.deleted_at))
          : and(eq(listings.status, 'active'), isNull(listings.deleted_at), eq(listings.is_demo, false))
      )
      .groupBy(listings.area_id)
      .all(),
  ]);

  const countMap = new Map(countRows.map((r) => [r.area_id, Number(r.cnt)]));
  const bySlug = new Map(allAreas.map((a) => [a.slug, a]));

  const featured: HomeAreaCount[] = [];
  for (const slug of FEATURED_AREA_SLUGS) {
    const a = bySlug.get(slug);
    if (a) {
      featured.push({
        id: a.id,
        slug: a.slug,
        name: a.name.replace(/^TP\.\s*/, ''),
        count: countMap.get(a.id) ?? 0,
      });
    }
  }
  return featured;
}

const FEATURED_SCHOOL_IDS: Array<{ id: string; label: string }> = [
  { id: 'school-hutech', label: 'ĐH Hutech' },
  { id: 'school-vlu', label: 'ĐH Văn Lang' },
  { id: 'school-iuh', label: 'ĐH Công nghiệp' },
  { id: 'school-bk', label: 'ĐH Bách khoa' },
  { id: 'school-ftu2', label: 'ĐH Ngoại thương CS2' },
  { id: 'school-ueh-a', label: 'ĐH Kinh tế UEH' },
];

export async function getHomeSchools(db: Database): Promise<HomeSchoolItem[]> {
  const allSchools = await db
    .select({
      id: schools.id,
      slug: schools.slug,
      name: schools.name,
      short_name: schools.short_name,
    })
    .from(schools)
    .all();

  const byId = new Map(allSchools.map((s) => [s.id, s]));
  const result: HomeSchoolItem[] = [];
  for (const item of FEATURED_SCHOOL_IDS) {
    const s = byId.get(item.id);
    if (s) {
      result.push({
        ...s,
        display_label: item.label,
      });
    }
  }
  return result;
}

export async function getKwhPerPersonSetting(db: Database): Promise<number> {
  try {
    const rows = await db
      .select({ key: settings.key, value_json: settings.value_json })
      .from(settings)
      .all();
    const match = rows.find(
      (r) => r.key === 'kwh_per_person' || r.key === 'KWH_PER_PERSON'
    );
    if (!match) return DEFAULT_KWH_PER_PERSON;
    const parsed = JSON.parse(match.value_json) as unknown;
    const num = typeof parsed === 'number' ? parsed : Number(parsed);
    return Number.isFinite(num) && num > 0 ? num : DEFAULT_KWH_PER_PERSON;
  } catch {
    return DEFAULT_KWH_PER_PERSON;
  }
}

export async function getPublicListingByPublicId(
  db: Database,
  publicId: string
): Promise<PublicListingDetail | null> {
  const row = await db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      slug: listings.slug,
      owner_kind: listings.owner_kind,
      partner_id: listings.partner_id,
      landlord_id: listings.landlord_id,
      title: listings.title,
      description: listings.description,
      type: listings.type,
      furniture: listings.furniture,
      max_occupants: listings.max_occupants,
      deposit_months: listings.deposit_months,
      available_from: listings.available_from,
      available_confirmed_at: listings.available_confirmed_at,
      updated_at: listings.updated_at,
      price_month: listings.price_month,
      area_m2: listings.area_m2,
      ward_id: listings.ward_id,
      ward_slug: wards.slug,
      area_id: listings.area_id,
      street: listings.street,
      public_lat: listings.public_lat,
      public_lng: listings.public_lng,
      ward_name: wards.name,
      area_name: areas.name,
      area_slug: areas.slug,
      is_managed: listings.is_managed,
      is_demo: listings.is_demo,
      partner_name: partners.display_name,
      partner_slug: partners.slug,
    })
    .from(listings)
    .innerJoin(wards, eq(listings.ward_id, wards.id))
    .innerJoin(areas, eq(listings.area_id, areas.id))
    .leftJoin(partners, eq(listings.partner_id, partners.id))
    .where(
      and(
        eq(listings.public_id, publicId),
        eq(listings.status, 'active'),
        isNull(listings.deleted_at)
      )
    )
    .get();

  if (!row) return null;

  const [photoRows, videoRow, costsRow, amenityRows, allSchools] = await Promise.all([
    db
      .select({
        id: photos.id,
        r2_key_base: photos.r2_key_base,
        alt: photos.alt,
        captured_at: photos.captured_at,
        captured_at_source: photos.captured_at_source,
        width: photos.width,
        height: photos.height,
        is_cover: photos.is_cover,
      })
      .from(photos)
      .where(eq(photos.listing_id, row.id))
      .orderBy(desc(photos.is_cover), asc(photos.sort))
      .all(),
    db
      .select({
        id: videos.id,
        r2_key: videos.r2_key,
        duration_s: videos.duration_s,
        captured_at: videos.captured_at,
      })
      .from(videos)
      .where(eq(videos.listing_id, row.id))
      .get(),
    db.select().from(listingCosts).where(eq(listingCosts.listing_id, row.id)).get(),
    db
      .select({ code: listingAmenities.code })
      .from(listingAmenities)
      .where(eq(listingAmenities.listing_id, row.id))
      .all(),
    db
      .select({
        id: schools.id,
        slug: schools.slug,
        name: schools.name,
        short_name: schools.short_name,
        lat: schools.lat,
        lng: schools.lng,
      })
      .from(schools)
      .all(),
  ]);

  const cover = photoRows.find((p) => p.is_cover) ?? photoRows[0] ?? null;

  const nearbySchools: NearbySchoolDistance[] =
    Number.isFinite(row.public_lat) && Number.isFinite(row.public_lng)
      ? allSchools
          .map((s) => {
            const km = haversineKm(row.public_lat, row.public_lng, s.lat, s.lng);
            const roundedKm = Math.round(km * 10) / 10;
            // ~20 km/h city motorbike average -> 3 min/km, min 2 min
            const driveMinutes = Math.max(2, Math.round(roundedKm * 3.5));
            return {
              id: s.id,
              slug: s.slug,
              name: s.name,
              short_name: s.short_name,
              lat: s.lat,
              lng: s.lng,
              distance_km: roundedKm,
              drive_minutes: driveMinutes,
            };
          })
          .sort((a, b) => a.distance_km - b.distance_km)
          .slice(0, 3)
      : [];

  let contact = resolveListingContact({ owner_kind: row.owner_kind });
  let verifiedLandlord = false;
  let verifiedAt: number | null = null;
  let ownerListingCount = 1;

  if (row.owner_kind === 'partner') {
    // Hard rule: partner listings ALWAYS route to phongtrohcm.com hotline; never expose partner private contact.
    if (row.partner_id) {
      const cntRow = await db
        .select({ cnt: sql<number>`count(*)`.as('cnt') })
        .from(listings)
        .where(
          and(
            eq(listings.partner_id, row.partner_id),
            eq(listings.status, 'active'),
            isNull(listings.deleted_at)
          )
        )
        .get();
      ownerListingCount = Number(cntRow?.cnt ?? 1);
    }
  } else if (row.owner_kind === 'self' && row.landlord_id) {
    const [profile, cntRow] = await Promise.all([
      db
        .select({
          public_name: landlordProfiles.public_name,
          call_phone: landlordProfiles.call_phone,
          zalo_phone: landlordProfiles.zalo_phone,
          verified_level: landlordProfiles.verified_level,
          updated_at: landlordProfiles.updated_at,
        })
        .from(landlordProfiles)
        .where(eq(landlordProfiles.user_id, row.landlord_id))
        .get(),
      db
        .select({ cnt: sql<number>`count(*)`.as('cnt') })
        .from(listings)
        .where(
          and(
            eq(listings.landlord_id, row.landlord_id),
            eq(listings.status, 'active'),
            isNull(listings.deleted_at)
          )
        )
        .get(),
    ]);
    ownerListingCount = Number(cntRow?.cnt ?? 1);
    let contactLandlord: Parameters<typeof resolveListingContact>[0]['landlord'] = profile ?? null;
    if (!profile?.call_phone) {
      // Profile created lazily on first profile save; fall back to the
      // landlord user's VERIFIED phone before dropping to hotline (legacy).
      const [userRow] = await db
        .select({ display_name: users.display_name, phone_e164: users.phone_e164 })
        .from(users)
        .where(
          and(
            eq(users.id, row.landlord_id),
            isNull(users.deleted_at),
            isNotNull(users.phone_verified_at)
          )
        )
        .limit(1);
      if (userRow?.phone_e164) {
        contactLandlord = {
          public_name: profile?.public_name ?? null,
          call_phone: null,
          zalo_phone: profile?.zalo_phone ?? null,
          user_phone_e164: userRow.phone_e164,
          user_display_name: userRow.display_name,
        };
      }
    }
    if (contactLandlord) {
      verifiedLandlord = (profile?.verified_level ?? 'none') !== 'none';
      verifiedAt = verifiedLandlord ? (profile?.updated_at ?? null) : null;
      contact = resolveListingContact({
        owner_kind: 'self',
        landlord: contactLandlord,
      });
    }
  }

  return {
    id: row.id,
    public_id: row.public_id,
    slug: row.slug,
    owner_kind: row.owner_kind,
    title: row.title,
    description: row.description,
    type: row.type,
    furniture: row.furniture,
    max_occupants: row.max_occupants,
    deposit_months: row.deposit_months,
    available_from: row.available_from,
    available_confirmed_at: row.available_confirmed_at,
    updated_at: row.updated_at,
    ward_id: row.ward_id,
    ward_slug: row.ward_slug,
    area_id: row.area_id,
    price_month: row.price_month,
    area_m2: row.area_m2,
    street: row.street,
    public_lat: row.public_lat,
    public_lng: row.public_lng,
    ward_name: row.ward_name,
    area_name: row.area_name,
    area_slug: row.area_slug,
    is_managed: row.is_managed || row.owner_kind === 'partner',
    verified_landlord: verifiedLandlord,
    verified_at: verifiedAt,
    owner_listing_count: ownerListingCount,
    is_demo: row.is_demo,
    partner_name: row.partner_name,
    partner_slug: row.partner_slug,
    cover_key: cover?.r2_key_base ?? null,
    cover_alt: cover?.alt ?? null,
    cover_source: cover?.captured_at_source ?? null,
    cover_captured_at: cover?.captured_at ?? null,
    cover_width: cover?.width ?? null,
    cover_height: cover?.height ?? null,
    photo_count: photoRows.length,
    has_video: Boolean(videoRow),
    nearest_school_name: nearbySchools[0] ? `ĐH ${nearbySchools[0].short_name}` : null,
    nearest_school_km: nearbySchools[0]?.distance_km ?? null,
    photos: photoRows,
    video: videoRow ?? null,
    amenities: amenityRows.map((a) => a.code),
    nearby_schools: nearbySchools,
    costs: costsRow
      ? {
          elec_mode: costsRow.elec_mode,
          elec_price: costsRow.elec_price,
          water_mode: costsRow.water_mode,
          water_price: costsRow.water_price,
          parking_mode: costsRow.parking_mode,
          parking_price: costsRow.parking_price,
          wifi_mode: costsRow.wifi_mode,
          wifi_price: costsRow.wifi_price,
          trash_mode: costsRow.trash_mode,
          trash_price: costsRow.trash_price,
          service_mode: costsRow.service_mode,
          service_price: costsRow.service_price ?? null,
          other_fees_json: costsRow.other_fees_json ?? '[]',
        }
      : null,
    contact,
  };
}

export async function getSimilarPublicListings(
  db: Database,
  current: Pick<PublicListingDetail, 'id' | 'ward_id' | 'area_id' | 'price_month'>,
  options?: { includeDemo?: boolean; limit?: number }
): Promise<PublicListingSummary[]> {
  const limit = options?.limit ?? 6;
  const all = await listActivePublicListings(db, {
    includeDemo: options?.includeDemo ?? true,
  });
  const minPrice = current.price_month * 0.75;
  const maxPrice = current.price_month * 1.25;

  const candidates = all.filter((item) => item.id !== current.id);
  const inPriceBand = candidates.filter(
    (item) => item.price_month >= minPrice && item.price_month <= maxPrice
  );

  // Prefer same area within ±25% price, then any within ±25%, then same area
  const scored = (inPriceBand.length > 0 ? inPriceBand : candidates).map((item) => {
    const sameArea = item.area_slug && item.area_slug === current.area_id.replace(/^area-/, '');
    const priceDiff = Math.abs(item.price_month - current.price_month);
    return { item, score: (sameArea ? 0 : 1_000_000_000) + priceDiff };
  });
  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, limit).map((s) => s.item);
}

export async function getPublicPartnerBySlug(
  db: Database,
  slug: string
): Promise<PublicPartnerInfo | null> {
  const row = await db
    .select({
      id: partners.id,
      slug: partners.slug,
      name: partners.name,
      display_name: partners.display_name,
      intro: partners.intro,
    })
    .from(partners)
    .where(and(eq(partners.slug, slug), eq(partners.status, 'active'), isNull(partners.deleted_at)))
    .get();

  return row ?? null;
}

export async function listActiveListingTitleCandidates(db: Database): Promise<
  Array<{
    id: string;
    title: string;
    priceMonth: number;
    wardName: string;
    areaName: string;
    amenities: string[];
    floor: string | null;
  }>
> {
  const rows = await db
    .select({
      id: listings.id,
      title: listings.title,
      price_month: listings.price_month,
      ward_name: wards.name,
      area_name: areas.name,
    })
    .from(listings)
    .innerJoin(wards, eq(listings.ward_id, wards.id))
    .innerJoin(areas, eq(listings.area_id, areas.id))
    .where(and(eq(listings.status, 'active'), isNull(listings.deleted_at)))
    .all();

  const ids = rows.map((r) => r.id);
  const amenitiesByListing = new Map<string, string[]>();
  if (ids.length > 0) {
    const amenityRows = await db
      .select({
        listing_id: listingAmenities.listing_id,
        code: listingAmenities.code,
      })
      .from(listingAmenities)
      .where(inArray(listingAmenities.listing_id, ids))
      .all();

    for (const a of amenityRows) {
      const list = amenitiesByListing.get(a.listing_id) ?? [];
      list.push(a.code);
      amenitiesByListing.set(a.listing_id, list);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    priceMonth: row.price_month,
    wardName: row.ward_name,
    areaName: row.area_name,
    amenities: amenitiesByListing.get(row.id) ?? [],
    floor: parseFloorFromTitle(row.title),
  }));
}
