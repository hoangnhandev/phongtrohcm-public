import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { AREAS_SEED } from './data/geo-areas';
import { SCHOOLS_SEED } from './data/geo-schools';
import { WARDS_SEED } from './data/geo-wards';
import { areas, schools, wardArea, wards } from './schema';

export interface GeoSeedCounts {
  areas: number;
  wards: number;
  wardArea: number;
  schools: number;
}

/**
 * Idempotently upsert all 22 areas, 2025 wards, ward_area mappings, and schools.
 * Works with any Drizzle SQLite database (D1 or better-sqlite3).
 */
export async function seedGeo<
  TResult extends 'sync' | 'async',
  TRunResult,
  TSchema extends Record<string, unknown>,
>(db: BaseSQLiteDatabase<TResult, TRunResult, TSchema>): Promise<GeoSeedCounts> {
  const now = Date.now();

  for (const area of AREAS_SEED) {
    await db
      .insert(areas)
      .values({ ...area, seo_intro: null, created_at: now, updated_at: now })
      .onConflictDoUpdate({
        target: areas.id,
        set: {
          slug: area.slug,
          name: area.name,
          kind: area.kind,
          centroid_lat: area.centroid_lat,
          centroid_lng: area.centroid_lng,
          updated_at: now,
        },
      });
  }

  let wardAreaCount = 0;
  for (const ward of WARDS_SEED) {
    await db
      .insert(wards)
      .values({
        id: ward.id,
        slug: ward.slug,
        name: ward.name,
        centroid_lat: ward.centroid_lat,
        centroid_lng: ward.centroid_lng,
        source_url: ward.source_url,
        created_at: now,
        updated_at: now,
      })
      .onConflictDoUpdate({
        target: wards.id,
        set: {
          slug: ward.slug,
          name: ward.name,
          centroid_lat: ward.centroid_lat,
          centroid_lng: ward.centroid_lng,
          source_url: ward.source_url,
          updated_at: now,
        },
      });

    for (const areaId of ward.area_ids) {
      await db
        .insert(wardArea)
        .values({ ward_id: ward.id, area_id: areaId, created_at: now, updated_at: now })
        .onConflictDoUpdate({
          target: [wardArea.ward_id, wardArea.area_id],
          set: { updated_at: now },
        });
      wardAreaCount++;
    }
  }

  for (const school of SCHOOLS_SEED) {
    await db
      .insert(schools)
      .values({ ...school, created_at: now, updated_at: now })
      .onConflictDoUpdate({
        target: schools.id,
        set: {
          slug: school.slug,
          name: school.name,
          short_name: school.short_name,
          lat: school.lat,
          lng: school.lng,
          area_id: school.area_id,
          source_url: school.source_url,
          updated_at: now,
        },
      });
  }

  return {
    areas: AREAS_SEED.length,
    wards: WARDS_SEED.length,
    wardArea: wardAreaCount,
    schools: SCHOOLS_SEED.length,
  };
}

function sqlStr(v: string): string {
  return `'${v.replace(/'/g, "''")}'`;
}

function sqlStrOrNull(v: string | null): string {
  return v === null ? 'NULL' : sqlStr(v);
}

/** Build idempotent SQL for wrangler d1 execute. */
export function buildGeoSeedSql(): string {
  const now = Date.now();
  const lines: string[] = [];

  for (const a of AREAS_SEED) {
    lines.push(
      `INSERT INTO areas (id, slug, name, kind, centroid_lat, centroid_lng, seo_intro, created_at, updated_at) VALUES (${sqlStr(a.id)}, ${sqlStr(a.slug)}, ${sqlStr(a.name)}, ${sqlStr(a.kind)}, ${a.centroid_lat}, ${a.centroid_lng}, NULL, ${now}, ${now}) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, name=excluded.name, kind=excluded.kind, centroid_lat=excluded.centroid_lat, centroid_lng=excluded.centroid_lng, updated_at=excluded.updated_at;`
    );
  }

  for (const w of WARDS_SEED) {
    lines.push(
      `INSERT INTO wards (id, slug, name, centroid_lat, centroid_lng, source_url, created_at, updated_at) VALUES (${sqlStr(w.id)}, ${sqlStr(w.slug)}, ${sqlStr(w.name)}, ${w.centroid_lat}, ${w.centroid_lng}, ${sqlStr(w.source_url)}, ${now}, ${now}) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, name=excluded.name, centroid_lat=excluded.centroid_lat, centroid_lng=excluded.centroid_lng, source_url=excluded.source_url, updated_at=excluded.updated_at;`
    );
    for (const areaId of w.area_ids) {
      lines.push(
        `INSERT INTO ward_area (ward_id, area_id, created_at, updated_at) VALUES (${sqlStr(w.id)}, ${sqlStr(areaId)}, ${now}, ${now}) ON CONFLICT(ward_id, area_id) DO UPDATE SET updated_at=excluded.updated_at;`
      );
    }
  }

  for (const s of SCHOOLS_SEED) {
    lines.push(
      `INSERT INTO schools (id, slug, name, short_name, lat, lng, area_id, source_url, created_at, updated_at) VALUES (${sqlStr(s.id)}, ${sqlStr(s.slug)}, ${sqlStr(s.name)}, ${sqlStr(s.short_name)}, ${s.lat}, ${s.lng}, ${sqlStr(s.area_id)}, ${sqlStrOrNull(s.source_url)}, ${now}, ${now}) ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, name=excluded.name, short_name=excluded.short_name, lat=excluded.lat, lng=excluded.lng, area_id=excluded.area_id, source_url=excluded.source_url, updated_at=excluded.updated_at;`
    );
  }

  return lines.join('\n');
}

const isMain = process.argv[1]?.endsWith('seed-geo.ts');
if (isMain) {
  const remote = process.argv.includes('--remote');
  const envIdx = process.argv.indexOf('--env');
  const cliEnv = envIdx !== -1 ? process.argv[envIdx + 1] : undefined;

  const outDir = resolve('.wrangler');
  mkdirSync(outDir, { recursive: true });
  const sqlPath = resolve(outDir, 'seed-geo.sql');
  writeFileSync(sqlPath, buildGeoSeedSql(), 'utf8');

  const dbName = cliEnv === 'staging' ? 'phongtrohcm-db-staging' : 'phongtrohcm-db';
  const wranglerArgs = [
    'wrangler',
    'd1',
    'execute',
    dbName,
    remote ? '--remote' : '--local',
    ...(cliEnv ? ['--env', cliEnv] : []),
    `--file=${sqlPath}`,
  ];

  execFileSync('npx', wranglerArgs, {
    stdio: 'inherit',
  });

  const wardAreaTotal = WARDS_SEED.reduce((acc, w) => acc + w.area_ids.length, 0);
  console.log(
    `Geo seed complete: areas=${AREAS_SEED.length}, wards=${WARDS_SEED.length}, ward_area=${wardAreaTotal}, schools=${SCHOOLS_SEED.length}`
  );
}
