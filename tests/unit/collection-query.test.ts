import { describe, expect, it } from 'vitest';
import { buildCollectionQueryUrl, parseCollectionUrlQuery } from '@/lib/collection-query';

describe('T09 collection-query aliases & URL sync', () => {
  it('parses SPEC aliases sap-xep, noi-that, and dt alongside canonical names', () => {
    const sp = new URLSearchParams(
      'xac-minh=1&gia=3-5&dt=15-25&noi-that=day-du&sap-xep=gia-tang'
    );
    const parsed = parseCollectionUrlQuery(sp);

    expect(parsed.verified).toBe(false);
    expect(parsed.priceMin).toBe(3_000_000);
    expect(parsed.priceMax).toBe(5_000_000);
    expect(parsed.areaM2Min).toBe(15);
    expect(parsed.areaM2Max).toBe(25);
    expect(parsed.furniture).toBe('full');
    expect(parsed.sort).toBe('gia-tang');
    expect(parsed.filters).toMatchObject({
      verified: false,
      gia: '3-5',
      areaM2: '15-25',
      furniture: 'full',
      sort: 'gia-tang',
    });
  });

  it('maps Vietnamese noi-that values trong/co-ban/day-du to none/basic/full', () => {
    expect(parseCollectionUrlQuery(new URLSearchParams('noi-that=trong')).furniture).toBe('none');
    expect(parseCollectionUrlQuery(new URLSearchParams('noi-that=co-ban')).furniture).toBe('basic');
    expect(parseCollectionUrlQuery(new URLSearchParams('noi-that=day-du')).furniture).toBe('full');
    expect(parseCollectionUrlQuery(new URLSearchParams('furniture=basic')).furniture).toBe('basic');
  });

  it('supports sap_xep, sap-xep, and sort aliases with fallback to defaultSort', () => {
    expect(parseCollectionUrlQuery(new URLSearchParams('sap_xep=gia-giam')).sort).toBe('gia-giam');
    expect(parseCollectionUrlQuery(new URLSearchParams('sap-xep=gia-tang')).sort).toBe('gia-tang');
    expect(parseCollectionUrlQuery(new URLSearchParams('sort=moi')).sort).toBe('moi');
    expect(
      parseCollectionUrlQuery(new URLSearchParams('sap-xep=invalid'), {
        defaultSort: 'gan-truong',
      }).sort
    ).toBe('gan-truong');
  });

  it('builds synced collection URLs preserving other params and removing cleared ones', () => {
    expect(
      buildCollectionQueryUrl('/phong-tro/quan-binh-thanh', '?gia=3-5', { 'xac-minh': '1' })
    ).toBe('/phong-tro/quan-binh-thanh?gia=3-5&xac-minh=1');

    expect(
      buildCollectionQueryUrl('/phong-tro/quan-binh-thanh', '?gia=3-5&xac-minh=1', {
        gia: null,
      })
    ).toBe('/phong-tro/quan-binh-thanh?xac-minh=1');

    expect(
      buildCollectionQueryUrl('/phong-tro/quan-binh-thanh', '?xac-minh=1', { 'xac-minh': null })
    ).toBe('/phong-tro/quan-binh-thanh');
  });
});
