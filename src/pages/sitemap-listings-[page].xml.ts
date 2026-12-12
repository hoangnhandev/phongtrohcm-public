import type { APIRoute } from 'astro';
import { and, asc, desc, eq } from 'drizzle-orm';
import { createDb } from '@/db';
import { listings } from '@/db/schema';
import { resolveAppEnv } from '@/lib/robots';
import {
  buildUrlSetXml,
  formatLastmod,
  SITEMAP_CACHE_CONTROL,
  SITEMAP_CONTENT_TYPE,
  SITEMAP_PAGE_SIZE,
  type SitemapUrlEntry,
} from '@/lib/sitemap';

export const GET: APIRoute = async ({ params, locals }) => {
  const rawPage = params.page ?? '';
  if (!/^[1-9]\d*$/.test(rawPage)) {
    return new Response('Not Found', { status: 404 });
  }
  const page = Number(rawPage);
  const offset = (page - 1) * SITEMAP_PAGE_SIZE;

  const appEnv = resolveAppEnv(locals.runtime?.env?.APP_ENV, process.env.APP_ENV);
  const includeDemo = appEnv !== 'production';
  const d1 = locals.runtime?.env?.DB;

  const entries: SitemapUrlEntry[] = [];

  if (d1) {
    try {
      const db = createDb(d1);
      const listingWhere = includeDemo
        ? eq(listings.status, 'active')
        : and(eq(listings.status, 'active'), eq(listings.is_demo, false));

      const rows = await db
        .select({
          slug: listings.slug,
          public_id: listings.public_id,
          updated_at: listings.updated_at,
        })
        .from(listings)
        .where(listingWhere)
        .orderBy(desc(listings.updated_at), asc(listings.id))
        .limit(SITEMAP_PAGE_SIZE)
        .offset(offset);

      if (page > 1 && rows.length === 0) {
        return new Response('Not Found', { status: 404 });
      }

      for (const row of rows) {
        entries.push({
          loc: `/phong/${row.slug}-${row.public_id}`,
          lastmod: formatLastmod(row.updated_at),
        });
      }
    } catch {
      if (page > 1) {
        return new Response('Not Found', { status: 404 });
      }
    }
  } else if (page > 1) {
    return new Response('Not Found', { status: 404 });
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
