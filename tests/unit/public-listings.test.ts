import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Database as AppDatabase } from '@/db';
import { listActivePublicListings } from '@/db/public-listings';
import * as schema from '@/db/schema';
import { buildDemoSeedSql } from '@/db/seed-demo';

function createSeededDb() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const dir = resolve('drizzle');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = readFileSync(resolve(dir, file), 'utf8');
    for (const stmt of sql
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean)) {
      sqlite.exec(stmt);
    }
  }
  sqlite.exec(buildDemoSeedSql(1_700_000_000_000));
  const db = drizzle(sqlite, { schema }) as unknown as AppDatabase;
  return { sqlite, db };
}

describe('public-listings has_video mapping', () => {
  it('sets has_video true only for listings with a row in videos table', async () => {
    const { sqlite, db } = createSeededDb();

    const before = await listActivePublicListings(db, { includeDemo: true, limit: 8 });
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((item) => item.has_video === false)).toBe(true);

    const target = before[0];
    if (!target) throw new Error('expected at least one seeded listing');
    sqlite
      .prepare(
        `INSERT INTO videos (id, listing_id, r2_key, duration_s, size_bytes, captured_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'vid_test_01',
        target.id,
        `l/${target.id}/vid_test_01.mp4`,
        24,
        1_200_000,
        1_700_000_000_000,
        1_700_000_000_000,
        1_700_000_000_000
      );

    const after = await listActivePublicListings(db, { includeDemo: true, limit: 8 });
    const withVideo = after.find((item) => item.id === target.id);
    const withoutVideo = after.filter((item) => item.id !== target.id);

    expect(withVideo?.has_video).toBe(true);
    expect(withoutVideo.every((item) => item.has_video === false)).toBe(true);

    sqlite.close();
  });
});
