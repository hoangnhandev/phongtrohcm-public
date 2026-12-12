import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { Database } from '@/db';
import { areas, articleRelated, articles, areaStats, listings, schools } from '@/db/schema';
import {
  CAM_NANG_PAGE_SIZE,
  isArticleCategory,
  resolveArticleIndexability,
  type ArticleCategory,
  type ArticleIndexability,
} from '@/lib/cam-nang';
import { computeMedianAndHistogram } from '@/db/area-stats';

// ---------------------------------------------------------------------------
// Public reads (issue #57). Authoring happens via content/cam-nang markdown +
// scripts/cam-nang-publish.ts — there is no admin article API.
// ---------------------------------------------------------------------------

export type ArticleRow = typeof articles.$inferSelect;

export async function getArticleById(db: Database, id: string): Promise<ArticleRow | null> {
  const rows = await db.select().from(articles).where(eq(articles.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getArticleBySlugAnyStatus(db: Database, slug: string): Promise<ArticleRow | null> {
  const rows = await db.select().from(articles).where(eq(articles.slug, slug)).limit(1);
  return rows[0] ?? null;
}

export interface PublicArticleSummary {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  category: ArticleCategory;
  cover_r2_key: string | null;
  cover_alt: string | null;
  published_at: number | null;
  updated_at: number;
}

function toPublicSummary(row: ArticleRow): PublicArticleSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    category: row.category,
    cover_r2_key: row.cover_r2_key,
    cover_alt: row.cover_alt,
    published_at: row.published_at,
    updated_at: row.updated_at,
  };
}

export interface PublicArticleListResult {
  items: PublicArticleSummary[];
  total: number;
  page: number;
  page_count: number;
  eligible_total: number;
}

/**
 * Published articles, newest first. `items` includes every published article
 * (thin ones render with noindex); `eligible_total` counts only
 * index-eligible articles and drives /cam-nang indexability + sitemap.
 */
export async function listPublishedArticles(
  db: Database,
  filters: { category?: string; page?: number } = {}
): Promise<PublicArticleListResult> {
  const conditions = [eq(articles.status, 'published')];
  if (isArticleCategory(filters.category)) {
    conditions.push(eq(articles.category, filters.category));
  }
  const where = and(...conditions);
  const page = Math.max(1, Math.floor(filters.page ?? 1));

  const [countRows, rows, eligibleRows] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(articles).where(where),
    db
      .select()
      .from(articles)
      .where(where)
      .orderBy(desc(articles.published_at), desc(articles.id))
      .limit(CAM_NANG_PAGE_SIZE)
      .offset((page - 1) * CAM_NANG_PAGE_SIZE),
    listEligibleArticles(db, filters.category && isArticleCategory(filters.category) ? filters.category : undefined),
  ]);

  return {
    items: rows.map(toPublicSummary),
    total: Number(countRows[0]?.count ?? 0),
    page,
    page_count: Math.max(1, Math.ceil(Number(countRows[0]?.count ?? 0) / CAM_NANG_PAGE_SIZE)),
    eligible_total: eligibleRows.length,
  };
}

/** Count of published + index-eligible articles (drives /cam-nang indexability + sitemap). */
export async function countEligibleArticles(db: Database): Promise<number> {
  const rows = await db
    .select({
      status: articles.status,
      excerpt: articles.excerpt,
      body_md: articles.body_md,
      cover_r2_key: articles.cover_r2_key,
      seo_description: articles.seo_description,
    })
    .from(articles)
    .where(eq(articles.status, 'published'));
  return rows.filter((row) => resolveArticleIndexability(row).indexable).length;
}

/**
 * Published + index-eligible articles (thin-content rule), ordered by
 * published_at desc — the sitemap source of truth.
 */
export async function listEligibleArticles(
  db: Database,
  category?: ArticleCategory
): Promise<PublicArticleSummary[]> {
  const conditions = [eq(articles.status, 'published')];
  if (category) conditions.push(eq(articles.category, category));
  const rows = await db
    .select()
    .from(articles)
    .where(and(...conditions))
    .orderBy(desc(articles.published_at), desc(articles.id));
  return rows
    .filter((row) => resolveArticleIndexability(row).indexable)
    .map(toPublicSummary);
}

export interface ArticlePageData {
  article: ArticleRow;
  area: { id: string; slug: string; name: string } | null;
  school: { id: string; slug: string; name: string; short_name: string; area_name: string } | null;
  indexability: ArticleIndexability;
  related: PublicArticleSummary[];
  real_data: {
    area: {
      name: string;
      slug: string;
      listing_count: number;
      median_price_vnd: number | null;
      histogram: { label: string; count: number }[];
    } | null;
    school: {
      name: string;
      short_name: string;
      area_name: string;
      collection_href: string;
      listing_count: number;
    } | null;
  };
}

async function getAreaRealData(
  db: Database,
  areaId: string
): Promise<ArticlePageData['real_data']['area']> {
  const [areaRows, statsRows] = await Promise.all([
    db
      .select({ id: areas.id, slug: areas.slug, name: areas.name })
      .from(areas)
      .where(eq(areas.id, areaId))
      .limit(1),
    db.select().from(areaStats).where(eq(areaStats.area_id, areaId)).limit(1),
  ]);
  const area = areaRows[0];
  if (!area) return null;

  // Real (non-demo) listings only, computed in-process — area count is small.
  const priceRows = await db
    .select({ price_month: listings.price_month })
    .from(listings)
    .where(
      and(
        eq(listings.status, 'active'),
        isNull(listings.deleted_at),
        eq(listings.is_demo, false),
        eq(listings.area_id, areaId)
      )
    );
  const listingCount = priceRows.length;
  const stats = statsRows[0];
  // Hide the whole block when there is no real (non-demo) data at all — never
  // render zeros or "đang cập nhật" placeholders (issue #57 thin-data rule).
  const hasStatsData = (stats?.listing_count ?? 0) > 0;
  if (listingCount === 0 && !hasStatsData) return null;

  const { median_price_vnd } = computeMedianAndHistogram(priceRows.map((r) => r.price_month));
  const median = median_price_vnd ?? stats?.median_price_vnd ?? null;

  let histogram: { label: string; count: number }[] = [];
  if (stats) {
    try {
      const parsed = JSON.parse(stats.histogram_json) as Record<string, number>;
      const labels: Record<string, string> = {
        'duoi-3-trieu': 'Dưới 3 triệu',
        '3-5-trieu': '3 – 5 triệu',
        '5-7-trieu': '5 – 7 triệu',
        'tren-7-trieu': 'Trên 7 triệu',
      };
      histogram = Object.entries(labels).map(([key, label]) => ({
        label,
        count: Number(parsed[key] ?? 0),
      }));
    } catch {
      histogram = [];
    }
  }

  return {
    name: area.name,
    slug: area.slug,
    listing_count: listingCount,
    median_price_vnd: median,
    histogram,
  };
}

const SCHOOL_RADIUS_KM = 3;

async function getSchoolRealData(
  db: Database,
  schoolId: string
): Promise<ArticlePageData['real_data']['school']> {
  const rows = await db
    .select({
      id: schools.id,
      slug: schools.slug,
      name: schools.name,
      short_name: schools.short_name,
      lat: schools.lat,
      lng: schools.lng,
      area_name: areas.name,
    })
    .from(schools)
    .innerJoin(areas, eq(schools.area_id, areas.id))
    .where(eq(schools.id, schoolId))
    .limit(1);
  const school = rows[0];
  if (!school) return null;

  // Count active non-demo listings within SCHOOL_RADIUS_KM of the school.
  const latDelta = SCHOOL_RADIUS_KM / 111.0;
  const lngDelta = SCHOOL_RADIUS_KM / (111.0 * Math.max(0.1, Math.cos((school.lat * Math.PI) / 180)));
  const candidates = await db
    .select({ lat: listings.public_lat, lng: listings.public_lng })
    .from(listings)
    .where(
      and(
        eq(listings.status, 'active'),
        isNull(listings.deleted_at),
        eq(listings.is_demo, false),
        sql`${listings.public_lat} BETWEEN ${school.lat - latDelta} AND ${school.lat + latDelta}`,
        sql`${listings.public_lng} BETWEEN ${school.lng - lngDelta} AND ${school.lng + lngDelta}`
      )
    );
  let count = 0;
  for (const row of candidates) {
    const dLat = ((row.lat - school.lat) * Math.PI) / 180;
    const dLng = ((row.lng - school.lng) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((school.lat * Math.PI) / 180) *
        Math.cos((row.lat * Math.PI) / 180) *
        Math.sin(dLng / 2) ** 2;
    const km = 2 * 6371 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    if (km <= SCHOOL_RADIUS_KM) count++;
  }

  return {
    name: school.name,
    short_name: school.short_name || school.name,
    area_name: school.area_name,
    collection_href: `/phong-tro/gan-${school.slug}`,
    listing_count: count,
  };
}

async function getRelatedArticles(
  db: Database,
  article: ArticleRow,
  limit = 3
): Promise<PublicArticleSummary[]> {
  // Same category first, then same area/school, exclude the article itself and drafts.
  const related = await db
    .select({ ref_kind: articleRelated.ref_kind, ref_id: articleRelated.ref_id })
    .from(articleRelated)
    .where(eq(articleRelated.article_id, article.id));

  const relatedAreaIds = related.filter((r) => r.ref_kind === 'area').map((r) => r.ref_id);
  if (article.area_id) relatedAreaIds.push(article.area_id);
  const relatedSchoolIds = related.filter((r) => r.ref_kind === 'school').map((r) => r.ref_id);
  if (article.school_id) relatedSchoolIds.push(article.school_id);

  const linkConditions = [];
  if (relatedAreaIds.length > 0) {
    linkConditions.push(inArray(articles.area_id, relatedAreaIds));
    const areaRelated = await db
      .select({ article_id: articleRelated.article_id })
      .from(articleRelated)
      .where(and(eq(articleRelated.ref_kind, 'area'), inArray(articleRelated.ref_id, relatedAreaIds)));
    const ids = areaRelated.map((r) => r.article_id).filter((x) => x !== article.id);
    if (ids.length > 0) linkConditions.push(inArray(articles.id, ids));
  }
  if (relatedSchoolIds.length > 0) {
    linkConditions.push(inArray(articles.school_id, relatedSchoolIds));
    const schoolRelated = await db
      .select({ article_id: articleRelated.article_id })
      .from(articleRelated)
      .where(
        and(eq(articleRelated.ref_kind, 'school'), inArray(articleRelated.ref_id, relatedSchoolIds))
      );
    const ids = schoolRelated.map((r) => r.article_id).filter((x) => x !== article.id);
    if (ids.length > 0) linkConditions.push(inArray(articles.id, ids));
  }
  linkConditions.push(eq(articles.category, article.category));

  const rows = await db
    .select()
    .from(articles)
    .where(
      and(
        eq(articles.status, 'published'),
        ne(articles.id, article.id),
        or(...linkConditions)!
      )
    )
    .orderBy(desc(articles.published_at), desc(articles.id))
    .limit(limit * 2);

  // Prefer same category, then fill.
  const sameCategory = rows.filter((r) => r.category === article.category).slice(0, limit);
  const rest = rows.filter(
    (r) => r.category !== article.category && !sameCategory.some((s) => s.id === r.id)
  );
  return [...sameCategory, ...rest].slice(0, limit).map(toPublicSummary);
}

export async function getArticlePageData(
  db: Database,
  slug: string
): Promise<ArticlePageData | null> {
  const article = await getArticleBySlugAnyStatus(db, slug);
  if (!article) return null;

  const [areaRow, schoolRow] = await Promise.all([
    article.area_id
      ? db
          .select({ id: areas.id, slug: areas.slug, name: areas.name })
          .from(areas)
          .where(eq(areas.id, article.area_id))
          .limit(1)
      : Promise.resolve([]),
    article.school_id
      ? db
          .select({
            id: schools.id,
            slug: schools.slug,
            name: schools.name,
            short_name: schools.short_name,
            area_name: areas.name,
          })
          .from(schools)
          .innerJoin(areas, eq(schools.area_id, areas.id))
          .where(eq(schools.id, article.school_id))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const realArea = article.category === 'khu-vuc' && article.area_id
    ? await getAreaRealData(db, article.area_id)
    : null;
  const realSchool =
    article.category === 'gan-truong' && article.school_id
      ? await getSchoolRealData(db, article.school_id)
      : null;

  const related = await getRelatedArticles(db, article);

  return {
    article,
    area: areaRow[0] ?? null,
    school: schoolRow[0] ?? null,
    indexability: resolveArticleIndexability(article),
    related,
    real_data: {
      area: realArea,
      school: realSchool,
    },
  };
}

/** Category counts for the index page filter chips (published only). */
export async function getPublishedCategoryCounts(db: Database): Promise<Record<ArticleCategory, number>> {
  const rows = await db
    .select({ category: articles.category, count: sql<number>`count(*)` })
    .from(articles)
    .where(eq(articles.status, 'published'))
    .groupBy(articles.category);
  const counts: Record<ArticleCategory, number> = { 'khu-vuc': 0, 'gan-truong': 0, 'kinh-nghiem': 0 };
  for (const row of rows) {
    if (isArticleCategory(row.category)) counts[row.category] = Number(row.count);
  }
  return counts;
}

export interface CamNangBacklinkEntry {
  slug: string;
  title: string;
}

export interface CamNangBacklinks {
  areas: Map<string, CamNangBacklinkEntry>;
  schools: Map<string, CamNangBacklinkEntry>;
}

/**
 * Latest published article per area/school (keyed by area/school slug) —
 * powers the collection-page backlinks "Đọc cẩm nang {khu vực/trường}".
 */
export async function getCamNangBacklinksByRef(db: Database): Promise<CamNangBacklinks> {
  const rows = await db
    .select({
      slug: articles.slug,
      title: articles.title,
      area_slug: areas.slug,
      school_slug: schools.slug,
      published_at: articles.published_at,
    })
    .from(articles)
    .leftJoin(areas, eq(articles.area_id, areas.id))
    .leftJoin(schools, eq(articles.school_id, schools.id))
    .where(
      and(
        eq(articles.status, 'published'),
        or(isNotNull(articles.area_id), isNotNull(articles.school_id))!
      )
    )
    .orderBy(desc(articles.published_at));

  const areaMap = new Map<string, CamNangBacklinkEntry>();
  const schoolMap = new Map<string, CamNangBacklinkEntry>();
  for (const row of rows) {
    if (row.area_slug && !areaMap.has(row.area_slug)) {
      areaMap.set(row.area_slug, { slug: row.slug, title: row.title });
    }
    if (row.school_slug && !schoolMap.has(row.school_slug)) {
      schoolMap.set(row.school_slug, { slug: row.slug, title: row.title });
    }
  }
  return { areas: areaMap, schools: schoolMap };
}
