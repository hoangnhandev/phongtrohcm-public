import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import * as schema from '@/db/schema';
import { buildDemoSeedSql } from '@/db/seed-demo';
import { getCacheVersionState } from '@/lib/cache-version';
import { handleAdminReport, restoreAdminHiddenListing } from '@/server/admin-ops';
import type { SessionUser } from '@/server/auth';
import {
  confirmListingAvailability,
  MyListingsError,
  toggleListingAvailability,
} from '@/server/my-listings';
import { getPublicListingByPublicId } from '@/db/public-listings';

function createTestDb() {
  const sqlite = new BetterSqlite3(':memory:');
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
  sqlite.exec(buildDemoSeedSql());
  const db = drizzle(sqlite, { schema }) as unknown as Database;
  return { sqlite, db };
}

function makeUser(id: string, role: 'landlord' | 'admin', phone: string): SessionUser {
  return {
    id,
    role,
    status: 'active',
    firebase_uid: null,
    phone_e164: phone,
    phone_verified_at: 1700000000,
    display_name: role === 'admin' ? 'Admin' : 'Chủ nhà',
    zalo_id: null,
  };
}

describe('admin_hidden status (report hide & restore)', () => {
  it('hides listing as admin_hidden, blocks landlord republish, and allows admin restore', async () => {
    const { db } = createTestDb();
    const now = Math.floor(Date.now() / 1000);
    const landlord = makeUser('user-ll-hide', 'landlord', '+84901112233');
    const admin = makeUser('user-admin-hide', 'admin', '+84976701799');

    await db.insert(schema.users).values([
      {
        id: landlord.id,
        role: 'landlord',
        status: 'active',
        phone_e164: landlord.phone_e164,
        phone_verified_at: now,
        display_name: landlord.display_name,
        created_at: now,
        updated_at: now,
      },
      {
        id: admin.id,
        role: 'admin',
        status: 'active',
        phone_e164: admin.phone_e164,
        phone_verified_at: now,
        display_name: admin.display_name,
        created_at: now,
        updated_at: now,
      },
    ]);

    const listingId = 'lst-admin-hidden-1';
    const slug = 'phong-dep-go-vap-admin-hidden-1';
    await db.insert(schema.listings).values({
      id: listingId,
      public_id: 'ADMHD1',
      slug,
      owner_kind: 'self',
      landlord_id: landlord.id,
      created_by: landlord.id,
      status: 'active',
      type: 'phong-tro',
      title: 'Phòng trọ mới xây Gò Vấp',
      description: 'Phòng sạch đẹp, thoáng mát.',
      area_m2: 24,
      max_occupants: 2,
      furniture: 'basic',
      price_month: 3500000,
      ward_id: 'ward-hanh-thong',
      area_id: 'area-go-vap',
      street: 'Quang Trung',
      lat: 10.83,
      lng: 106.67,
      public_lat: 10.831,
      public_lng: 106.671,
      is_demo: false,
      created_at: now,
      updated_at: now,
    });

    const reportId = 'rep-hide-1';
    await db.insert(schema.reports).values({
      id: reportId,
      listing_id: listingId,
      reason: 'scam',
      detail: 'Nghi lừa đảo',
      ip_hash: 'reporter-ip',
      status: 'open',
      created_at: now,
      updated_at: now,
    });

    const beforeCache = await getCacheVersionState(db);
    const res = await handleAdminReport(
      db,
      admin,
      { reportId, action: 'resolve', hideListing: true },
      'ip-hash'
    );
    expect(res.listingHidden).toBe(true);

    const [afterHide] = await db
      .select({ status: schema.listings.status })
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId))
      .limit(1);
    expect(afterHide?.status).toBe('admin_hidden');

    const afterHideCache = await getCacheVersionState(db);
    expect(afterHideCache.areas['go-vap']).toBe((beforeCache.areas['go-vap'] ?? 0) + 1);

    // Not visible publicly
    const pub = await getPublicListingByPublicId(db, 'ADMHD1');
    expect(pub).toBeNull();

    // Landlord cannot confirm or toggle availability
    await expect(confirmListingAvailability(db, listingId, landlord)).rejects.toThrow(
      MyListingsError
    );
    await expect(toggleListingAvailability(db, listingId, landlord, true)).rejects.toThrow(
      MyListingsError
    );

    const [stillHidden] = await db
      .select({ status: schema.listings.status })
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId))
      .limit(1);
    expect(stillHidden?.status).toBe('admin_hidden');

    // Admin can restore
    const restored = await restoreAdminHiddenListing(db, listingId, admin, 'ip-hash');
    expect(restored.status).toBe('active');

    const [afterRestore] = await db
      .select({ status: schema.listings.status })
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId))
      .limit(1);
    expect(afterRestore?.status).toBe('active');

    const afterRestoreCache = await getCacheVersionState(db);
    expect(afterRestoreCache.areas['go-vap']).toBe((afterHideCache.areas['go-vap'] ?? 0) + 1);
  });
});
