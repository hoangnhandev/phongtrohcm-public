import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { Database as AppDatabase } from '@/db';
import * as schema from '@/db/schema';
import {
  bumpCacheVersion,
  getCacheVersionState,
  normalizeAreaCacheKey,
} from '@/lib/cache-version';
import {
  buildHtmlCacheKey,
  classifyCacheEntryAge,
  extractAreaKeyFromPath,
  HTML_CACHE_SWR_SECONDS,
  HTML_CACHE_TTL_SECONDS,
  isRequestCacheable,
  isResponseCacheable,
  resolveCacheVersionToken,
} from '@/lib/html-cache';

function createTestDb(): AppDatabase {
  const sqlite = new Database(':memory:');
  sqlite.exec(`
    CREATE TABLE settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  return drizzle(sqlite, { schema }) as unknown as AppDatabase;
}

describe('bumpCacheVersion', () => {
  it('increments global and the targeted area version without touching other areas', async () => {
    const db = createTestDb();

    const initial = await getCacheVersionState(db);
    expect(initial).toEqual({ global: 1, areas: {} });

    const afterBt = await bumpCacheVersion(db, { areaId: 'binh-thanh' });
    expect(afterBt).toEqual({ global: 2, areas: { 'binh-thanh': 1 } });

    const afterQ1 = await bumpCacheVersion(db, { areaId: '1' });
    expect(afterQ1).toEqual({ global: 3, areas: { 'binh-thanh': 1, '1': 1 } });

    const persisted = await getCacheVersionState(db);
    expect(persisted).toEqual({ global: 3, areas: { 'binh-thanh': 1, '1': 1 } });
  });

  it('normalizes raw area IDs (area-go-vap, area-quan-1) to match page cache tokens', async () => {
    expect(normalizeAreaCacheKey('area-go-vap')).toBe('go-vap');
    expect(normalizeAreaCacheKey('quan-go-vap')).toBe('go-vap');
    expect(normalizeAreaCacheKey('go-vap')).toBe('go-vap');
    expect(normalizeAreaCacheKey('area-quan-1')).toBe('1');
    expect(normalizeAreaCacheKey('quan-1')).toBe('1');
    expect(normalizeAreaCacheKey('1')).toBe('1');
    expect(normalizeAreaCacheKey('')).toBeNull();

    const db = createTestDb();
    const before = await getCacheVersionState(db);
    expect(resolveCacheVersionToken('/phong-tro/quan-go-vap', before)).toBe('g1:area:go-vap:0');
    expect(resolveCacheVersionToken('/phong-tro/go-vap', before)).toBe('g1:area:go-vap:0');
    expect(resolveCacheVersionToken('/phong-tro/quan-1', before)).toBe('g1:area:1:0');

    const afterGoVap = await bumpCacheVersion(db, { areaId: 'area-go-vap' });
    expect(resolveCacheVersionToken('/phong-tro/quan-go-vap', afterGoVap)).toBe('g2:area:go-vap:1');
    expect(resolveCacheVersionToken('/phong-tro/go-vap', afterGoVap)).toBe('g2:area:go-vap:1');
    expect(resolveCacheVersionToken('/phong-tro/quan-1', afterGoVap)).toBe('g2:area:1:0');

    const afterQ1 = await bumpCacheVersion(db, { areaId: 'area-quan-1' });
    expect(resolveCacheVersionToken('/phong-tro/quan-1', afterQ1)).toBe('g3:area:1:1');
    expect(resolveCacheVersionToken('/phong-tro/quan-go-vap', afterQ1)).toBe('g3:area:go-vap:1');
  });
});

describe('html-cache rules and keys', () => {
  it('extracts area key for district collections and uses global for home/cross-area', () => {
    expect(extractAreaKeyFromPath('/phong-tro/quan-binh-thanh')).toBe('binh-thanh');
    expect(extractAreaKeyFromPath('/phong-tro/quan-1')).toBe('1');
    expect(extractAreaKeyFromPath('/')).toBeNull();
    expect(extractAreaKeyFromPath('/phong-tro')).toBeNull();
    expect(extractAreaKeyFromPath('/phong/phong-dep-DEMO01')).toBeNull();
    expect(extractAreaKeyFromPath('/phong-tro/phuong-gia-dinh')).toBeNull();
  });

  it('produces distinct cache keys when area or global version bumps', () => {
    const v1 = { global: 1, areas: { 'binh-thanh': 1, '1': 1 } };
    const v2 = { global: 2, areas: { 'binh-thanh': 2, '1': 1 } };

    const home1 = buildHtmlCacheKey(new URL('https://phongtrohcm.com/'), v1).url;
    const home2 = buildHtmlCacheKey(new URL('https://phongtrohcm.com/'), v2).url;
    expect(home1).not.toBe(home2);

    const bt1 = buildHtmlCacheKey(new URL('https://phongtrohcm.com/phong-tro/quan-binh-thanh?gia=duoi-4'), v1).url;
    const bt2 = buildHtmlCacheKey(new URL('https://phongtrohcm.com/phong-tro/quan-binh-thanh?gia=duoi-4'), v2).url;
    expect(bt1).not.toBe(bt2);

    const q1a = buildHtmlCacheKey(new URL('https://phongtrohcm.com/phong-tro/quan-1'), v1).url;
    const q1b = buildHtmlCacheKey(new URL('https://phongtrohcm.com/phong-tro/quan-1'), v2).url;
    expect(q1a).not.toBe(q1b);

    // Bumping only global changes keys for /, /phong-tro, /phong-tro/quan-binh-thanh, school, listing
    const vOnlyGlobal = { global: 2, areas: { 'binh-thanh': 1, '1': 1 } };
    for (const path of [
      '/',
      '/phong-tro',
      '/phong-tro/quan-binh-thanh',
      '/nha-tro/dh-hutech',
      '/phong/studio-20m2-DEMO01',
    ]) {
      const k1 = buildHtmlCacheKey(new URL(`https://phongtrohcm.com${path}`), v1).url;
      const k2 = buildHtmlCacheKey(new URL(`https://phongtrohcm.com${path}`), vOnlyGlobal).url;
      expect(k1).not.toBe(k2);
    }

    // Bumping only an area changes that area's key, not another area's key
    const vOnlyBt = { global: 1, areas: { 'binh-thanh': 2, '1': 1 } };
    expect(
      buildHtmlCacheKey(new URL('https://phongtrohcm.com/phong-tro/quan-binh-thanh'), v1).url
    ).not.toBe(
      buildHtmlCacheKey(new URL('https://phongtrohcm.com/phong-tro/quan-binh-thanh'), vOnlyBt).url
    );
    expect(
      buildHtmlCacheKey(new URL('https://phongtrohcm.com/phong-tro/quan-1'), v1).url
    ).toBe(
      buildHtmlCacheKey(new URL('https://phongtrohcm.com/phong-tro/quan-1'), vOnlyBt).url
    );
  });

  it('bypasses non-GET, private/API routes, and session cookies', () => {
    expect(isRequestCacheable(new Request('https://phongtrohcm.com/'), new URL('https://phongtrohcm.com/'))).toBe(true);
    expect(isRequestCacheable(new Request('https://phongtrohcm.com/', { method: 'POST' }), new URL('https://phongtrohcm.com/'))).toBe(false);
    expect(isRequestCacheable(new Request('https://phongtrohcm.com/api/v1/health'), new URL('https://phongtrohcm.com/api/v1/health'))).toBe(false);
    expect(isRequestCacheable(new Request('https://phongtrohcm.com/media/l/a/b.webp'), new URL('https://phongtrohcm.com/media/l/a/b.webp'))).toBe(false);
    expect(isRequestCacheable(new Request('https://phongtrohcm.com/admin/dashboard'), new URL('https://phongtrohcm.com/admin/dashboard'))).toBe(false);
    expect(
      isRequestCacheable(
        new Request('https://phongtrohcm.com/', { headers: { cookie: 'pt_session=abc123' } }),
        new URL('https://phongtrohcm.com/')
      )
    ).toBe(false);
    expect(
      isRequestCacheable(
        new Request('https://phongtrohcm.com/yeu-thich', { headers: { cookie: 'ptc_s=tok_xyz' } }),
        new URL('https://phongtrohcm.com/yeu-thich')
      )
    ).toBe(false);
  });

  it('only stores 200 HTML responses without Set-Cookie', () => {
    expect(
      isResponseCacheable(new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }))
    ).toBe(true);
    expect(
      isResponseCacheable(new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } }))
    ).toBe(false);
    expect(
      isResponseCacheable(
        new Response('<html></html>', {
          status: 200,
          headers: { 'content-type': 'text/html', 'set-cookie': 'a=1' },
        })
      )
    ).toBe(false);
    expect(
      isResponseCacheable(
        new Response('<html></html>', {
          status: 200,
          headers: { 'content-type': 'text/html', 'cache-control': 'private, no-store' },
        })
      )
    ).toBe(false);
  });

  it('classifies fresh, stale-while-revalidate, and expired ages', () => {
    const now = 1_700_000_000_000;
    expect(classifyCacheEntryAge(now - 60_000, now)).toBe('fresh');
    expect(classifyCacheEntryAge(now - (HTML_CACHE_TTL_SECONDS + 10) * 1000, now)).toBe('stale');
    expect(
      classifyCacheEntryAge(
        now - (HTML_CACHE_TTL_SECONDS + HTML_CACHE_SWR_SECONDS + 10) * 1000,
        now
      )
    ).toBe('expired');
  });

  it('bypasses edge HTML cache for /dang-nhap', () => {
    const u1 = new URL('https://phongtrohcm.com/dang-nhap');
    const u2 = new URL('https://phongtrohcm.com/dang-nhap?error=zalo_code_invalid');
    expect(isRequestCacheable(new Request(u1), u1)).toBe(false);
    expect(isRequestCacheable(new Request(u2), u2)).toBe(false);
  });
});
