import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildHomeMeta,
  buildListingJsonLd,
  buildListingMeta,
  buildWebSiteJsonLd,
} from '@/lib/seo';
import { STATIC_INDEXABLE_PATHS } from '@/lib/sitemap';

describe('T34 SEO & cron path-key fixes', () => {
  it('buildHomeMeta includes phòng trọ TPHCM keyword', () => {
    const meta = buildHomeMeta();
    expect(meta.title).toContain('Phòng trọ TPHCM');
    expect(meta.description.toLowerCase()).toContain('phòng trọ tphcm');
    expect(meta.description.length).toBeLessThanOrEqual(160);
  });

  it('buildListingMeta does not duplicate price when title already has price', () => {
    const meta = buildListingMeta({
      title: 'Phòng studio ban công 4,5tr',
      priceMonth: 4_500_000,
      wardName: 'Phường Phú Thọ',
      areaName: 'Quận 6',
    });
    expect(meta.title).not.toContain('4,5 triệu/tháng');
    expect(meta.title.length).toBeLessThanOrEqual(65);
  });

  it('buildWebSiteJsonLd omits disallowed SearchAction', () => {
    const schema = buildWebSiteJsonLd();
    expect(schema['@type']).toBe('WebSite');
    expect(schema.potentialAction).toBeUndefined();
  });

  it('buildListingJsonLd always includes offers, address, and image', () => {
    const schema = buildListingJsonLd({
      title: 'Phòng trọ test',
      description: 'Mô tả',
      url: '/phong/test-1',
      type: 'chung-cu-mini',
      priceMonth: 4_500_000,
      status: 'active',
      areaM2: 25,
      wardName: 'Phường 1',
      areaName: 'Quận 10',
      publicLat: 10.77,
      publicLng: 106.66,
      images: [],
      amenities: ['may_lanh'],
    });
    expect(schema['@type']).toBe('Apartment');
    expect(schema.offers).toMatchObject({
      '@type': 'Offer',
      price: 4_500_000,
      priceCurrency: 'VND',
    });
    expect(schema.address).toMatchObject({
      '@type': 'PostalAddress',
      addressLocality: 'Phường 1',
    });
    expect(Array.isArray(schema.image)).toBe(true);
    expect((schema.image as string[]).length).toBeGreaterThan(0);
  });

  it('STATIC_INDEXABLE_PATHS includes /phong-tro hub', () => {
    expect(STATIC_INDEXABLE_PATHS).toContain('/phong-tro');
  });

  it('daily-cron uses /phong-tro/gan-<slug> and /phong-tro/<area>/<band> keys', () => {
    const cronSrc = readFileSync(resolve(process.cwd(), 'src/server/daily-cron.ts'), 'utf8');
    expect(cronSrc).toContain('/phong-tro/gan-${school.slug}');
    expect(cronSrc).toContain('/phong-tro/${area.slug}/${band.slug}');
    expect(cronSrc).not.toContain('/phong-tro-gan/');
    expect(cronSrc).not.toContain('/phong-tro-gia/');
  });
});
