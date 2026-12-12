import { asc, eq } from 'drizzle-orm';
import type { Database } from './index';
import { areas, rateLimits, schools, settings, wardArea, wards } from './schema';

/** Read a JSON-encoded setting by key, returning fallback if absent. */
export async function getSetting<T>(db: Database, key: string, fallback: T): Promise<T> {
  const row = await db.select().from(settings).where(eq(settings.key, key)).get();
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

/** Upsert a JSON-encoded setting by key. */
export async function setSetting<T>(db: Database, key: string, value: T): Promise<void> {
  const now = Date.now();
  const valueJson = JSON.stringify(value);
  await db
    .insert(settings)
    .values({ key, value_json: valueJson, created_at: now, updated_at: now })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value_json: valueJson, updated_at: now },
    });
}

/**
 * Increment and check a fixed-window rate limit counter in D1.
 * Returns whether the request is allowed and the remaining quota.
 */
export async function checkRateLimit(
  db: Database,
  key: string,
  limit: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
  const now = Date.now();
  const existing = await db.select().from(rateLimits).where(eq(rateLimits.key, key)).get();

  if (!existing || existing.reset_at <= now) {
    const resetAt = now + windowMs;
    await db
      .insert(rateLimits)
      .values({ key, count: 1, reset_at: resetAt, created_at: now, updated_at: now })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: { count: 1, reset_at: resetAt, updated_at: now },
      });
    return { allowed: true, remaining: Math.max(0, limit - 1), resetAt };
  }

  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: existing.reset_at };
  }

  const nextCount = existing.count + 1;
  await db
    .update(rateLimits)
    .set({ count: nextCount, updated_at: now })
    .where(eq(rateLimits.key, key));

  return {
    allowed: true,
    remaining: Math.max(0, limit - nextCount),
    resetAt: existing.reset_at,
  };
}

/** List all 22 HCMC areas ordered by name. */
export async function listAreas(db: Database) {
  return db.select().from(areas).orderBy(asc(areas.name)).all();
}

/** Find a single area by slug. */
export async function findAreaBySlug(db: Database, slug: string) {
  return db.select().from(areas).where(eq(areas.slug, slug)).get();
}

/** List wards belonging to an area via ward_area. */
export async function listWardsByArea(db: Database, areaId: string) {
  return db
    .select({
      id: wards.id,
      slug: wards.slug,
      name: wards.name,
      centroid_lat: wards.centroid_lat,
      centroid_lng: wards.centroid_lng,
      source_url: wards.source_url,
    })
    .from(wardArea)
    .innerJoin(wards, eq(wardArea.ward_id, wards.id))
    .where(eq(wardArea.area_id, areaId))
    .orderBy(asc(wards.name))
    .all();
}

/** List schools in an area. */
export async function listSchoolsByArea(db: Database, areaId: string) {
  return db
    .select()
    .from(schools)
    .where(eq(schools.area_id, areaId))
    .orderBy(asc(schools.short_name))
    .all();
}
