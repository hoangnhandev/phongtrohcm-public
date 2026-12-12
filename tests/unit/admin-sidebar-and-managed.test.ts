import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import * as schema from '@/db/schema';
import { buildDemoSeedSql } from '@/db/seed-demo';
import { getAdminOpsSidebarCounts } from '@/server/admin-ops';
import { getAdminSidebarCounts } from '@/server/admin-sidebar';
import { getAdminCrmBoard } from '@/server/crm';
import { getAdminModerationQueue } from '@/server/moderation';
import { listAdminPartners } from '@/server/partners';

function createSeededDb() {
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

describe('admin sidebar counts unification & filter=managed', () => {
  it('returns identical sidebar counts across all admin loaders and excludes click-only leads', async () => {
    const { db } = createSeededDb();
    const now = Math.floor(Date.now() / 1000);

    // Add 2 click-only leads (should NOT count in CRM sidebar badge) and 1 booking lead (SHOULD count)
    await db.insert(schema.leads).values([
      {
        id: 'lead_zalo_click_1',
        source: 'zalo_click',
        stage: 'new',
        created_at: now,
        updated_at: now,
      },
      {
        id: 'lead_call_click_1',
        source: 'call_click',
        stage: 'new',
        created_at: now,
        updated_at: now,
      },
      {
        id: 'lead_booking_1',
        source: 'booking',
        stage: 'new',
        tenant_name: 'Khách A',
        created_at: now,
        updated_at: now,
      },
    ]);

    const [direct, ops, queue, crm, partners] = await Promise.all([
      getAdminSidebarCounts(db),
      getAdminOpsSidebarCounts(db),
      getAdminModerationQueue(db),
      getAdminCrmBoard(db),
      listAdminPartners(db),
    ]);

    expect(direct.leads).toBe(1);
    expect(direct.managed).toBe(4);
    expect(direct.partners).toBe(1);
    expect(direct.self).toBeGreaterThanOrEqual(1);
    expect(ops).toEqual(direct);
    expect(queue.counts.sidebar).toEqual(direct);
    expect(crm.sidebar).toEqual(direct);
    expect(partners.sidebar).toEqual(direct);
  });

  it('filters /admin/duyet?filter=managed end-to-end and excludes self-posted listings', async () => {
    const { db } = createSeededDb();

    const allHandled = await getAdminModerationQueue(db, {
      tab: 'handled',
      ownerFilter: 'all',
    });
    expect(allHandled.items.length).toBe(5);
    expect(allHandled.counts.handled).toBe(5);

    const managedAuto = await getAdminModerationQueue(db, {
      tab: 'pending',
      ownerFilter: 'managed',
      autoFallbackToHandled: true,
    });
    expect(managedAuto.tab).toBe('handled');
    expect(managedAuto.counts.pending).toBe(0);
    expect(managedAuto.counts.handled).toBe(4);
    expect(managedAuto.items.length).toBe(4);
    expect(managedAuto.items.every((item) => item.owner_kind === 'partner')).toBe(true);
    expect(managedAuto.items.some((item) => item.public_id === 'DEMO05')).toBe(false);
    expect(managedAuto.banned_phrases.length).toBeGreaterThan(0);
  });
});
