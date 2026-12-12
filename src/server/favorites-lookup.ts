import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { Database } from '@/db';
import { areas, listings, photos, wards } from '@/db/schema';
import { MAX_FAVORITES } from '@/lib/favorites';
import { deriveMediaVariantKeys } from '@/lib/media';

export interface PublicFavoriteListing {
  id: string;
  public_id: string;
  slug: string;
  title: string;
  price_vnd: number;
  area_m2: number;
  status: string;
  availability: string;
  available_from: number | null;
  is_managed: boolean;
  owner_kind: string;
  area_slug: string;
  area_name: string;
  ward_name: string | null;
  cover_url: string | null;
  is_demo: boolean;
  similar_count: number;
}

export async function lookupListingsByIds(
  db: Database,
  rawIds: string[],
  opts: { appEnv?: string } = {}
): Promise<PublicFavoriteListing[]> {
  const cleanIds = Array.from(
    new Set(rawIds.map((id) => id.trim()).filter((id) => /^[A-Za-z0-9_-]{2,48}$/.test(id)))
  ).slice(0, MAX_FAVORITES);

  if (cleanIds.length === 0) return [];

  const conditions = [
    or(inArray(listings.id, cleanIds), inArray(listings.public_id, cleanIds))!,
  ];
  if (opts.appEnv === 'production') {
    conditions.push(eq(listings.is_demo, false));
  }

  const rows = await db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      slug: listings.slug,
      title: listings.title,
      price_month: listings.price_month,
      area_m2: listings.area_m2,
      status: listings.status,
      available_from: listings.available_from,
      is_managed: listings.is_managed,
      owner_kind: listings.owner_kind,
      area_slug: areas.slug,
      area_name: areas.name,
      ward_name: wards.name,
      is_demo: listings.is_demo,
      area_id: listings.area_id,
    })
    .from(listings)
    .innerJoin(areas, eq(listings.area_id, areas.id))
    .leftJoin(wards, eq(listings.ward_id, wards.id))
    .where(and(...conditions))
    .all();

  if (rows.length === 0) return [];

  const foundIds = rows.map((r) => r.id);
  const photoRows = await db
    .select({
      listing_id: photos.listing_id,
      r2_key_base: photos.r2_key_base,
      is_cover: photos.is_cover,
      sort: photos.sort,
    })
    .from(photos)
    .where(inArray(photos.listing_id, foundIds))
    .all();

  const coverMap = new Map<string, string>();
  const sortedPhotos = [...photoRows].sort((a, b) => {
    if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1;
    return a.sort - b.sort;
  });
  for (const m of sortedPhotos) {
    if (!coverMap.has(m.listing_id)) {
      coverMap.set(m.listing_id, `/media/${deriveMediaVariantKeys(m.r2_key_base).w480}`);
    }
  }

  const areaIds = Array.from(new Set(rows.map((r) => r.area_id)));
  const countConditions = [inArray(listings.area_id, areaIds), eq(listings.status, 'active')];
  if (opts.appEnv === 'production') {
    countConditions.push(eq(listings.is_demo, false));
  }

  const areaCountRows = await db
    .select({
      area_id: listings.area_id,
      cnt: sql<number>`count(*)`,
    })
    .from(listings)
    .where(and(...countConditions))
    .groupBy(listings.area_id)
    .all();

  const areaCountMap = new Map<string, number>();
  for (const r of areaCountRows) {
    areaCountMap.set(r.area_id, Number(r.cnt ?? 0));
  }

  const rowMap = new Map<string, PublicFavoriteListing>();
  for (const r of rows) {
    if (r.status === 'deleted') continue;
    const item: PublicFavoriteListing = {
      id: r.id,
      public_id: r.public_id,
      slug: r.slug,
      title: r.title,
      price_vnd: r.price_month,
      area_m2: r.area_m2,
      status: r.status,
      availability: r.status === 'rented' ? 'rented' : 'available',
      available_from: r.available_from,
      is_managed: r.is_managed,
      owner_kind: r.owner_kind,
      area_slug: r.area_slug,
      area_name: r.area_name,
      ward_name: r.ward_name ?? null,
      cover_url: coverMap.get(r.id) ?? null,
      is_demo: r.is_demo,
      similar_count: areaCountMap.get(r.area_id) ?? 0,
    };
    rowMap.set(r.id, item);
    rowMap.set(r.public_id, item);
  }

  const seen = new Set<string>();
  const ordered: PublicFavoriteListing[] = [];
  for (const id of cleanIds) {
    const found = rowMap.get(id);
    if (found && !seen.has(found.id)) {
      seen.add(found.id);
      ordered.push(found);
    }
  }
  return ordered;
}
