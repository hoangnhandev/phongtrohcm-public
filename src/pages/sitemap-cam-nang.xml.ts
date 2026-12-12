import type { APIRoute } from 'astro';
import { createDb } from '@/db';
import { articleHref } from '@/lib/cam-nang';
import {
  buildUrlSetXml,
  formatLastmod,
  SITEMAP_CACHE_CONTROL,
  SITEMAP_CONTENT_TYPE,
  type SitemapUrlEntry,
} from '@/lib/sitemap';
import { listEligibleArticles } from '@/server/cam-nang';

/**
 * Cẩm nang articles sitemap (issue #57). Only published articles that pass the
 * thin-content rule appear here; drafts and thin articles are excluded.
 */
export const GET: APIRoute = async ({ locals }) => {
  const entries: SitemapUrlEntry[] = [];
  const d1 = locals.runtime?.env?.DB;

  if (d1) {
    try {
      const db = createDb(d1);
      const articles = await listEligibleArticles(db);
      for (const article of articles) {
        entries.push({
          loc: articleHref(article.slug),
          lastmod: formatLastmod(article.updated_at),
        });
      }
    } catch {
      // Fallback to empty urlset if DB is unavailable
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
