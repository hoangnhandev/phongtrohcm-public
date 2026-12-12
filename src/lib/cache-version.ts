import { eq } from 'drizzle-orm';
import type { Database } from '@/db';
import { settings } from '@/db/schema/system';

export const CACHE_VERSION_SETTINGS_KEY = 'cache_version';

export interface CacheVersionState {
  global: number;
  areas: Record<string, number>;
}

export const DEFAULT_CACHE_VERSION_STATE: CacheVersionState = {
  global: 1,
  areas: {},
};

export function parseCacheVersionState(raw: string | null | undefined): CacheVersionState {
  if (!raw) return { global: 1, areas: {} };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return { global: 1, areas: {} };
    }
    const obj = parsed as Record<string, unknown>;
    const global =
      typeof obj.global === 'number' && Number.isFinite(obj.global) && obj.global >= 1
        ? Math.floor(obj.global)
        : 1;
    const areas: Record<string, number> = {};
    if (obj.areas && typeof obj.areas === 'object' && !Array.isArray(obj.areas)) {
      for (const [k, v] of Object.entries(obj.areas as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          areas[k] = Math.floor(v);
        }
      }
    }
    return { global, areas };
  } catch {
    return { global: 1, areas: {} };
  }
}

export async function getCacheVersionState(db: Database): Promise<CacheVersionState> {
  try {
    const rows = await db
      .select({ value_json: settings.value_json })
      .from(settings)
      .where(eq(settings.key, CACHE_VERSION_SETTINGS_KEY))
      .limit(1);
    return parseCacheVersionState(rows[0]?.value_json);
  } catch {
    return { global: 1, areas: {} };
  }
}

export interface BumpCacheVersionOptions {
  /** Optional area slug, ID, or path segment (e.g. 'binh-thanh', 'area-go-vap', 'area-quan-1', 'quan-1') to bump in addition to global. */
  areaId?: string | null;
}

/**
 * Canonicalize any area identifier (DB id like `area-go-vap` or `area-quan-1`,
 * slug like `go-vap` or `quan-1`, or URL segment like `quan-go-vap`) into the
 * single area cache key used by both `bumpCacheVersion` and `resolveCacheVersionToken`.
 */
export function normalizeAreaCacheKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let key = raw.trim().toLowerCase();
  if (!key) return null;
  if (key.startsWith('area-')) {
    key = key.slice('area-'.length);
  } else if (key.startsWith('area_')) {
    key = key.slice('area_'.length);
  }
  if (key.startsWith('quan-')) {
    key = key.slice('quan-'.length);
  }
  return key || null;
}

/**
 * Increment the edge HTML cache version in D1 `settings` (`key = 'cache_version'`).
 * Always bumps `global` so home and cross-area pages invalidate; when `areaId` is
 * provided, also bumps `areas[normalizeAreaCacheKey(areaId)]` so that area's
 * collection pages invalidate without purging unrelated areas.
 */
export async function bumpCacheVersion(
  db: Database,
  options: BumpCacheVersionOptions = {}
): Promise<CacheVersionState> {
  const current = await getCacheVersionState(db);
  const next: CacheVersionState = {
    global: current.global + 1,
    areas: { ...current.areas },
  };

  const areaKey = normalizeAreaCacheKey(options.areaId);
  if (areaKey) {
    next.areas[areaKey] = (next.areas[areaKey] ?? 0) + 1;
  }

  const now = Math.floor(Date.now() / 1000);
  const valueJson = JSON.stringify(next);

  await db
    .insert(settings)
    .values({
      key: CACHE_VERSION_SETTINGS_KEY,
      value_json: valueJson,
      created_at: now,
      updated_at: now,
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: {
        value_json: valueJson,
        updated_at: now,
      },
    });

  return next;
}
