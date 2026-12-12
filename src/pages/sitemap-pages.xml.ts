import type { APIRoute } from 'astro';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { createDb } from '@/db';
import { areas, articles, listings, pageIndexState } from '@/db/schema';
import { resolveAreaUrlSlug } from '@/lib/collections';
import { CAM_NANG_MIN_ELIGIBLE_FOR_INDEX } from '@/lib/cam-nang';
import {
  buildUrlSetXml,
  formatLastmod,
  isPageIndexRowIndexable,
  SITEMAP_CACHE_CONTROL,
  SITEMAP_CONTENT_TYPE,
  STATIC_INDEXABLE_PATHS,
  type SitemapUrlEntry,
} from '@/lib/sitemap';
import { countEligibleArticles } from '@/server/cam-nang';

export const GET: APIRoute = async ({ locals }) => {
  const entries: SitemapUrlEntry[] = STATIC_INDEXABLE_PATHS.map((path) => ({
    loc: path,
  }));

  const seen = new Set<string>(STATIC_INDEXABLE_PATHS);
  const d1 = locals.runtime?.env?.DB;

  if (d1) {
    try {
      const db = createDb(d1);

      // /cam-nang enters the sitemap only when ≥1 article is index-eligible
      // (issue #57 thin-content rule).
      if ((await countEligibleArticles(db)) >= CAM_NANG_MIN_ELIGIBLE_FOR_INDEX) {
        if (!seen.has('/cam-nang')) {
          seen.add('/cam-nang');
          entries.unshift({ loc: '/cam-nang' });
        }
      }

      const [rows, activeAreaRows] = await Promise.all([
        db
          .select({
            path: pageIndexState.path,
            state: pageIndexState.state,
            override: pageIndexState.override,
            updated_at: pageIndexState.updated_at,
          })
          .from(pageIndexState)
          .orderBy(asc(pageIndexState.path)),
        db
          .select({
            areaSlug: areas.slug,
            updatedAt: listings.updated_at,
          })
          .from(listings)
          .innerJoin(areas, eq(areas.id, listings.area_id))
          .where(
            and(
              eq(listings.status, 'active'),
              isNull(listings.deleted_at),
              eq(listings.is_demo, false)
            )
          ),
      ]);

      let latestActiveListingTs: number | null = null;
      const areaLatestUpdatedAt = new Map<string, number>();
      for (const r of activeAreaRows) {
        if (latestActiveListingTs === null || r.updatedAt > latestActiveListingTs) {
          latestActiveListingTs = r.updatedAt;
        }
        const { canonicalUrlSlug } = resolveAreaUrlSlug(r.areaSlug);
        const path = `/phong-tro/${canonicalUrlSlug}`;
        const prev = areaLatestUpdatedAt.get(path);
        if (prev === undefined || r.updatedAt > prev) {
          areaLatestUpdatedAt.set(path, r.updatedAt);
        }
      }

      const listingDatedPaths = new Set(['/', '/phong-tro', '/gan-truong']);
      for (const entry of entries) {
        if (listingDatedPaths.has(entry.loc) && latestActiveListingTs !== null) {
          entry.lastmod = formatLastmod(latestActiveListingTs);
        } else if (entry.loc === '/cam-nang') {
          const latestArticle = await db
            .select({ updated_at: articles.updated_at })
            .from(articles)
            .where(eq(articles.status, 'published'))
            .all();
          const maxArtTs = latestArticle.reduce<number | null>(
            (acc, a) => (acc === null || a.updated_at > acc ? a.updated_at : acc),
            null
          );
          if (maxArtTs !== null) {
            entry.lastmod = formatLastmod(maxArtTs);
          }
        }
      }

      for (const row of rows) {
        if (!isPageIndexRowIndexable(row)) continue;
        if (!row.path || seen.has(row.path)) continue;
        seen.add(row.path);
        const latestListingTs = areaLatestUpdatedAt.get(row.path);
        entries.push({
          loc: row.path,
          lastmod: formatLastmod(latestListingTs ?? row.updated_at),
        });
      }
    } catch {
      // Fallback to static indexable paths if DB is unavailable
    }
  }

  const xml = buildUrlSetXml(entries);
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': SITEMAP_CONTENT_TYPE,
      'Cache-Control': SITEMAP_CACHE_CONTROL,
    },
  });
};
