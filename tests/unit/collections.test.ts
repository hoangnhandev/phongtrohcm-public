import { describe, expect, it } from 'vitest';
import {
  clampIndexMin,
  getTrailingSlashRedirectPath,
  meetsIndexThreshold,
  NAMED_QUAN_DB_SLUGS,
  resolveAreaUrlSlug,
  resolveCollectionRobots,
  resolveCollectionType,
  resolvePriceBand,
  toCanonicalAreaSlug,
} from '@/lib/collections';

describe('T08 collections helpers', () => {
  it('resolves named quận aliases to canonical quan- slugs with 301 flag', () => {
    for (const slug of NAMED_QUAN_DB_SLUGS) {
      expect(toCanonicalAreaSlug(slug)).toBe(`quan-${slug}`);
      expect(resolveAreaUrlSlug(slug)).toEqual({
        dbSlug: slug,
        canonicalUrlSlug: `quan-${slug}`,
        needsRedirect: true,
      });
      expect(resolveAreaUrlSlug(`quan-${slug}`)).toEqual({
        dbSlug: slug,
        canonicalUrlSlug: `quan-${slug}`,
        needsRedirect: false,
      });
    }

    // Numbered districts, Thu Duc, and huyen stay as-is
    expect(resolveAreaUrlSlug('quan-10')).toEqual({
      dbSlug: 'quan-10',
      canonicalUrlSlug: 'quan-10',
      needsRedirect: false,
    });
    expect(resolveAreaUrlSlug('thu-duc')).toEqual({
      dbSlug: 'thu-duc',
      canonicalUrlSlug: 'thu-duc',
      needsRedirect: false,
    });
    expect(resolveAreaUrlSlug('binh-chanh')).toEqual({
      dbSlug: 'binh-chanh',
      canonicalUrlSlug: 'binh-chanh',
      needsRedirect: false,
    });
  });

  it('computes 301 trailing-slash redirect paths while preserving query strings', () => {
    expect(getTrailingSlashRedirectPath('/phong-tro/quan-binh-thanh/', '')).toBe(
      '/phong-tro/quan-binh-thanh'
    );
    expect(getTrailingSlashRedirectPath('/phong-tro/quan-binh-thanh/', '?gia=3-5')).toBe(
      '/phong-tro/quan-binh-thanh?gia=3-5'
    );
    expect(getTrailingSlashRedirectPath('/', '')).toBeNull();
    expect(getTrailingSlashRedirectPath('/phong-tro/quan-binh-thanh', '')).toBeNull();
    expect(getTrailingSlashRedirectPath('/api/v1/listings/', '')).toBeNull();
  });

  it('enforces SPEC §3.3 robots and canonical rules', () => {
    // Clean URL with missing page_index_state row -> noindex,follow + self canonical
    expect(
      resolveCollectionRobots({
        cleanPath: '/phong-tro/quan-binh-thanh',
        hasQueryParams: false,
        pageIndexRow: null,
      })
    ).toEqual({
      indexable: false,
      robots: 'noindex,follow',
      canonicalUrl: 'https://phongtrohcm.com/phong-tro/quan-binh-thanh',
    });

    // Clean URL with state='index' -> index,follow
    expect(
      resolveCollectionRobots({
        cleanPath: '/phong-tro/quan-binh-thanh',
        hasQueryParams: false,
        pageIndexRow: { state: 'index', override: null },
      })
    ).toEqual({
      indexable: true,
      robots: 'index,follow',
      canonicalUrl: 'https://phongtrohcm.com/phong-tro/quan-binh-thanh',
    });

    // Any query params -> noindex,follow + clean canonical
    expect(
      resolveCollectionRobots({
        cleanPath: '/phong-tro/quan-binh-thanh',
        hasQueryParams: true,
        pageIndexRow: { state: 'index', override: 'index' },
      })
    ).toEqual({
      indexable: false,
      robots: 'noindex,follow',
      canonicalUrl: 'https://phongtrohcm.com/phong-tro/quan-binh-thanh',
    });

    // Override='index' flips noindex row to index
    expect(
      resolveCollectionRobots({
        cleanPath: '/phong-tro/quan-binh-thanh',
        hasQueryParams: false,
        pageIndexRow: { state: 'noindex', override: 'index' },
      })
    ).toEqual({
      indexable: true,
      robots: 'index,follow',
      canonicalUrl: 'https://phongtrohcm.com/phong-tro/quan-binh-thanh',
    });

    // Override='noindex' forces noindex
    expect(
      resolveCollectionRobots({
        cleanPath: '/phong-tro/quan-binh-thanh',
        hasQueryParams: false,
        pageIndexRow: { state: 'index', override: 'noindex' },
      })
    ).toEqual({
      indexable: false,
      robots: 'noindex,follow',
      canonicalUrl: 'https://phongtrohcm.com/phong-tro/quan-binh-thanh',
    });
  });

  it('never counts demo listings toward INDEX_MIN threshold', () => {
    const demoOnly = Array.from({ length: 12 }, () => ({ status: 'active', is_demo: 1 }));
    expect(meetsIndexThreshold(demoOnly, 5)).toBe(false);

    const fourReal = [
      ...Array.from({ length: 4 }, () => ({ status: 'active', is_demo: 0 })),
      ...Array.from({ length: 6 }, () => ({ status: 'active', is_demo: 1 })),
    ];
    expect(meetsIndexThreshold(fourReal, 5)).toBe(false);

    const fiveReal = Array.from({ length: 5 }, () => ({ status: 'active', is_demo: 0 }));
    expect(meetsIndexThreshold(fiveReal, 5)).toBe(true);

    expect(clampIndexMin(2)).toBe(5);
    expect(clampIndexMin(20)).toBe(10);
    expect(clampIndexMin(7)).toBe(7);
  });

  it('maps collection type slugs to existing listings.type enum and rejects unknown types', () => {
    expect(resolveCollectionType('o-ghep')?.dbType).toBe('o-ghep');
    expect(resolveCollectionType('nha-nguyen-can')?.dbType).toBe('nha-nguyen-can');
    expect(resolveCollectionType('can-ho-dich-vu')?.dbType).toBe('chung-cu-mini');
    // phong-co-gac has no loft column in schema; dbType is null (renders empty state)
    expect(resolveCollectionType('phong-co-gac')?.dbType).toBeNull();
    expect(resolveCollectionType('unknown-type')).toBeNull();
  });

  it('parses price path slugs and rejects unknown price bands', () => {
    expect(resolvePriceBand('duoi-3-trieu')?.price_max).toBe(2_999_999);
    expect(resolvePriceBand('3-5-trieu')).toMatchObject({
      price_min: 3_000_000,
      price_max: 5_000_000,
    });
    expect(resolvePriceBand('5-7-trieu')).toMatchObject({
      price_min: 5_000_000,
      price_max: 7_000_000,
    });
    expect(resolvePriceBand('tren-7-trieu')?.price_min).toBe(7_000_001);
    expect(resolvePriceBand('10-20-trieu')).toBeNull();
  });
});
