import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildAreaStatsRecomputeSql,
  computeMedianAndHistogram,
  getAreaStats,
  recomputeAreaStats,
} from '@/db/area-stats';
import type { Database as AppDatabase } from '@/db/index';
import * as schema from '@/db/schema';
import { buildGeoSeedSql } from '@/db/seed-geo';
import { apiApp } from '@/server/app';
import {
  parseSearchParams,
  searchListings,
  SearchValidationError,
} from '@/server/listings-search';

function applyMigrations(sqlite: Database.Database) {
  const dir = resolve('drizzle');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sqlText = readFileSync(resolve(dir, file), 'utf8');
    const statements = sqlText
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      sqlite.exec(stmt);
    }
  }
}

describe('T06 listing search service, area_stats, and query plans', () => {
  let sqlite: Database.Database;
  let db: AppDatabase;
  let btSchoolSlug = '';

  beforeAll(() => {
    sqlite = new Database(':memory:');
    sqlite.pragma('foreign_keys = ON');
    applyMigrations(sqlite);
    sqlite.exec(buildGeoSeedSql());

    const now = 1_750_000_000;

    // Users: admin, verified self-landlord, unverified self-landlord
    sqlite.exec(`
      INSERT INTO users (id, phone_e164, display_name, role, status, created_at, updated_at) VALUES
        ('usr_admin', '+84976701703', 'Nhân Admin', 'admin', 'active', ${now}, ${now}),
        ('usr_owner_v', '+84901000001', 'Chủ Verified', 'landlord', 'active', ${now}, ${now}),
        ('usr_owner_u', '+84901000002', 'Chủ Unverified', 'landlord', 'active', ${now}, ${now});

      INSERT INTO landlord_profiles (user_id, public_name, call_phone, verified_level, is_demo, created_at, updated_at) VALUES
        ('usr_owner_v', 'Anh Minh', '0901000001', 'owner', 0, ${now}, ${now}),
        ('usr_owner_u', 'Chị Hoa', '0901000002', 'none', 0, ${now}, ${now});

      INSERT INTO partners (id, slug, name, display_name, coverage_area_ids_json, private_phone_e164, private_note, status, is_demo, created_by, created_at, updated_at) VALUES
        ('prt_1', 'royal-home', 'Royal Home', 'Royal Home SG', '["area-binh-thanh"]', '+84999888777', 'SECRET_PARTNER_NOTE', 'active', 0, 'usr_admin', ${now}, ${now});
    `);

    // Pick known wards & school from seed
    const btWard = sqlite
      .prepare(`SELECT w.id, w.slug FROM wards w JOIN ward_area wa ON wa.ward_id = w.id WHERE wa.area_id = 'area-binh-thanh' LIMIT 1`)
      .get() as { id: string; slug: string };
    const q10Ward = sqlite
      .prepare(`SELECT w.id, w.slug FROM wards w JOIN ward_area wa ON wa.ward_id = w.id WHERE wa.area_id = 'area-quan-10' LIMIT 1`)
      .get() as { id: string; slug: string };
    const hutech = sqlite
      .prepare(`SELECT id, slug, lat, lng FROM schools WHERE area_id = 'area-binh-thanh' LIMIT 1`)
      .get() as { id: string; slug: string; lat: number; lng: number };
    btSchoolSlug = hutech.slug;

    // Insert 7 listings covering all filters, sorts, demo flag, deleted/draft status, and school radius
    const insertListing = sqlite.prepare(`
      INSERT INTO listings (
        id, public_id, slug, owner_kind, partner_id, landlord_id, created_by,
        status, type, title, description, area_m2, max_occupants, furniture,
        price_month, ward_id, area_id, street, house_number, hide_house_number,
        lat, lng, public_lat, public_lng, is_managed, is_demo,
        published_at, deleted_at, created_at, updated_at
      ) VALUES (
        @id, @public_id, @slug, @owner_kind, @partner_id, @landlord_id, 'usr_admin',
        @status, @type, @title, 'Mô tả phòng', @area_m2, 2, @furniture,
        @price_month, @ward_id, @area_id, 'Đường Test', '123B', 1,
        @lat, @lng, @public_lat, @public_lng, @is_managed, @is_demo,
        @published_at, @deleted_at, ${now}, ${now}
      )
    `);

    const fixtures = [
      // Real active, Bình Thạnh, managed, full furniture, 0.3km from HUTECH, 2.8M
      {
        id: 'lst_01',
        public_id: 'PUB001',
        slug: 'phong-1',
        owner_kind: 'partner',
        partner_id: 'prt_1',
        landlord_id: null,
        status: 'active',
        type: 'phong-tro',
        title: 'Phòng 1 gần HUTECH',
        area_m2: 18,
        furniture: 'none',
        price_month: 2_800_000,
        ward_id: btWard.id,
        area_id: 'area-binh-thanh',
        lat: hutech.lat + 0.002,
        lng: hutech.lng + 0.002,
        public_lat: hutech.lat + 0.003,
        public_lng: hutech.lng + 0.003,
        is_managed: 1,
        is_demo: 0,
        published_at: now - 500,
        deleted_at: null,
      },
      // Real active, Bình Thạnh, self verified owner, basic furniture, ~1.1km from HUTECH, 4.2M
      {
        id: 'lst_02',
        public_id: 'PUB002',
        slug: 'phong-2',
        owner_kind: 'self',
        partner_id: null,
        landlord_id: 'usr_owner_v',
        status: 'active',
        type: 'chung-cu-mini',
        title: 'Studio 2 Bình Thạnh',
        area_m2: 26,
        furniture: 'full',
        price_month: 4_200_000,
        ward_id: btWard.id,
        area_id: 'area-binh-thanh',
        lat: hutech.lat + 0.01,
        lng: hutech.lng,
        public_lat: hutech.lat + 0.011,
        public_lng: hutech.lng,
        is_managed: 0,
        is_demo: 0,
        published_at: now - 300,
        deleted_at: null,
      },
      // Real active, Bình Thạnh, self unverified, basic furniture, ~2.2km from HUTECH, 6.0M
      {
        id: 'lst_03',
        public_id: 'PUB003',
        slug: 'phong-3',
        owner_kind: 'self',
        partner_id: null,
        landlord_id: 'usr_owner_u',
        status: 'active',
        type: 'phong-tro',
        title: 'Phòng 3 Bình Thạnh',
        area_m2: 22,
        furniture: 'basic',
        price_month: 6_000_000,
        ward_id: btWard.id,
        area_id: 'area-binh-thanh',
        lat: hutech.lat + 0.02,
        lng: hutech.lng,
        public_lat: hutech.lat + 0.021,
        public_lng: hutech.lng,
        is_managed: 0,
        is_demo: 0,
        published_at: now - 200,
        deleted_at: null,
      },
      // Real active, Quận 10, far from HUTECH (> 5km), 8.5M
      {
        id: 'lst_04',
        public_id: 'PUB004',
        slug: 'phong-4',
        owner_kind: 'partner',
        partner_id: 'prt_1',
        landlord_id: null,
        status: 'active',
        type: 'nha-nguyen-can',
        title: 'Nhà nguyên căn Quận 10',
        area_m2: 45,
        furniture: 'full',
        price_month: 8_500_000,
        ward_id: q10Ward.id,
        area_id: 'area-quan-10',
        lat: 10.7746,
        lng: 106.6679,
        public_lat: 10.775,
        public_lng: 106.668,
        is_managed: 1,
        is_demo: 0,
        published_at: now - 100,
        deleted_at: null,
      },
      // Demo active, Bình Thạnh, managed, 3.5M (included in staging, excluded in production & stats)
      {
        id: 'lst_05_demo',
        public_id: 'PUB005',
        slug: 'phong-5-demo',
        owner_kind: 'partner',
        partner_id: 'prt_1',
        landlord_id: null,
        status: 'active',
        type: 'phong-tro',
        title: 'Phòng 5 Demo Bình Thạnh',
        area_m2: 20,
        furniture: 'basic',
        price_month: 3_500_000,
        ward_id: btWard.id,
        area_id: 'area-binh-thanh',
        lat: hutech.lat + 0.005,
        lng: hutech.lng,
        public_lat: hutech.lat + 0.006,
        public_lng: hutech.lng,
        is_managed: 1,
        is_demo: 1,
        published_at: now - 50,
        deleted_at: null,
      },
      // Draft listing (never returned)
      {
        id: 'lst_06_draft',
        public_id: 'PUB006',
        slug: 'phong-6-draft',
        owner_kind: 'partner',
        partner_id: 'prt_1',
        landlord_id: null,
        status: 'draft',
        type: 'phong-tro',
        title: 'Phòng 6 Draft',
        area_m2: 20,
        furniture: 'basic',
        price_month: 3_000_000,
        ward_id: btWard.id,
        area_id: 'area-binh-thanh',
        lat: hutech.lat,
        lng: hutech.lng,
        public_lat: hutech.lat,
        public_lng: hutech.lng,
        is_managed: 1,
        is_demo: 0,
        published_at: now,
        deleted_at: null,
      },
      // Soft-deleted listing (never returned)
      {
        id: 'lst_07_del',
        public_id: 'PUB007',
        slug: 'phong-7-del',
        owner_kind: 'partner',
        partner_id: 'prt_1',
        landlord_id: null,
        status: 'active',
        type: 'phong-tro',
        title: 'Phòng 7 Deleted',
        area_m2: 20,
        furniture: 'basic',
        price_month: 3_000_000,
        ward_id: btWard.id,
        area_id: 'area-binh-thanh',
        lat: hutech.lat,
        lng: hutech.lng,
        public_lat: hutech.lat,
        public_lng: hutech.lng,
        is_managed: 1,
        is_demo: 0,
        published_at: now,
        deleted_at: now,
      },
    ];

    for (const f of fixtures) {
      insertListing.run(f);
    }

    db = drizzle(sqlite, { schema }) as unknown as AppDatabase;
  });

  afterAll(() => {
    sqlite.close();
  });

  it('computes area_stats median & histogram excluding is_demo = 1, both via Drizzle and pure SQL', async () => {
    // Pure helper check
    const helper = computeMedianAndHistogram([2_800_000, 4_200_000, 6_000_000]);
    expect(helper.count).toBe(3);
    expect(helper.median_price_vnd).toBe(4_200_000);
    expect(helper.histogram).toEqual({
      'duoi-3-trieu': 1,
      '3-5-trieu': 1,
      '5-7-trieu': 1,
      'tren-7-trieu': 0,
    });

    // Recompute via Drizzle
    await recomputeAreaStats(db);
    const btStats = await getAreaStats(db, 'area-binh-thanh');
    expect(btStats?.count).toBe(3); // excludes lst_05_demo, draft, deleted
    expect(btStats?.median_price).toBe(4_200_000);
    expect(btStats?.histogram).toEqual({
      'duoi-3-trieu': 1,
      '3-5-trieu': 1,
      '5-7-trieu': 1,
      'tren-7-trieu': 0,
    });

    // Recompute via pure SQL (CLI path) — idempotent and identical
    sqlite.exec(buildAreaStatsRecomputeSql(1_750_000_999));
    const btStatsSql = await getAreaStats(db, 'area-binh-thanh');
    expect(btStatsSql?.count).toBe(3);
    expect(btStatsSql?.median_price).toBe(4_200_000);
    expect(btStatsSql?.histogram).toEqual(btStats?.histogram);
  });

  it('filters by area (including quan- alias), ward, type, price_min/max, gia alias, area_m2_min, furniture', async () => {
    // Area alias `quan-binh-thanh` -> `binh-thanh`
    const areaRes = await searchListings(
      db,
      parseSearchParams({ area: 'quan-binh-thanh' }),
      { appEnv: 'staging' }
    );
    expect(areaRes.items.map((i) => i.id)).toEqual(['lst_05_demo', 'lst_03', 'lst_02', 'lst_01']);
    expect(areaRes.stats?.count).toBe(3);
    expect(areaRes.stats?.median_price).toBe(4_200_000);

    // Public fields only: never house_number, exact lat/lng, or private partner fields
    for (const item of areaRes.items) {
      expect(item).not.toHaveProperty('house_number');
      expect(item).not.toHaveProperty('lat');
      expect(item).not.toHaveProperty('lng');
      expect(item).not.toHaveProperty('private_phone_e164');
      expect(JSON.stringify(item)).not.toContain('123B');
      expect(JSON.stringify(item)).not.toContain('999888777');
      expect(JSON.stringify(item)).not.toContain('SECRET_PARTNER_NOTE');
    }

    // Type filter
    const typeRes = await searchListings(db, parseSearchParams({ type: 'chung-cu-mini' }), {
      appEnv: 'staging',
    });
    expect(typeRes.items.map((i) => i.id)).toEqual(['lst_02']);

    // Price range filter
    const priceRes = await searchListings(
      db,
      parseSearchParams({ price_min: '3000000', price_max: '5000000' }),
      { appEnv: 'staging' }
    );
    expect(priceRes.items.map((i) => i.id)).toEqual(['lst_05_demo', 'lst_02']);

    // `gia` alias
    const giaRes = await searchListings(db, parseSearchParams({ gia: '3-5' }), {
      appEnv: 'staging',
    });
    expect(giaRes.items.map((i) => i.id)).toEqual(['lst_05_demo', 'lst_02']);

    // area_m2_min filter
    const m2Res = await searchListings(db, parseSearchParams({ area_m2_min: '25' }), {
      appEnv: 'staging',
    });
    expect(m2Res.items.map((i) => i.id)).toEqual(['lst_04', 'lst_02']);

    // furniture filter
    const furnRes = await searchListings(db, parseSearchParams({ furniture: 'full' }), {
      appEnv: 'staging',
    });
    expect(furnRes.items.map((i) => i.id)).toEqual(['lst_04', 'lst_02']);
  });

  it('filters by verified, managed, and hides is_demo in production', async () => {
    // managed = 1
    const managedRes = await searchListings(db, parseSearchParams({ managed: '1' }), {
      appEnv: 'staging',
    });
    expect(managedRes.items.map((i) => i.id)).toEqual(['lst_05_demo', 'lst_04', 'lst_01']);

    // verified = 1 (is_managed = 1 OR self-landlord verified_level = 'owner')
    const verifiedRes = await searchListings(db, parseSearchParams({ verified: 'true' }), {
      appEnv: 'staging',
    });
    expect(verifiedRes.items.map((i) => i.id)).toEqual([
      'lst_05_demo',
      'lst_04',
      'lst_03',
      'lst_02',
      'lst_01',
    ]);
    expect(verifiedRes.items.every((i) => !i.is_verified)).toBe(true);

    // Production hides is_demo = 1
    const prodRes = await searchListings(db, parseSearchParams({}), { appEnv: 'production' });
    expect(prodRes.items.map((i) => i.id)).toEqual(['lst_04', 'lst_03', 'lst_02', 'lst_01']);
    expect(prodRes.items.some((i) => i.is_demo)).toBe(false);
  });

  it('supports school 3km radius, gan-truong sort, and rejects gan-truong without school (400)', async () => {
    // Reject gan-truong without school
    expect(() => parseSearchParams({ sort: 'gan-truong' })).toThrowError(SearchValidationError);

    const res400 = await apiApp.fetch(
      new Request('http://localhost/api/v1/listings?sort=gan-truong'),
      {} as never
    );
    expect(res400.status).toBe(400);
    const body400 = (await res400.json()) as { error: { code: string; message_vi: string } };
    expect(body400.error.code).toBe('SCHOOL_REQUIRED');
    expect(body400.error.message_vi).toBeTruthy();

    // School filter + gan-truong sort: excludes lst_04 (Quận 10 > 3km), orders by distance ASC
    const nearRes = await searchListings(
      db,
      parseSearchParams({ school: btSchoolSlug, sort: 'gan-truong' }),
      { appEnv: 'staging' }
    );
    expect(nearRes.items.map((i) => i.id)).toEqual(['lst_01', 'lst_05_demo', 'lst_02', 'lst_03']);
    for (let i = 1; i < nearRes.items.length; i++) {
      expect(nearRes.items[i]!.distance_km!).toBeGreaterThanOrEqual(
        nearRes.items[i - 1]!.distance_km!
      );
    }
  });

  it('supports all sorts and stable cursor pagination without repeats', async () => {
    // gia-tang with limit=2
    const p1 = await searchListings(db, parseSearchParams({ sort: 'gia-tang', limit: '2' }), {
      appEnv: 'production',
    });
    expect(p1.items.map((i) => i.id)).toEqual(['lst_01', 'lst_02']);
    expect(p1.next_cursor).toBeTruthy();

    const p2 = await searchListings(
      db,
      parseSearchParams({ sort: 'gia-tang', limit: '2', cursor: p1.next_cursor! }),
      { appEnv: 'production' }
    );
    expect(p2.items.map((i) => i.id)).toEqual(['lst_03', 'lst_04']);
    expect(p2.next_cursor).toBeNull();

    // gia-giam with limit=2
    const d1 = await searchListings(db, parseSearchParams({ sort: 'gia-giam', limit: '2' }), {
      appEnv: 'production',
    });
    expect(d1.items.map((i) => i.id)).toEqual(['lst_04', 'lst_03']);
    expect(d1.next_cursor).toBeTruthy();

    const d2 = await searchListings(
      db,
      parseSearchParams({ sort: 'gia-giam', limit: '2', cursor: d1.next_cursor! }),
      { appEnv: 'production' }
    );
    expect(d2.items.map((i) => i.id)).toEqual(['lst_02', 'lst_01']);
    expect(d2.next_cursor).toBeNull();

    // gan-truong cursor pagination
    const g1 = await searchListings(
      db,
      parseSearchParams({ school: btSchoolSlug, sort: 'gan-truong', limit: '2' }),
      { appEnv: 'staging' }
    );
    expect(g1.items.map((i) => i.id)).toEqual(['lst_01', 'lst_05_demo']);
    expect(g1.next_cursor).toBeTruthy();

    const g2 = await searchListings(
      db,
      parseSearchParams({
        school: btSchoolSlug,
        sort: 'gan-truong',
        limit: '2',
        cursor: g1.next_cursor!,
      }),
      { appEnv: 'staging' }
    );
    expect(g2.items.map((i) => i.id)).toEqual(['lst_02', 'lst_03']);
    expect(g2.next_cursor).toBeNull();
  });

  it('uses spec indexes (EXPLAIN QUERY PLAN) for area/price and ward queries', () => {
    const areaPricePlan = sqlite
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT id, price_month FROM listings
         WHERE status = 'active' AND deleted_at IS NULL AND area_id = 'area-binh-thanh'
           AND price_month >= 3000000 AND price_month <= 5000000
         ORDER BY price_month ASC, id ASC
         LIMIT 21`
      )
      .all() as { detail: string }[];
    const areaPriceDetails = areaPricePlan.map((r) => r.detail).join('\n');
    expect(areaPriceDetails).toContain('USING INDEX idx_listings_status_area_price');
    expect(areaPriceDetails).not.toContain('SCAN listings');

    const wardPlan = sqlite
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT id FROM listings
         WHERE status = 'active' AND deleted_at IS NULL AND ward_id = 'ward-thanh-my-tay'
         LIMIT 21`
      )
      .all() as { detail: string }[];
    const wardDetails = wardPlan.map((r) => r.detail).join('\n');
    expect(wardDetails).toContain('USING INDEX idx_listings_status_ward');
    expect(wardDetails).not.toContain('SCAN listings');
  });
});
