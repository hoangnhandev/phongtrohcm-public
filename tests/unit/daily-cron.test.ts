import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Database as AppDatabase } from '@/db';
import * as schema from '@/db/schema';
import { DEFAULT_ADMIN_SETTINGS } from '@/lib/admin-settings';
import {
  computeNextPageIndexState,
  DAY_SEC,
  evaluateListingExpiryAction,
  evaluateStorageGuard,
  STORAGE_BLOCK_BYTES,
  STORAGE_WARN_BYTES,
  type PageIndexStateSnapshot,
} from '@/lib/daily-cron-rules';
import {
  DAILY_CRON_LAST_RUN_KEY,
  runDailyCron,
  STORAGE_GUARD_SETTINGS_KEY,
} from '@/server/daily-cron';
import { R2_STORAGE_SETTINGS_KEY } from '@/server/photos';

function createTestDb(): { sqlite: Database.Database; db: AppDatabase } {
  const sqlite = new Database(':memory:');
  const migrationsDir = path.resolve(process.cwd(), 'drizzle');
  const sqlFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of sqlFiles) {
    const content = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    sqlite.exec(content);
  }
  const db = drizzle(sqlite, { schema }) as unknown as AppDatabase;
  return { sqlite, db };
}

describe('T28 daily cron pure rules', () => {
  describe('computeNextPageIndexState (index rule + streak + hysteresis + override)', () => {
    const rule = DEFAULT_ADMIN_SETTINGS.indexRule; // min=5, enter=3, exitMin=3, exit=14

    it('promotes noindex -> index after 3 consecutive days with >= INDEX_MIN listings', () => {
      const d1 = computeNextPageIndexState(null, 5, rule);
      expect(d1.state).toBe('noindex');
      expect(d1.streak_days).toBe(1);

      const d2 = computeNextPageIndexState(d1, 6, rule);
      expect(d2.state).toBe('noindex');
      expect(d2.streak_days).toBe(2);

      const d3 = computeNextPageIndexState(d2, 5, rule);
      expect(d3.state).toBe('index');
      expect(d3.streak_days).toBe(0);
      expect(d3.effective_state).toBe('index');
    });

    it('resets enter streak if count drops below INDEX_MIN before reaching enterStreakDays', () => {
      const d1 = computeNextPageIndexState(null, 5, rule);
      const d2 = computeNextPageIndexState(d1, 4, rule);
      expect(d2.state).toBe('noindex');
      expect(d2.streak_days).toBe(0);
    });

    it('applies hysteresis when indexed: stays index in [exitMin, minListings-1] and resets exit streak', () => {
      let current = { state: 'index' as const, streak_days: 5, override: null };
      const next = computeNextPageIndexState(current, 3, rule); // 3 == exitMin (5 - 2)
      expect(next.state).toBe('index');
      expect(next.streak_days).toBe(0);

      current = { state: 'index', streak_days: 0, override: null };
      const next4 = computeNextPageIndexState(current, 4, rule);
      expect(next4.state).toBe('index');
      expect(next4.streak_days).toBe(0);
    });

    it('demotes index -> noindex after 14 consecutive days below exitMinListings', () => {
      let state: PageIndexStateSnapshot = { state: 'index', streak_days: 0, override: null };
      for (let day = 1; day <= 13; day++) {
        const next = computeNextPageIndexState(state, 2, rule);
        expect(next.state).toBe('index');
        expect(next.streak_days).toBe(day);
        state = { state: next.state, streak_days: next.streak_days, override: next.override };
      }
      const day14 = computeNextPageIndexState(state, 2, rule);
      expect(day14.state).toBe('noindex');
      expect(day14.streak_days).toBe(0);
    });

    it('preserves admin override and uses it for effective_state', () => {
      const forcedIndex = computeNextPageIndexState(
        { state: 'noindex', streak_days: 0, override: 'index' },
        0,
        rule
      );
      expect(forcedIndex.state).toBe('noindex');
      expect(forcedIndex.override).toBe('index');
      expect(forcedIndex.effective_state).toBe('index');

      const forcedNoindex = computeNextPageIndexState(
        { state: 'index', streak_days: 0, override: 'noindex' },
        20,
        rule
      );
      expect(forcedNoindex.state).toBe('index');
      expect(forcedNoindex.override).toBe('noindex');
      expect(forcedNoindex.effective_state).toBe('noindex');
    });
  });

  describe('evaluateListingExpiryAction (time-travel 14/21/60 + rented)', () => {
    const expiry = DEFAULT_ADMIN_SETTINGS.expiryDays; // 14 / 21 / 60
    const t0 = 1_700_000_000;

    it('transitions active listing across days 0, 13, 14, 20, 21, 59, 60', () => {
      const base = {
        status: 'active',
        available_confirmed_at: t0,
        published_at: t0,
        created_at: t0,
        updated_at: t0,
        deleted_at: null,
      };

      expect(evaluateListingExpiryAction(base, expiry, t0 + 13 * DAY_SEC)).toBe('none');
      expect(evaluateListingExpiryAction(base, expiry, t0 + 14 * DAY_SEC)).toBe('needs_confirm');
      expect(evaluateListingExpiryAction(base, expiry, t0 + 20 * DAY_SEC)).toBe('needs_confirm');
      expect(evaluateListingExpiryAction(base, expiry, t0 + 21 * DAY_SEC)).toBe('stale');
      expect(evaluateListingExpiryAction(base, expiry, t0 + 59 * DAY_SEC)).toBe('stale');
      expect(evaluateListingExpiryAction(base, expiry, t0 + 60 * DAY_SEC)).toBe('archive');
    });

    it('archives stale listing at day 60', () => {
      const stale = {
        status: 'stale',
        available_confirmed_at: t0,
        published_at: t0,
        created_at: t0,
        updated_at: t0 + 21 * DAY_SEC,
        deleted_at: null,
      };
      expect(evaluateListingExpiryAction(stale, expiry, t0 + 59 * DAY_SEC)).toBe('none');
      expect(evaluateListingExpiryAction(stale, expiry, t0 + 60 * DAY_SEC)).toBe('archive');
    });

    it('archives rented listing 60 days after updated_at', () => {
      const rented = {
        status: 'rented',
        available_confirmed_at: t0,
        published_at: t0,
        created_at: t0,
        updated_at: t0 + 5 * DAY_SEC,
        deleted_at: null,
      };
      expect(evaluateListingExpiryAction(rented, expiry, t0 + 64 * DAY_SEC)).toBe('none');
      expect(evaluateListingExpiryAction(rented, expiry, t0 + 65 * DAY_SEC)).toBe('archive');
    });

    it('ignores soft-deleted listings', () => {
      const deleted = {
        status: 'active',
        available_confirmed_at: t0,
        published_at: t0,
        created_at: t0,
        updated_at: t0,
        deleted_at: t0 + 1 * DAY_SEC,
      };
      expect(evaluateListingExpiryAction(deleted, expiry, t0 + 90 * DAY_SEC)).toBe('none');
    });
  });

  describe('evaluateStorageGuard (7 GB warn, 9 GB block)', () => {
    it('flags warning at 7 GB and blocks video uploads at 9 GB', () => {
      const ok = evaluateStorageGuard(STORAGE_WARN_BYTES - 1, 1000);
      expect(ok.warning).toBe(false);
      expect(ok.block_video_uploads).toBe(false);

      const warn = evaluateStorageGuard(STORAGE_WARN_BYTES, 1000);
      expect(warn.warning).toBe(true);
      expect(warn.block_video_uploads).toBe(false);

      const block = evaluateStorageGuard(STORAGE_BLOCK_BYTES, 1000);
      expect(block.warning).toBe(true);
      expect(block.block_video_uploads).toBe(true);
    });
  });
});

describe('T28 runDailyCron integration (time-travel on in-memory SQLite)', () => {
  it('runs expiry, index rule, area stats rollup, storage guard, and session/rate-limit cleanup', async () => {
    const { sqlite, db } = createTestDb();
    try {
      const t0 = 1_750_000_000;

      // Seed user, area, ward, ward_area, school
      await db.insert(schema.users).values({
        id: 'usr_admin',
        phone_e164: '+84976701703',
        role: 'admin',
        status: 'active',
        created_at: t0,
        updated_at: t0,
      });
      await db.insert(schema.areas).values({
        id: 'area_bt',
        slug: 'binh-thanh',
        name: 'Quận Bình Thạnh',
        kind: 'quan',
        centroid_lat: 10.8038,
        centroid_lng: 106.7091,
        created_at: t0,
        updated_at: t0,
      });
      await db.insert(schema.wards).values({
        id: 'ward_25',
        slug: 'phuong-25',
        name: 'Phường 25',
        centroid_lat: 10.8038,
        centroid_lng: 106.7091,
        source_url: 'https://example.com/ward-25',
        created_at: t0,
        updated_at: t0,
      });
      await db.insert(schema.wardArea).values({
        ward_id: 'ward_25',
        area_id: 'area_bt',
        created_at: t0,
        updated_at: t0,
      });
      await db.insert(schema.schools).values({
        id: 'sch_hutech',
        slug: 'dh-hutech',
        name: 'Đại học Hutech',
        short_name: 'Hutech',
        lat: 10.8017,
        lng: 106.7145,
        area_id: 'area_bt',
        created_at: t0,
        updated_at: t0,
      });

      // Seed 5 real active listings + 1 demo active listing + 1 stale-due + 1 rented-due
      const makeListing = (
        id: string,
        overrides: Partial<typeof schema.listings.$inferInsert> = {}
      ): typeof schema.listings.$inferInsert => ({
        id,
        public_id: id.slice(-6).toUpperCase(),
        slug: `phong-${id}`,
        owner_kind: 'self',
        landlord_id: 'usr_admin',
        created_by: 'usr_admin',
        status: 'active',
        type: 'phong-tro',
        title: `Phòng ${id}`,
        description: 'Phòng sạch đẹp',
        area_m2: 20,
        max_occupants: 2,
        furniture: 'basic',
        price_month: 4_000_000,
        ward_id: 'ward_25',
        area_id: 'area_bt',
        street: 'Điện Biên Phủ',
        lat: 10.802,
        lng: 106.714,
        public_lat: 10.802,
        public_lng: 106.714,
        is_managed: false,
        is_demo: false,
        published_at: t0,
        available_confirmed_at: t0,
        created_at: t0,
        updated_at: t0,
        ...overrides,
      });

      for (let i = 1; i <= 5; i++) {
        await db.insert(schema.listings).values(makeListing(`lst_real0${i}`));
      }
      await db.insert(schema.listings).values(
        makeListing('lst_demo01', { is_demo: true })
      );
      await db.insert(schema.listings).values(
        makeListing('lst_stale1', {
          available_confirmed_at: t0 - 22 * DAY_SEC,
          published_at: t0 - 22 * DAY_SEC,
          created_at: t0 - 22 * DAY_SEC,
        })
      );
      await db.insert(schema.listings).values(
        makeListing('lst_rent01', {
          status: 'rented',
          updated_at: t0 - 61 * DAY_SEC,
        })
      );

      // Seed sessions (1 expired, 1 valid) and rate_limits (1 expired, 1 valid)
      await db.insert(schema.sessions).values([
        {
          id: 'sess_expired',
          user_id: 'usr_admin',
          expires_at: t0 - 10,
          created_at: t0 - 100,
          updated_at: t0 - 100,
        },
        {
          id: 'sess_valid',
          user_id: 'usr_admin',
          expires_at: t0 + 3600,
          created_at: t0 - 100,
          updated_at: t0 - 100,
        },
      ]);
      await db.insert(schema.rateLimits).values([
        {
          key: 'rl_expired',
          count: 5,
          reset_at: t0 - 5,
          created_at: t0 - 100,
          updated_at: t0 - 100,
        },
        {
          key: 'rl_valid',
          count: 1,
          reset_at: t0 + 300,
          created_at: t0 - 10,
          updated_at: t0 - 10,
        },
      ]);

      // Seed R2 storage bytes at 7.5 GB (warning = true, block = false)
      await db.insert(schema.settings).values({
        key: R2_STORAGE_SETTINGS_KEY,
        value_json: JSON.stringify({ total_bytes: 7_500_000_000 }),
        created_at: t0,
        updated_at: t0,
      });

      // Run Day 1
      const day1 = await runDailyCron(db, { nowSec: t0 });
      expect(day1.expiry.staled_count).toBe(1);
      expect(day1.expiry.archived_count).toBe(1);
      expect(day1.expiry.rented_archived_count).toBe(1);
      expect(day1.cleanup.sessions_deleted).toBe(1);
      expect(day1.cleanup.rate_limits_deleted).toBe(1);
      expect(day1.storage_guard.warning).toBe(true);
      expect(day1.storage_guard.block_video_uploads).toBe(false);
      expect(day1.area_stats_updated).toBe(1);

      // Verify DB states after Day 1
      const staleRow = await db
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.id, 'lst_stale1'))
        .get();
      expect(staleRow?.status).toBe('stale');

      const rentedRow = await db
        .select()
        .from(schema.listings)
        .where(eq(schema.listings.id, 'lst_rent01'))
        .get();
      expect(rentedRow?.status).toBe('archived');

      // Area page has 5 real active listings (demo excluded, stale excluded) -> streak 1
      const areaIdx1 = await db
        .select()
        .from(schema.pageIndexState)
        .where(eq(schema.pageIndexState.path, '/phong-tro/quan-binh-thanh'))
        .get();
      expect(areaIdx1?.real_count).toBe(5);
      expect(areaIdx1?.state).toBe('noindex');
      expect(areaIdx1?.streak_days).toBe(1);

      // Run Day 2 and Day 3 -> area page promotes to index!
      await runDailyCron(db, { nowSec: t0 + 1 * DAY_SEC });
      await runDailyCron(db, { nowSec: t0 + 2 * DAY_SEC });

      const areaIdx3 = await db
        .select()
        .from(schema.pageIndexState)
        .where(eq(schema.pageIndexState.path, '/phong-tro/quan-binh-thanh'))
        .get();
      expect(areaIdx3?.state).toBe('index');
      expect(areaIdx3?.streak_days).toBe(0);

      // Verify storage_guard and daily_cron_last_run settings persisted
      const guardSetting = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, STORAGE_GUARD_SETTINGS_KEY))
        .get();
      expect(guardSetting).toBeTruthy();

      const lastRunSetting = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, DAILY_CRON_LAST_RUN_KEY))
        .get();
      expect(lastRunSetting).toBeTruthy();
    } finally {
      sqlite.close();
    }
  });
});
