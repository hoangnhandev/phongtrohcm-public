import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import * as schema from '@/db/schema';
import { buildDemoSeedSql } from '@/db/seed-demo';
import { BookingError } from '@/server/booking';
import { CONSIGN_RATE_LIMIT_MAX, createConsignLead } from '@/server/consign';
import { lookupListingsByIds } from '@/server/favorites-lookup';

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

describe('T14 consignment lead & favorites lookup', () => {
  it('persists a consignment lead with source=consign_form and returns hotline', async () => {
    const { db } = createTestDb();
    const res = await createConsignLead(
      db,
      {
        owner_name: 'Anh Minh Trung',
        owner_phone: '0909 123 456',
        area_slug: 'binh-thanh',
        room_count: 6,
        expected_price: '4,5 triệu',
        note: 'Gần Hutech',
        turnstile_token: 'local-test-token',
      },
      { ip: '10.0.0.1', appEnv: 'local', hotline: '0976701703' }
    );

    expect(res.ok).toBe(true);
    expect(res.lead_id).toMatch(/^lead_/);
    expect(res.hotline_display).toBe('0976 701 703');

    const row = await db.select().from(schema.leads).where(eq(schema.leads.id, res.lead_id)).get();
    expect(row?.source).toBe('consign_form');
    expect(row?.listing_id).toBeNull();
    expect(row?.tenant_phone_e164).toBe('+84909123456');
    expect(row?.stage).toBe('new');
    expect(row?.message).toContain('binh-thanh');
  });

  it('rejects invalid Vietnamese mobile phone and Turnstile failures', async () => {
    const { db } = createTestDb();
    await expect(
      createConsignLead(
        db,
        {
          owner_name: 'Anh A',
          owner_phone: '02838123456',
          area_slug: 'binh-thanh',
          turnstile_token: 'local-test-token',
        },
        { ip: '10.0.0.2', appEnv: 'local' }
      )
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_PHONE' });

    await expect(
      createConsignLead(
        db,
        {
          owner_name: 'Anh A',
          owner_phone: '0909123456',
          area_slug: 'binh-thanh',
          turnstile_token: 'invalid-token',
        },
        { ip: '10.0.0.3', appEnv: 'local' }
      )
    ).rejects.toMatchObject({ status: 400, code: 'TURNSTILE_FAILED' });
  });

  it('enforces 5/hour/IP rate limit on consignment submissions', async () => {
    const { db } = createTestDb();
    for (let i = 0; i < CONSIGN_RATE_LIMIT_MAX; i++) {
      await createConsignLead(
        db,
        {
          owner_name: `Chủ nhà ${i}`,
          owner_phone: '0909123456',
          area_slug: 'binh-thanh',
          turnstile_token: 'local-test-token',
        },
        { ip: '10.0.0.9', appEnv: 'local', nowSec: 1_700_000_000 }
      );
    }

    await expect(
      createConsignLead(
        db,
        {
          owner_name: 'Chủ nhà 6',
          owner_phone: '0909123456',
          area_slug: 'binh-thanh',
          turnstile_token: 'local-test-token',
        },
        { ip: '10.0.0.9', appEnv: 'local', nowSec: 1_700_000_100 }
      )
    ).rejects.toBeInstanceOf(BookingError);
  });

  it('looks up public-safe favorite listings by IDs and hides demo in production', async () => {
    const { db } = createTestDb();
    const items = await lookupListingsByIds(db, ['DEMO01', 'DEMO02'], { appEnv: 'staging' });
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items[0]?.public_id).toBe('DEMO01');
    expect('house_number' in items[0]!).toBe(false);
    expect('lat' in items[0]!).toBe(false);

    const prodItems = await lookupListingsByIds(db, ['DEMO01'], { appEnv: 'production' });
    expect(prodItems).toEqual([]);
  });
});
