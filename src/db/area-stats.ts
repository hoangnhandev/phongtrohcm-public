import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from './index';
import { areas, areaStats, listings } from './schema';

export interface PriceHistogram {
  'duoi-3-trieu': number;
  '3-5-trieu': number;
  '5-7-trieu': number;
  'tren-7-trieu': number;
}

export interface AreaStatsSummary {
  count: number;
  median_price: number | null;
  histogram: PriceHistogram;
  computed_at: number;
}

export function emptyHistogram(): PriceHistogram {
  return {
    'duoi-3-trieu': 0,
    '3-5-trieu': 0,
    '5-7-trieu': 0,
    'tren-7-trieu': 0,
  };
}

export function computeMedianAndHistogram(prices: number[]): {
  count: number;
  median_price_vnd: number | null;
  histogram: PriceHistogram;
} {
  const histogram = emptyHistogram();
  if (prices.length === 0) {
    return { count: 0, median_price_vnd: null, histogram };
  }

  const sorted = [...prices].sort((a, b) => a - b);
  for (const p of sorted) {
    if (p < 3_000_000) {
      histogram['duoi-3-trieu'] += 1;
    } else if (p < 5_000_000) {
      histogram['3-5-trieu'] += 1;
    } else if (p <= 7_000_000) {
      histogram['5-7-trieu'] += 1;
    } else {
      histogram['tren-7-trieu'] += 1;
    }
  }

  const n = sorted.length;
  const mid = Math.floor(n / 2);
  const median_price_vnd =
    n % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);

  return { count: n, median_price_vnd, histogram };
}

export function parseHistogramJson(raw: string): PriceHistogram {
  const fallback = emptyHistogram();
  try {
    const parsed = JSON.parse(raw) as Partial<PriceHistogram>;
    return {
      'duoi-3-trieu': Number(parsed['duoi-3-trieu'] ?? 0),
      '3-5-trieu': Number(parsed['3-5-trieu'] ?? 0),
      '5-7-trieu': Number(parsed['5-7-trieu'] ?? 0),
      'tren-7-trieu': Number(parsed['tren-7-trieu'] ?? 0),
    };
  } catch {
    return fallback;
  }
}

/**
 * Idempotently recomputes `area_stats` for all areas (or a single `areaId`).
 * Counts ONLY `status = 'active'`, `deleted_at IS NULL`, and `is_demo = false`.
 */
export async function recomputeAreaStats(
  db: Database,
  areaId?: string
): Promise<Map<string, AreaStatsSummary>> {
  const now = Math.floor(Date.now() / 1000);
  const targetAreas = areaId
    ? await db.select({ id: areas.id }).from(areas).where(eq(areas.id, areaId)).all()
    : await db.select({ id: areas.id }).from(areas).all();

  const listingConditions = [
    eq(listings.status, 'active'),
    isNull(listings.deleted_at),
    eq(listings.is_demo, false),
  ];
  if (areaId) {
    listingConditions.push(eq(listings.area_id, areaId));
  }

  const rows = await db
    .select({
      area_id: listings.area_id,
      price_month: listings.price_month,
    })
    .from(listings)
    .where(and(...listingConditions))
    .all();

  const pricesByArea = new Map<string, number[]>();
  for (const r of rows) {
    const arr = pricesByArea.get(r.area_id) ?? [];
    arr.push(r.price_month);
    pricesByArea.set(r.area_id, arr);
  }

  const result = new Map<string, AreaStatsSummary>();

  for (const area of targetAreas) {
    const prices = pricesByArea.get(area.id) ?? [];
    const { count, median_price_vnd, histogram } = computeMedianAndHistogram(prices);
    const histogramJson = JSON.stringify(histogram);

    await db
      .insert(areaStats)
      .values({
        area_id: area.id,
        listing_count: count,
        median_price_vnd,
        histogram_json: histogramJson,
        computed_at: now,
      })
      .onConflictDoUpdate({
        target: areaStats.area_id,
        set: {
          listing_count: count,
          median_price_vnd,
          histogram_json: histogramJson,
          computed_at: now,
        },
      })
      .run();

    result.set(area.id, {
      count,
      median_price: median_price_vnd,
      histogram,
      computed_at: now,
    });
  }

  return result;
}

/**
 * Fetches precomputed stats for `areaId`. If no row exists yet, recomputes once and upserts.
 */
export async function getAreaStats(db: Database, areaId: string): Promise<AreaStatsSummary | null> {
  const row = await db.select().from(areaStats).where(eq(areaStats.area_id, areaId)).get();
  if (row) {
    return {
      count: row.listing_count,
      median_price: row.median_price_vnd,
      histogram: parseHistogramJson(row.histogram_json),
      computed_at: row.computed_at,
    };
  }

  const computed = await recomputeAreaStats(db, areaId);
  return computed.get(areaId) ?? null;
}

/**
 * Generates an idempotent SQLite/D1 SQL statement that recomputes `area_stats`
 * for all areas, counting only active, non-deleted, non-demo listings.
 */
export function buildAreaStatsRecomputeSql(now = Math.floor(Date.now() / 1000)): string {
  return `INSERT INTO area_stats (area_id, listing_count, median_price_vnd, histogram_json, computed_at)
WITH real_active AS (
  SELECT area_id, price_month
  FROM listings
  WHERE status = 'active' AND deleted_at IS NULL AND is_demo = 0
),
ranked AS (
  SELECT
    area_id,
    price_month,
    ROW_NUMBER() OVER (PARTITION BY area_id ORDER BY price_month ASC) AS rn,
    COUNT(*) OVER (PARTITION BY area_id) AS cnt
  FROM real_active
),
medians AS (
  SELECT
    area_id,
    CAST(ROUND(AVG(price_month)) AS INTEGER) AS median_price_vnd
  FROM ranked
  WHERE rn IN ((cnt + 1) / 2, (cnt + 2) / 2)
  GROUP BY area_id
),
hist AS (
  SELECT
    area_id,
    COUNT(*) AS listing_count,
    SUM(CASE WHEN price_month < 3000000 THEN 1 ELSE 0 END) AS b1,
    SUM(CASE WHEN price_month >= 3000000 AND price_month < 5000000 THEN 1 ELSE 0 END) AS b2,
    SUM(CASE WHEN price_month >= 5000000 AND price_month <= 7000000 THEN 1 ELSE 0 END) AS b3,
    SUM(CASE WHEN price_month > 7000000 THEN 1 ELSE 0 END) AS b4
  FROM real_active
  GROUP BY area_id
)
SELECT
  a.id AS area_id,
  COALESCE(h.listing_count, 0) AS listing_count,
  m.median_price_vnd AS median_price_vnd,
  json_object(
    'duoi-3-trieu', COALESCE(h.b1, 0),
    '3-5-trieu', COALESCE(h.b2, 0),
    '5-7-trieu', COALESCE(h.b3, 0),
    'tren-7-trieu', COALESCE(h.b4, 0)
  ) AS histogram_json,
  ${now} AS computed_at
FROM areas a
LEFT JOIN hist h ON h.area_id = a.id
LEFT JOIN medians m ON m.area_id = a.id
ON CONFLICT(area_id) DO UPDATE SET
  listing_count = excluded.listing_count,
  median_price_vnd = excluded.median_price_vnd,
  histogram_json = excluded.histogram_json,
  computed_at = excluded.computed_at;`;
}
