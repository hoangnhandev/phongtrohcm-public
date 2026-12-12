/**
 * Detect and regenerate listing slugs that leak contact info (phone, Zalo, URL),
 * then bump the area HTML cache version for affected areas.
 *
 * Dry-run by default. Pass `--apply` to write SQL updates via wrangler d1 execute
 * or invoke `regenerateDirtySlugsInDb(db)` directly from a Drizzle DB instance.
 */
import { eq } from 'drizzle-orm';
import type { Database } from '@/db';
import { listings } from '@/db/schema';
import { bumpCacheVersion } from '@/lib/cache-version';
import { detectDirtyListingSlug } from '@/lib/slug';

export interface DirtySlugFix {
  id: string;
  public_id: string;
  area_id: string;
  old_slug: string;
  new_slug: string;
}

export async function regenerateDirtySlugsInDb(
  db: Database,
  options: { apply?: boolean; nowSec?: number } = {}
): Promise<DirtySlugFix[]> {
  const rows = await db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      area_id: listings.area_id,
      title: listings.title,
      slug: listings.slug,
    })
    .from(listings);

  const fixes: DirtySlugFix[] = [];
  for (const row of rows) {
    const clean = detectDirtyListingSlug(row);
    if (clean) {
      fixes.push({
        id: row.id,
        public_id: row.public_id,
        area_id: row.area_id,
        old_slug: row.slug,
        new_slug: clean,
      });
    }
  }

  if (!options.apply || fixes.length === 0) {
    return fixes;
  }

  const now = options.nowSec ?? Math.floor(Date.now() / 1000);
  const touchedAreas = new Set<string>();
  for (const fix of fixes) {
    await db
      .update(listings)
      .set({ slug: fix.new_slug, updated_at: now })
      .where(eq(listings.id, fix.id));
    if (fix.area_id) {
      touchedAreas.add(fix.area_id);
    }
  }

  for (const areaId of touchedAreas) {
    await bumpCacheVersion(db, { areaId });
  }

  return fixes;
}
