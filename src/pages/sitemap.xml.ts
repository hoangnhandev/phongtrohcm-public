import type { APIRoute } from 'astro';
import { and, eq, sql } from 'drizzle-orm';
import { createDb } from '@/db';
import { listings, pageIndexState } from '@/db/schema';
import { countEligibleArticles, listEligibleArticles } from '@/server/cam-nang';
import { resolveAppEnv } from '@/lib/robots';
import {
  buildSitemapIndexXml,
  formatLastmod,
  getSitemapListingPageCount,
  SITEMAP_CACHE_CONTROL,
  SITEMAP_CONTENT_TYPE,
  type SitemapIndexEntry,
} from '@/lib/sitemap';

export const GET: APIRoute = async ({ locals }) => {
  const appEnv = resolveAppEnv(locals.runtime?.env?.APP_ENV, process.env.APP_ENV);
  const includeDemo = appEnv !== 'production';
  const d1 = locals.runtime?.env?.DB;

  const entries: SitemapIndexEntry[] = [];
  let pagesLastmod: string | null = null;
  let listingsLastmod: string | null = null;
  let totalListings = 0;
  let camNangLastmod: string | null = null;
  let camNangCount = 0;

  if (d1) {
    try {
      const db = createDb(d1);
      const listingWhere = includeDemo
        ? eq(listings.status, 'active')
        : and(eq(listings.status, 'active'), eq(listings.is_demo, false));

      const [listingAgg, pageAgg] = await Promise.all([
        db
          .select({
            count: sql<number>`count(*)`,
            maxUpdated: sql<number | null>`max(${listings.updated_at})`,
          })
          .from(listings)
          .where(listingWhere),
        db
          .select({
            maxUpdated: sql<number | null>`max(${pageIndexState.updated_at})`,
          })
          .from(pageIndexState),
      ]);

      totalListings = Number(listingAgg[0]?.count ?? 0);
      listingsLastmod = formatLastmod(listingAgg[0]?.maxUpdated ?? null);
      pagesLastmod = formatLastmod(pageAgg[0]?.maxUpdated ?? null) ?? listingsLastmod;

      // Cẩm nang articles sitemap (issue #57) — only when at least one
      // article is published and index-eligible.
      camNangCount = await countEligibleArticles(db);
      if (camNangCount > 0) {
        const eligible = await listEligibleArticles(db);
        camNangLastmod = formatLastmod(
          eligible.reduce((max, a) => Math.max(max, a.updated_at), 0) || null
        );
      }
    } catch {
      totalListings = 0;
      camNangCount = 0;
    }
  }

  entries.push({
    loc: '/sitemap-pages.xml',
    lastmod: pagesLastmod,
  });

  if (camNangCount > 0) {
    entries.push({
      loc: '/sitemap-cam-nang.xml',
      lastmod: camNangLastmod,
    });
  }

  const listingPages = getSitemapListingPageCount(totalListings);
  for (let i = 1; i <= listingPages; i++) {
    entries.push({
      loc: `/sitemap-listings-${i}.xml`,
      lastmod: listingsLastmod,
    });
  }

  const xml = buildSitemapIndexXml(entries);
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': SITEMAP_CONTENT_TYPE,
      'Cache-Control': SITEMAP_CACHE_CONTROL,
    },
  });
};
