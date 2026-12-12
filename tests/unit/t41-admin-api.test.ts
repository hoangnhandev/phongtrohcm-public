import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it, vi } from 'vitest';
import type { Database } from '@/db';
import * as indexnow from '@/db/indexnow';
import * as schema from '@/db/schema';
import { auditLog, listings, moderationFlags, partners, photos, settings, users } from '@/db/schema';
import { buildDemoSeedSql } from '@/db/seed-demo';
import type { Env } from '@/env';
import { isListingManaged } from '@/lib/badges';
import { isValidPublicMediaKey } from '@/lib/media';
import { adminApiApp } from '@/server/admin-api';

function createTestDb(): { sqlite: BetterSqlite3.Database; db: Database } {
  const sqlite = new BetterSqlite3(':memory:');
  const dir = resolve('drizzle');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sqlText = readFileSync(resolve(dir, file), 'utf8');
    for (const stmt of sqlText
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean)) {
      sqlite.exec(stmt);
    }
  }
  sqlite.exec(buildDemoSeedSql(1_700_000_000_000));
  return { sqlite, db: drizzle(sqlite, { schema }) as unknown as Database };
}

function makeFakeD1(sqlite: BetterSqlite3.Database): D1Database {
  return {
    prepare(query: string) {
      const stmt = sqlite.prepare(query);
      let bound: unknown[] = [];
      const wrap = {
        bind(...args: unknown[]) {
          bound = args;
          return wrap;
        },
        async first<T = unknown>() {
          return (stmt.get(...bound) as T | undefined) ?? null;
        },
        async all<T = unknown>() {
          return { results: stmt.all(...bound) as T[], success: true, meta: {} };
        },
        async raw<T = unknown>() {
          return stmt.raw(true).all(...bound) as T[];
        },
        async run() {
          const info = stmt.run(...bound);
          return { success: true, meta: { changes: info.changes, last_row_id: info.lastInsertRowid } };
        },
      };
      return wrap;
    },
    async batch(stmts: unknown[]) {
      return stmts;
    },
    async exec(query: string) {
      sqlite.exec(query);
      return { count: 0, duration: 0 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
  } as unknown as D1Database;
}

function makeEnv(sqlite: BetterSqlite3.Database, overrides: Partial<Env> = {}): Env {
  return {
    DB: makeFakeD1(sqlite),
    MEDIA: {} as R2Bucket,
    ASSETS: {} as Fetcher,
    APP_ENV: 'local',
    ZALO_APP_ID: 'test',
    HOTLINE: '0976701703',
    ADMIN_API_TOKEN: 'test-admin-token-123456',
    ...overrides,
  };
}

const fakeCtx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

describe('isListingManaged', () => {
  it('returns true for partner listings even if is_managed is false', () => {
    expect(isListingManaged('partner', false)).toBe(true);
    expect(isListingManaged('partner', true)).toBe(true);
  });

  it('returns is_managed for self listings', () => {
    expect(isListingManaged('self', true)).toBe(true);
    expect(isListingManaged('self', false)).toBe(false);
  });
});

describe('T41 Admin API auth & endpoints', () => {
  it('returns 503 ADMIN_API_DISABLED when ADMIN_API_TOKEN is unset', async () => {
    const { sqlite } = createTestDb();
    const env = makeEnv(sqlite, { ADMIN_API_TOKEN: undefined });
    const res = await adminApiApp.request('/api/admin/whoami', { method: 'GET' }, env, fakeCtx);
    expect(res.status).toBe(503);
    const json = (await res.json()) as { error: { code: string }; request_id: string };
    expect(json.error.code).toBe('ADMIN_API_DISABLED');
    expect(json.request_id).toBeTruthy();
    expect(res.headers.get('X-Request-Id')).toBeTruthy();
  });

  it('returns 401 without token, with wrong token, or with only a session cookie', async () => {
    const { sqlite } = createTestDb();
    const env = makeEnv(sqlite);

    const r1 = await adminApiApp.request('/api/admin/whoami', { method: 'GET' }, env, fakeCtx);
    expect(r1.status).toBe(401);

    const r2 = await adminApiApp.request(
      '/api/admin/whoami',
      { method: 'GET', headers: { Authorization: 'Bearer wrong-token' } },
      env,
      fakeCtx
    );
    expect(r2.status).toBe(401);

    const r3 = await adminApiApp.request(
      '/api/admin/whoami',
      { method: 'GET', headers: { Cookie: 'pt_session=some-cookie-value' } },
      env,
      fakeCtx
    );
    expect(r3.status).toBe(401);
  });

  it('returns 200 on /whoami and /v1/whoami with valid bearer token', async () => {
    const { sqlite } = createTestDb();
    const env = makeEnv(sqlite);

    const res = await adminApiApp.request(
      '/api/admin/whoami',
      { method: 'GET', headers: { Authorization: 'Bearer test-admin-token-123456' } },
      env,
      fakeCtx
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; env: string; endpoints: string[] };
    expect(json.ok).toBe(true);
    expect(json.env).toBe('local');
    expect(json.endpoints.length).toBeGreaterThan(5);

    const aliasRes = await adminApiApp.request(
      '/api/admin/v1/whoami',
      { method: 'GET', headers: { Authorization: 'Bearer test-admin-token-123456' } },
      env,
      fakeCtx
    );
    expect(aliasRes.status).toBe(200);
  });

  it('approves and rejects listings via shared helper, audits, bumps cache, and invokes IndexNow', async () => {
    const { sqlite, db } = createTestDb();
    const env = makeEnv(sqlite);

    const [adminUser] = await db.select().from(users).where(eq(users.role, 'admin')).limit(1);
    if (!adminUser) {
      await db.insert(users).values({
        id: 'usr_admin_test',
        phone_e164: '+84976701703',
        display_name: 'Admin Test',
        role: 'admin',
        status: 'active',
        created_at: 1_700_000_000,
        updated_at: 1_700_000_000,
      });
    }

    const [listing] = await db.select().from(listings).limit(1);
    expect(listing).toBeTruthy();
    await db
      .update(listings)
      .set({ status: 'pending' })
      .where(eq(listings.id, listing!.id));

    const indexSpy = vi.spyOn(indexnow, 'submitListingIndexNowById').mockResolvedValue(undefined);

    const rejectMissingReason = await adminApiApp.request(
      `/api/admin/listings/${listing!.id}/reject`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer test-admin-token-123456',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      },
      env,
      fakeCtx
    );
    expect(rejectMissingReason.status).toBe(400);
    const rejectJson = (await rejectMissingReason.json()) as { error: { code: string } };
    expect(rejectJson.error.code).toBe('REASON_REQUIRED');

    const beforeCache = await db
      .select()
      .from(settings)
      .where(eq(settings.key, 'cache_version'))
      .get();

    const approveRes = await adminApiApp.request(
      `/api/admin/listings/${listing!.id}/approve`,
      {
        method: 'POST',
        headers: { Authorization: 'Bearer test-admin-token-123456' },
      },
      env,
      fakeCtx
    );
    expect(approveRes.status).toBe(200);
    expect(indexSpy).toHaveBeenCalledWith(expect.anything(), listing!.id, expect.anything());

    const updated = await db.select().from(listings).where(eq(listings.id, listing!.id)).get();
    expect(updated?.status).toBe('active');

    const afterCache = await db
      .select()
      .from(settings)
      .where(eq(settings.key, 'cache_version'))
      .get();
    expect(afterCache?.value_json).not.toBe(beforeCache?.value_json);

    const audits = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entity_id, listing!.id));
    expect(audits.some((a) => a.action === 'listing.approve' && a.diff_json?.includes('admin_api'))).toBe(
      true
    );

    indexSpy.mockRestore();
  });

  it('PUT /listings/:id/partner sets partner_id, owner_kind, and is_managed together', async () => {
    const { sqlite, db } = createTestDb();
    const env = makeEnv(sqlite);

    const [adminUser] = await db.select().from(users).where(eq(users.role, 'admin')).limit(1);
    if (!adminUser) {
      await db.insert(users).values({
        id: 'usr_admin_test2',
        phone_e164: '+84976701703',
        display_name: 'Admin Test',
        role: 'admin',
        status: 'active',
        created_at: 1_700_000_000,
        updated_at: 1_700_000_000,
      });
    }

    const [listing] = await db.select().from(listings).limit(1);
    const [partner] = await db.select().from(partners).limit(1);
    expect(listing).toBeTruthy();
    expect(partner).toBeTruthy();

    const assignRes = await adminApiApp.request(
      `/api/admin/listings/${listing!.id}/partner`,
      {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer test-admin-token-123456',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ partner_id: partner!.id }),
      },
      env,
      fakeCtx
    );
    expect(assignRes.status).toBe(200);
    const assignJson = (await assignRes.json()) as {
      listing: { partner_id: string | null; owner_kind: string; is_managed: boolean; managed: boolean };
    };
    expect(assignJson.listing.partner_id).toBe(partner!.id);
    expect(assignJson.listing.owner_kind).toBe('partner');
    expect(assignJson.listing.is_managed).toBe(true);
    expect(assignJson.listing.managed).toBe(true);

    const clearRes = await adminApiApp.request(
      `/api/admin/listings/${listing!.id}/partner`,
      {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer test-admin-token-123456',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ partner_id: null }),
      },
      env,
      fakeCtx
    );
    expect(clearRes.status).toBe(200);
    const clearJson = (await clearRes.json()) as {
      listing: { partner_id: string | null; owner_kind: string; is_managed: boolean; managed: boolean };
    };
    expect(clearJson.listing.partner_id).toBeNull();
    expect(clearJson.listing.owner_kind).toBe('self');
    expect(clearJson.listing.is_managed).toBe(false);
    expect(clearJson.listing.managed).toBe(false);
  });

  it('GET /listings/:id blocks badge on PHOTO_OLD flag and returns valid public media keys', async () => {
    const { sqlite, db } = createTestDb();
    const env = makeEnv(sqlite);
    const [listing] = await db.select().from(listings).limit(1);
    expect(listing).toBeTruthy();

    await db.insert(moderationFlags).values({
      id: 'flg_photo_old_test',
      listing_id: listing!.id,
      code: 'PHOTO_OLD',
      severity: 2,
      detail: 'Ảnh cũ',
      auto: false,
      created_at: 1_700_000_000,
      updated_at: 1_700_000_000,
    });

    await db.insert(photos).values({
      id: 'pho_t41_test',
      listing_id: listing!.id,
      r2_key_base: `l/${listing!.id}/pho_t41_test`,
      width: 1600,
      height: 1200,
      is_cover: true,
      captured_at: 1_700_000_000,
      captured_at_source: 'admin',
      uploaded_by: listing!.created_by,
      dhash: '0000000000000000',
      created_at: 1_700_000_000,
      updated_at: 1_700_000_000,
    });

    const res = await adminApiApp.request(
      `/api/admin/listings/${listing!.id}`,
      { method: 'GET', headers: { Authorization: 'Bearer test-admin-token-123456' } },
      env,
      fakeCtx
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      badges: { photoOldBlocked: boolean; showManaged: boolean };
      photos: Array<{ urls: { w480: string; w960: string; w1600: string } }>;
      amenities: string[];
    };
    expect(json.badges.photoOldBlocked).toBe(true);
    expect(json.badges.showManaged).toBe(false);
    expect(Array.isArray(json.amenities)).toBe(true);
    expect(json.photos.length).toBeGreaterThan(0);
    const w960Key = new URL(json.photos[0]!.urls.w960).pathname.replace(/^\/media\//, '');
    expect(isValidPublicMediaKey(w960Key)).toBe(true);
  });
});
