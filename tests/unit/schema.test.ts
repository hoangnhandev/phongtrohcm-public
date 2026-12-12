import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AREAS_SEED } from '@/db/data/geo-areas';
import { SCHOOLS_SEED } from '@/db/data/geo-schools';
import { WARDS_SEED } from '@/db/data/geo-wards';
import { buildGeoSeedSql } from '@/db/seed-geo';

function applyMigrations(sqlite: DatabaseSync) {
  const dir = resolve('drizzle');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = readFileSync(resolve(dir, file), 'utf8');
    const statements = sql
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      sqlite.exec(stmt);
    }
  }
}

function getGeoCounts(sqlite: DatabaseSync) {
  const count = (table: string) =>
    (sqlite.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number }).c;
  return {
    areas: count('areas'),
    wards: count('wards'),
    wardArea: count('ward_area'),
    schools: count('schools'),
  };
}

describe('D1 schema & geo seed', () => {
  it('applies migrations, has spec indexes, and seeds geo idempotently', () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec('PRAGMA foreign_keys = ON;');
    applyMigrations(sqlite);

    const tables = sqlite
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
      .all() as { name: string }[];
    expect(tables.length).toBe(29);

    const indexes = sqlite
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'`)
      .all() as { name: string }[];
    const indexNames = indexes.map((i) => i.name);

    expect(indexNames).toContain('idx_listings_status_area_price');
    expect(indexNames).toContain('idx_listings_status_ward');
    expect(indexNames).toContain('idx_listings_landlord');
    expect(indexNames).toContain('idx_listings_partner_status');
    expect(indexNames).toContain('idx_leads_partner_stage');
    expect(indexNames).toContain('idx_leads_stage_created');
    expect(indexNames).toContain('idx_photos_listing_sort');
    expect(indexNames).toContain('idx_photos_dhash');
    expect(indexNames).toContain('idx_crm_events_lead_at');
    expect(indexNames).toContain('idx_articles_status_published');
    expect(indexNames).toContain('idx_articles_category');
    expect(indexNames).toContain('idx_articles_area');
    expect(indexNames).toContain('idx_articles_school');
    expect(indexNames).toContain('idx_article_related_ref');

    const seedSql = buildGeoSeedSql();
    sqlite.exec(seedSql);
    const firstCounts = getGeoCounts(sqlite);

    sqlite.exec(seedSql);
    const secondCounts = getGeoCounts(sqlite);

    const expected = {
      areas: 22,
      wards: WARDS_SEED.length,
      wardArea: WARDS_SEED.reduce((acc, w) => acc + w.area_ids.length, 0),
      schools: SCHOOLS_SEED.length,
    };

    expect(firstCounts).toEqual(expected);
    expect(secondCounts).toEqual(firstCounts);
    expect(AREAS_SEED).toHaveLength(22);
    expect(SCHOOLS_SEED.length).toBeGreaterThanOrEqual(30);
    expect(SCHOOLS_SEED.length).toBeLessThanOrEqual(40);

    for (const ward of WARDS_SEED) {
      expect(ward.source_url).toMatch(/^https?:\/\//);
    }

    sqlite.close();
  });
});
