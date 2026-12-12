import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertStagingOnly,
  buildDemoSeedSql,
  DEMO_ADMIN,
  DEMO_LISTINGS,
  DEMO_PARTNER,
  DEMO_SELF_LANDLORD,
} from '@/db/seed-demo';
import {
  getRobotsHeader,
  getRobotsTxt,
  PRODUCTION_ROBOTS_TXT,
  resolveAppEnv,
  STAGING_ROBOTS_TXT,
} from '@/lib/robots';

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

describe('T05 staging robots & noindex', () => {
  it('returns disallow-all robots.txt and noindex header in staging', () => {
    expect(getRobotsTxt('staging')).toBe(STAGING_ROBOTS_TXT);
    expect(getRobotsTxt('staging')).toContain('Disallow: /');
    expect(getRobotsHeader('staging')).toBe('noindex, nofollow');
  });

  it('returns production robots.txt and no X-Robots-Tag in production', () => {
    expect(getRobotsTxt('production')).toBe(PRODUCTION_ROBOTS_TXT);
    expect(getRobotsTxt('production')).toContain('Disallow: /admin');
    expect(getRobotsTxt('production')).toContain('Disallow: /chu-nha/');
    expect(getRobotsTxt('production')).toContain('Disallow: /api/');
    expect(getRobotsTxt('production')).toContain('Disallow: /tai-khoan');
    expect(getRobotsTxt('production')).toContain('Disallow: /*?*');
    expect(getRobotsTxt('production')).toContain('Sitemap: https://phongtrohcm.com/sitemap.xml');
    expect(getRobotsHeader('production')).toBeNull();
  });

  it('resolves runtime env with local override support', () => {
    expect(resolveAppEnv('staging', 'production')).toBe('staging');
    expect(resolveAppEnv('production', 'staging')).toBe('production');
    expect(resolveAppEnv('local', 'staging')).toBe('staging');
    expect(resolveAppEnv('local', undefined)).toBe('local');
  });
});

describe('T05 demo seed guard & idempotency', () => {
  it('refuses production and non-staging environments', () => {
    expect(() => assertStagingOnly('production', undefined)).toThrow(/production/i);
    expect(() => assertStagingOnly(undefined, 'production')).toThrow(/production/i);
    expect(() => assertStagingOnly('staging', 'production')).toThrow(/production/i);
    expect(() => assertStagingOnly('local', undefined)).toThrow(/staging-only/i);
    expect(() => assertStagingOnly(undefined, undefined)).toThrow(/staging-only/i);
    expect(() => assertStagingOnly('staging', undefined)).not.toThrow();
    expect(() => assertStagingOnly(undefined, 'staging')).not.toThrow();
  });

  it('seeds geo + demo data idempotently with is_demo=1 and no partner private phone', () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec('PRAGMA foreign_keys = ON;');
    applyMigrations(sqlite);

    const sql = buildDemoSeedSql(1_700_000_000_000);
    sqlite.exec(sql);

    const count = (table: string) =>
      (sqlite.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number }).c;

    const first = {
      users: count('users'),
      landlordProfiles: count('landlord_profiles'),
      partners: count('partners'),
      listings: count('listings'),
      listingCosts: count('listing_costs'),
      photos: count('photos'),
    };

    // Run a second time to verify idempotency
    sqlite.exec(sql);

    const second = {
      users: count('users'),
      landlordProfiles: count('landlord_profiles'),
      partners: count('partners'),
      listings: count('listings'),
      listingCosts: count('listing_costs'),
      photos: count('photos'),
    };

    expect(first).toEqual({
      users: 2,
      landlordProfiles: 1,
      partners: 1,
      listings: DEMO_LISTINGS.length,
      listingCosts: DEMO_LISTINGS.length,
      photos: DEMO_LISTINGS.length,
    });
    expect(second).toEqual(first);

    // Verify admin
    const admin = sqlite
      .prepare('SELECT id, phone_e164, role, phone_verified_at FROM users WHERE id = ?')
      .get(DEMO_ADMIN.id) as {
      id: string;
      phone_e164: string;
      role: string;
      phone_verified_at: number | null;
    };
    expect(admin.phone_e164).toBe('+84976701703');
    expect(admin.role).toBe('admin');
    expect(admin.phone_verified_at).toBeTypeOf('number');

    // Verify partner has no private phone and is_demo=1
    const partner = sqlite
      .prepare(
        'SELECT slug, name, status, commission_rate_bp, private_phone_e164, is_demo FROM partners WHERE id = ?'
      )
      .get(DEMO_PARTNER.id) as {
      slug: string;
      name: string;
      status: string;
      commission_rate_bp: number | null;
      private_phone_e164: string | null;
      is_demo: number;
    };
    expect(partner.slug).toBe('minh-trung-royalhomesg');
    expect(partner.name).toBe('Minh Trung Royalhomesg');
    expect(partner.status).toBe('active');
    expect(partner.commission_rate_bp).toBeNull();
    expect(partner.private_phone_e164).toBeNull();
    expect(partner.is_demo).toBe(1);

    // Verify self landlord profile is_demo=1
    const profile = sqlite
      .prepare('SELECT public_name, call_phone, is_demo FROM landlord_profiles WHERE user_id = ?')
      .get(DEMO_SELF_LANDLORD.id) as {
      public_name: string;
      call_phone: string;
      is_demo: number;
    };
    expect(profile.public_name).toBe('Cô Hạnh (demo)');
    expect(profile.call_phone).toBe('+84900000001');
    expect(profile.is_demo).toBe(1);

    // Verify all listings have is_demo=1 and stand-in photo alt="Ảnh minh hoạ"
    const demoPhotos = sqlite
      .prepare('SELECT alt, captured_at_source FROM photos')
      .all() as { alt: string; captured_at_source: string }[];
    for (const p of demoPhotos) {
      expect(p.alt).toBe('Ảnh minh hoạ');
      expect(p.captured_at_source).toBe('admin');
    }

    sqlite.close();
  });
});
