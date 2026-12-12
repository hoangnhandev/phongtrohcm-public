import { and, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import { createDb, type Database } from '@/db';
import { recomputeAreaStats } from '@/db/area-stats';
import {
  areas,
  auditLog,
  listings,
  pageIndexState,
  rateLimits,
  schools,
  sessions,
  settings,
  videos,
  wardArea,
  wards,
} from '@/db/schema';
import { parseAdminSettingsFromRows, type AdminSettingsData } from '@/lib/admin-settings';
import { bumpCacheVersion } from '@/lib/cache-version';
import {
  buildCanonicalAreaUrl,
  submitUrls,
  type IndexNowCtx,
  type IndexNowEnv,
} from '@/lib/indexnow';
import {
  COLLECTION_TYPES,
  PRICE_BANDS,
  toCanonicalAreaSlug,
} from '@/lib/collections';
import {
  computeNextPageIndexState,
  evaluateListingExpiryAction,
  evaluateStorageGuard,
  type StorageGuardStatus,
} from '@/lib/daily-cron-rules';
import { newId } from '@/lib/id';
import { getR2StorageBytes } from '@/server/photos';

export const STORAGE_GUARD_SETTINGS_KEY = 'storage_guard';
export const DAILY_CRON_LAST_RUN_KEY = 'daily_cron_last_run';

export interface DailyCronSummary {
  ran_at: number;
  expiry: {
    needs_confirm_count: number;
    staled_count: number;
    archived_count: number;
    rented_archived_count: number;
  };
  index_rule: {
    evaluated_paths: number;
    indexed_paths: number;
    changed_paths: number;
  };
  area_stats_updated: number;
  storage_guard: StorageGuardStatus;
  cleanup: {
    sessions_deleted: number;
    rate_limits_deleted: number;
  };
}

export interface RunDailyCronOptions {
  nowSec?: number;
  indexNow?: { env: IndexNowEnv; ctx?: IndexNowCtx };
}

async function upsertSetting(db: Database, key: string, value: unknown, nowSec: number) {
  const valueJson = JSON.stringify(value);
  await db
    .insert(settings)
    .values({
      key,
      value_json: valueJson,
      created_at: nowSec,
      updated_at: nowSec,
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: {
        value_json: valueJson,
        updated_at: nowSec,
      },
    })
    .run();
}

async function loadAdminSettings(db: Database): Promise<AdminSettingsData> {
  const rows = await db
    .select({ key: settings.key, value_json: settings.value_json })
    .from(settings)
    .all();
  return parseAdminSettingsFromRows(rows);
}

/**
 * Step 1: Listing expiry (14d needs_confirm, 21d stale, 60d archive) and rented archive (60d).
 */
async function runExpiryJob(
  db: Database,
  expiryDays: AdminSettingsData['expiryDays'],
  nowSec: number
): Promise<{
  summary: DailyCronSummary['expiry'];
  touchedAreaIds: Set<string>;
}> {
  const candidates = await db
    .select({
      id: listings.id,
      status: listings.status,
      area_id: listings.area_id,
      available_confirmed_at: listings.available_confirmed_at,
      published_at: listings.published_at,
      created_at: listings.created_at,
      updated_at: listings.updated_at,
      deleted_at: listings.deleted_at,
    })
    .from(listings)
    .where(
      and(
        inArray(listings.status, ['active', 'stale', 'rented']),
        isNull(listings.deleted_at)
      )
    )
    .all();

  let needsConfirmCount = 0;
  let staledCount = 0;
  let archivedCount = 0;
  let rentedArchivedCount = 0;
  const touchedAreaIds = new Set<string>();

  for (const row of candidates) {
    const action = evaluateListingExpiryAction(row, expiryDays, nowSec);
    if (action === 'needs_confirm') {
      needsConfirmCount += 1;
      continue;
    }

    if (action === 'stale') {
      await db
        .update(listings)
        .set({ status: 'stale', updated_at: nowSec })
        .where(eq(listings.id, row.id))
        .run();

      await db
        .insert(auditLog)
        .values({
          id: newId(),
          actor_user_id: null,
          actor_ip_hash: null,
          action: 'cron_listing_stale',
          entity: 'listing',
          entity_id: row.id,
          diff_json: JSON.stringify({ from: row.status, to: 'stale' }),
          at: nowSec,
          created_at: nowSec,
          updated_at: nowSec,
        })
        .run();

      staledCount += 1;
      touchedAreaIds.add(row.area_id);
      continue;
    }

    if (action === 'archive') {
      await db
        .update(listings)
        .set({ status: 'archived', updated_at: nowSec })
        .where(eq(listings.id, row.id))
        .run();

      await db
        .insert(auditLog)
        .values({
          id: newId(),
          actor_user_id: null,
          actor_ip_hash: null,
          action: 'cron_listing_archive',
          entity: 'listing',
          entity_id: row.id,
          diff_json: JSON.stringify({ from: row.status, to: 'archived' }),
          at: nowSec,
          created_at: nowSec,
          updated_at: nowSec,
        })
        .run();

      archivedCount += 1;
      if (row.status === 'rented') {
        rentedArchivedCount += 1;
      }
      if (row.status === 'active') {
        touchedAreaIds.add(row.area_id);
      }
    }
  }

  return {
    summary: {
      needs_confirm_count: needsConfirmCount,
      staled_count: staledCount,
      archived_count: archivedCount,
      rented_archived_count: rentedArchivedCount,
    },
    touchedAreaIds,
  };
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Step 2: Recompute `page_index_state` for area, ward, school, price, and type×area pages.
 * Only real active listings (`status = 'active'`, `is_demo = 0`, `deleted_at IS NULL`) count.
 */
async function runIndexRuleJob(
  db: Database,
  indexRule: AdminSettingsData['indexRule'],
  nowSec: number
): Promise<DailyCronSummary['index_rule']> {
  const [allAreas, allWards, allWardAreas, allSchools, realActiveListings, existingStates] =
    await Promise.all([
      db.select({ id: areas.id, slug: areas.slug }).from(areas).all(),
      db.select({ id: wards.id, slug: wards.slug }).from(wards).all(),
      db.select({ ward_id: wardArea.ward_id, area_id: wardArea.area_id }).from(wardArea).all(),
      db
        .select({
          id: schools.id,
          slug: schools.slug,
          lat: schools.lat,
          lng: schools.lng,
        })
        .from(schools)
        .all(),
      db
        .select({
          area_id: listings.area_id,
          ward_id: listings.ward_id,
          type: listings.type,
          price_month: listings.price_month,
          public_lat: listings.public_lat,
          public_lng: listings.public_lng,
        })
        .from(listings)
        .where(
          and(
            eq(listings.status, 'active'),
            eq(listings.is_demo, false),
            isNull(listings.deleted_at)
          )
        )
        .all(),
      db.select().from(pageIndexState).all(),
    ]);

  const areaById = new Map(allAreas.map((a) => [a.id, a]));
  const wardById = new Map(allWards.map((w) => [w.id, w]));
  const existingByPath = new Map(existingStates.map((row) => [row.path, row]));

  const areaCounts = new Map<string, number>();
  const wardCounts = new Map<string, number>();
  const typeAreaCounts = new Map<string, number>();
  const priceBandCounts = new Map<string, number>();

  for (const band of Object.values(PRICE_BANDS)) {
    priceBandCounts.set(band.slug, 0);
  }

  for (const item of realActiveListings) {
    areaCounts.set(item.area_id, (areaCounts.get(item.area_id) ?? 0) + 1);
    wardCounts.set(item.ward_id, (wardCounts.get(item.ward_id) ?? 0) + 1);
    const typeKey = `${item.type}:${item.area_id}`;
    typeAreaCounts.set(typeKey, (typeAreaCounts.get(typeKey) ?? 0) + 1);

    for (const band of Object.values(PRICE_BANDS)) {
      const minOk = band.price_min === undefined || item.price_month >= band.price_min;
      const maxOk = band.price_max === undefined || item.price_month <= band.price_max;
      if (minOk && maxOk) {
        priceBandCounts.set(band.slug, (priceBandCounts.get(band.slug) ?? 0) + 1);
      }
    }
  }

  const targets: Array<{ path: string; kind: string; realCount: number }> = [];

  // 1. Area pages
  for (const area of allAreas) {
    const canonicalSlug = toCanonicalAreaSlug(area.slug);
    targets.push({
      path: `/phong-tro/${canonicalSlug}`,
      kind: 'area',
      realCount: areaCounts.get(area.id) ?? 0,
    });

    // 2. Type × area pages
    for (const typeCfg of Object.values(COLLECTION_TYPES)) {
      const count = typeCfg.dbType
        ? (typeAreaCounts.get(`${typeCfg.dbType}:${area.id}`) ?? 0)
        : 0;
      targets.push({
        path: `/${typeCfg.slug}/${canonicalSlug}`,
        kind: 'type_area',
        realCount: count,
      });
    }
  }

  // 3. Ward pages
  for (const link of allWardAreas) {
    const area = areaById.get(link.area_id);
    const ward = wardById.get(link.ward_id);
    if (!area || !ward) continue;
    targets.push({
      path: `/phong-tro/${toCanonicalAreaSlug(area.slug)}/${ward.slug}`,
      kind: 'ward',
      realCount: wardCounts.get(ward.id) ?? 0,
    });
  }

  // 4. School pages (within 3 km radius, matching SPEC §9.1)
  for (const school of allSchools) {
    let count = 0;
    for (const item of realActiveListings) {
      if (haversineKm(school.lat, school.lng, item.public_lat, item.public_lng) <= 3) {
        count += 1;
      }
    }
    targets.push({
      path: `/phong-tro/gan-${school.slug}`,
      kind: 'school',
      realCount: count,
    });
  }

  // 5. Price band pages per area (/phong-tro/<area>/<band>)
  for (const area of allAreas) {
    for (const band of Object.values(PRICE_BANDS)) {
      let count = 0;
      for (const item of realActiveListings) {
        if (item.area_id !== area.id) continue;
        if (
          (band.price_min == null || item.price_month >= band.price_min) &&
          (band.price_max == null || item.price_month <= band.price_max)
        ) {
          count += 1;
        }
      }
      targets.push({
        path: `/phong-tro/${area.slug}/${band.slug}`,
        kind: 'price',
        realCount: count,
      });
    }
  }

  let indexedPaths = 0;
  let changedPaths = 0;

  for (const target of targets) {
    const prev = existingByPath.get(target.path) ?? null;
    const next = computeNextPageIndexState(
      prev
        ? {
            state: prev.state,
            streak_days: prev.streak_days,
            override: prev.override,
          }
        : null,
      target.realCount,
      indexRule
    );

    if (next.effective_state === 'index') {
      indexedPaths += 1;
    }
    if (next.changed || (prev && prev.real_count !== target.realCount)) {
      changedPaths += 1;
    }

    await db
      .insert(pageIndexState)
      .values({
        path: target.path,
        kind: target.kind,
        real_count: target.realCount,
        state: next.state,
        streak_days: next.streak_days,
        override: next.override,
        created_at: prev?.created_at ?? nowSec,
        updated_at: nowSec,
      })
      .onConflictDoUpdate({
        target: pageIndexState.path,
        set: {
          kind: target.kind,
          real_count: target.realCount,
          state: next.state,
          streak_days: next.streak_days,
          updated_at: nowSec,
        },
      })
      .run();
  }

  return {
    evaluated_paths: targets.length,
    indexed_paths: indexedPaths,
    changed_paths: changedPaths,
  };
}

/**
 * Step 4: Storage guard — sum R2 tracked photo bytes + video bytes, persist warning/block flags.
 */
async function runStorageGuardJob(db: Database, nowSec: number): Promise<StorageGuardStatus> {
  const [photoBytes, videoRow] = await Promise.all([
    getR2StorageBytes(db),
    db
      .select({ total: sql<number>`COALESCE(SUM(${videos.size_bytes}), 0)` })
      .from(videos)
      .get(),
  ]);

  const videoBytes = Number(videoRow?.total ?? 0);
  const status = evaluateStorageGuard(photoBytes + videoBytes, nowSec);
  await upsertSetting(db, STORAGE_GUARD_SETTINGS_KEY, status, nowSec);
  return status;
}

/**
 * Step 5: Session and rate-limit cleanup.
 */
async function runCleanupJob(
  db: Database,
  nowSec: number
): Promise<DailyCronSummary['cleanup']> {
  const expiredSessions = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(lte(sessions.expires_at, nowSec))
    .all();

  if (expiredSessions.length > 0) {
    await db.delete(sessions).where(lte(sessions.expires_at, nowSec)).run();
  }

  const expiredRateLimits = await db
    .select({ key: rateLimits.key })
    .from(rateLimits)
    .where(lte(rateLimits.reset_at, nowSec))
    .all();

  if (expiredRateLimits.length > 0) {
    await db.delete(rateLimits).where(lte(rateLimits.reset_at, nowSec)).run();
  }

  return {
    sessions_deleted: expiredSessions.length,
    rate_limits_deleted: expiredRateLimits.length,
  };
}

/**
 * Executes all daily cron jobs in order:
 * 1. Expiry (14/21/60) & rented archive (60)
 * 2. Index rule (`page_index_state` with streak, hysteresis, override)
 * 3. Area stats rollup (`area_stats`)
 * 4. Storage guard (`settings.storage_guard`)
 * 5. Session & rate_limits cleanup
 * 6. Cache version bump if any active listings transitioned
 * 7. Persist run summary in `settings.daily_cron_last_run`
 */
export async function runDailyCron(
  db: Database,
  options: RunDailyCronOptions = {}
): Promise<DailyCronSummary> {
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const adminSettings = await loadAdminSettings(db);

  const { summary: expirySummary, touchedAreaIds } = await runExpiryJob(
    db,
    adminSettings.expiryDays,
    nowSec
  );

  const indexSummary = await runIndexRuleJob(db, adminSettings.indexRule, nowSec);
  const areaStatsMap = await recomputeAreaStats(db);
  const storageGuard = await runStorageGuardJob(db, nowSec);
  const cleanup = await runCleanupJob(db, nowSec);

  if (touchedAreaIds.size > 0) {
    const areaRows = await db
      .select({ id: areas.id, slug: areas.slug })
      .from(areas)
      .where(inArray(areas.id, Array.from(touchedAreaIds)))
      .all();
    const indexNowUrls: string[] = [];
    for (const area of areaRows) {
      await bumpCacheVersion(db, { areaId: area.slug });
      indexNowUrls.push(buildCanonicalAreaUrl(area.slug));
    }
    await bumpCacheVersion(db);
    if (options?.indexNow) {
      submitUrls(indexNowUrls, options.indexNow.env, options.indexNow.ctx);
    }
  }

  const summary: DailyCronSummary = {
    ran_at: nowSec,
    expiry: expirySummary,
    index_rule: indexSummary,
    area_stats_updated: areaStatsMap.size,
    storage_guard: storageGuard,
    cleanup,
  };

  await upsertSetting(db, DAILY_CRON_LAST_RUN_KEY, summary, nowSec);

  return summary;
}

export async function runDailyCronFromEnv(
  env: { DB: D1Database; APP_ENV?: string; INDEXNOW_KEY?: string },
  options: { scheduledTime?: number; ctx?: IndexNowCtx } = {}
): Promise<DailyCronSummary> {
  const db = createDb(env.DB);
  const nowSec =
    typeof options.scheduledTime === 'number' && options.scheduledTime > 0
      ? Math.floor(options.scheduledTime / 1000)
      : Math.floor(Date.now() / 1000);
  return runDailyCron(db, {
    nowSec,
    indexNow: { env, ctx: options.ctx },
  });
}
