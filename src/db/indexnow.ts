import { eq } from 'drizzle-orm';
import type { Database } from './index';
import { areas, listings } from './schema';
import {
  buildCanonicalAreaUrl,
  buildCanonicalListingUrl,
  submitUrls,
  type IndexNowCtx,
  type IndexNowEnv,
} from '@/lib/indexnow';

export async function submitListingIndexNow(
  db: Database,
  listing: { slug: string; public_id: string; area_id?: string | null; area_slug?: string | null },
  indexNow?: { env: IndexNowEnv; ctx?: IndexNowCtx }
): Promise<void> {
  if (!indexNow) return;
  const urls = [buildCanonicalListingUrl(listing.slug, listing.public_id)];
  let areaSlug = listing.area_slug ?? null;
  if (!areaSlug && listing.area_id) {
    const row = await db
      .select({ slug: areas.slug })
      .from(areas)
      .where(eq(areas.id, listing.area_id))
      .get();
    areaSlug = row?.slug ?? null;
  }
  if (areaSlug) {
    urls.push(buildCanonicalAreaUrl(areaSlug));
  }
  submitUrls(urls, indexNow.env, indexNow.ctx);
}

export async function submitListingIndexNowById(
  db: Database,
  listingId: string,
  indexNow?: { env: IndexNowEnv; ctx?: IndexNowCtx }
): Promise<void> {
  if (!indexNow) return;
  const row = await db
    .select({
      slug: listings.slug,
      public_id: listings.public_id,
      area_id: listings.area_id,
    })
    .from(listings)
    .where(eq(listings.id, listingId))
    .get();
  if (!row) return;
  await submitListingIndexNow(db, row, indexNow);
}
