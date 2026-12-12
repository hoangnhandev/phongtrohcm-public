import { describe, expect, it } from 'vitest';
import { deriveOgMediaKey, getMediaKeyFallback } from '@/lib/media';
import { getRobotsTxt, PRODUCTION_ROBOTS_TXT, STAGING_ROBOTS_TXT } from '@/lib/robots';
import {
  buildAreaMeta,
  buildBreadcrumbJsonLd,
  buildCollectionItemListJsonLd,
  buildHomeMeta,
  buildListingJsonLd,
  buildListingMeta,
  buildOgImageUrl,
  buildOrganizationJsonLd,
  buildSchoolMeta,
  buildWebSiteJsonLd,
  serializeJsonLd,
} from '@/lib/seo';
import {
  buildSitemapIndexXml,
  buildUrlSetXml,
  escapeXml,
  getSitemapListingPageCount,
  isPageIndexRowIndexable,
  SITEMAP_PAGE_SIZE,
} from '@/lib/sitemap';

describe('SEO meta templates (SPEC §9.1)', () => {
  it('builds home meta matching SPEC §9.1', () => {
    const meta = buildHomeMeta();
    expect(meta.title).toBe(
      'Phòng trọ TPHCM đã kiểm duyệt, giá rõ ràng | phongtrohcm.com'
    );
    expect(meta.description).toContain('Xem phòng rồi mới cọc');
  });

  it('builds area meta with MM/YYYY, count, and min price', () => {
    const meta = buildAreaMeta({
      areaName: 'Quận Bình Thạnh',
      count: 12,
      minPriceVnd: 3200000,
      now: new Date(2026, 11, 1), // Dec 2026
    });
    expect(meta.title).toBe(
      'Phòng trọ Quận Bình Thạnh giá rẻ, đã kiểm duyệt 12/2026 | phongtrohcm.com'
    );
    expect(meta.description).toContain('12 phòng trọ Quận Bình Thạnh còn trống');
    expect(meta.description).toContain('3.200.000đ');
    expect(meta.description).toContain('Xem phòng rồi mới cọc');
  });

  it('builds school meta with 3 km radius', () => {
    const meta = buildSchoolMeta({
      schoolName: 'ĐH Hutech',
      count: 6,
      minPriceVnd: 3500000,
    });
    expect(meta.title).toBe('Phòng trọ gần ĐH Hutech (bán kính 3 km) | phongtrohcm.com');
    expect(meta.description).toContain('6 phòng trọ gần ĐH Hutech');
  });

  it('builds listing meta with keyword-first title, price in trieu, and district', () => {
    const meta = buildListingMeta({
      title: 'Phòng gác lửng 22m2 gần Hutech',
      priceMonth: 4500000,
      wardName: 'Phường 25',
      areaName: 'Quận Bình Thạnh',
      isManaged: true,
    });
    expect(meta.title).toContain('Quận Bình Thạnh');
    expect(meta.title).toContain('4,5tr');
    expect(meta.title).not.toContain('…');
    expect(meta.title.length).toBeLessThanOrEqual(65);
    expect(meta.description).toContain('Do phongtrohcm.com quản lý');
    expect(meta.description).toContain('Xem phòng rồi mới cọc');
  });

  it('formats all 14 production listing titles + long-name + no-m2 cases within 65 chars without cutting words', () => {
    const fixtures = [
      { title: '1PN tách bếp ban công P101, 19 đường số 21, An Lạc, Bình Tân, 6,9tr', priceMonth: 6900000, wardName: 'Phường Bình Tân', areaName: 'Bình Tân' },
      { title: 'Duplex 30m2 máy lạnh P.B01, 232 Chiến Lược, Bình Trị Đông B, 3,5tr', priceMonth: 3500000, wardName: 'Phường Bình Tân', areaName: 'Bình Tân' },
      { title: 'Kiot 2 mặt tiền 285/36B Lê Văn Quới, Bình Tân, vừa ở vừa kinh doanh', priceMonth: 5200000, wardName: 'Phường Bình Tân', areaName: 'Bình Tân' },
      { title: 'Kiot 25m2 mặt tiền 7/10 đường số 7, An Lạc A, Bình Tân, giá 6,8tr', priceMonth: 6800000, wardName: 'Phường Bình Tân', areaName: 'Bình Tân' },
      { title: 'Mặt bằng góc 2 mặt tiền 238D Lưu Hữu Phước, Phú Định, Q8, 7tr', priceMonth: 7000000, wardName: 'Phường Chánh Hưng', areaName: 'Quận 8' },
      { title: 'Phòng có gác 18m2 máy lạnh 285/36B Lê Văn Quới, Bình Tân, giá 3,4tr', priceMonth: 3400000, wardName: 'Phường Bình Tân', areaName: 'Bình Tân' },
      { title: 'Studio 20m2 cửa sổ P102, 204/131/8 An Dương Vương, 3,9tr', priceMonth: 3900000, wardName: 'Phường Phú Thọ', areaName: 'Quận 6' },
      { title: 'Studio 20m2 cửa sổ T2 P202, 204/131/8 An Dương Vương, 3,9tr', priceMonth: 3900000, wardName: 'Phường Phú Thọ', areaName: 'Quận 6' },
      { title: 'Studio 20m2 cửa sổ tầng 3 P303, 7/10 đường số 7, Bình Tân, 4,5tr', priceMonth: 4500000, wardName: 'Phường Bình Tân', areaName: 'Bình Tân' },
      { title: 'Studio 20m2 cửa sổ thang máy P202, 7/10 đường số 7, Bình Tân, 4,5tr', priceMonth: 4500000, wardName: 'Phường Bình Tân', areaName: 'Bình Tân' },
      { title: 'Studio 25m2 cửa sổ P102, 19 đường số 21, An Lạc, Bình Tân, 4,9tr', priceMonth: 4900000, wardName: 'Phường Bình Tân', areaName: 'Bình Tân' },
      { title: 'Studio 25m2 cửa sổ P103, 631/6 Lê Đức Thọ, Gò Vấp, giá 4,8tr', priceMonth: 4800000, wardName: 'Phường An Nhơn', areaName: 'Gò Vấp' },
      { title: 'Studio 28m2 tầng 1 P101, 204/131/8 An Dương Vương, 4,5tr', priceMonth: 4500000, wardName: 'Phường Phú Thọ', areaName: 'Quận 6' },
      { title: 'Studio 30m2 ban công cửa sổ P301, 146 đường số 18, Bình Tân, 4,9tr', priceMonth: 4900000, wardName: 'Phường Bình Tân', areaName: 'Bình Tân' },
    ];

    for (const f of fixtures) {
      const { title } = buildListingMeta(f);
      expect(title.length).toBeLessThanOrEqual(65);
      expect(title).not.toContain('…');
      expect(title).toContain(f.areaName);
      expect(title).toMatch(/\d+(?:,\d+)?tr\b/);
      expect(title).not.toMatch(/\bP\.?[A-Z]?\d{2,4}\b/i);
      expect(title).not.toContain('204/131/8');
      expect(title).not.toContain('285/36B');
      expect(title).not.toContain('7/10');
    }

    // Long-name case (120-char title)
    const longMeta = buildListingMeta({
      title: 'Studio 25m2 ban công cửa sổ máy lạnh thang máy P505, 123/45 Nguyễn Thị Minh Khai nối dài khu dân cư cao cấp, Quận 1, 8,5tr',
      priceMonth: 8500000,
      wardName: 'Phường Bến Nghé',
      areaName: 'Quận 1',
    });
    expect(longMeta.title.length).toBeLessThanOrEqual(65);
    expect(longMeta.title).not.toContain('…');
    expect(longMeta.title).toContain('Quận 1');
    expect(longMeta.title).toContain('8,5tr');

    // No m2 case
    const noM2Meta = buildListingMeta({
      title: 'Phòng trọ giờ tự do P201, 45 Lê Lợi, Quận 1, 3,2tr',
      priceMonth: 3200000,
      wardName: 'Phường Bến Thành',
      areaName: 'Quận 1',
    });
    expect(noM2Meta.title.length).toBeLessThanOrEqual(65);
    expect(noM2Meta.title).not.toContain('…');
    expect(noM2Meta.title).toContain('Quận 1');
    expect(noM2Meta.title).toContain('3,2tr');

    // 5 demo fixtures (superscript/spaced m², Nhà trọ mới xây, capitalization)
    const demoFixtures = [
      { title: 'Nhà trọ mới xây, phòng 20 m², máy lạnh, có bảo vệ', priceMonth: 4900000, wardName: 'Phường 25', areaName: 'Bình Thạnh', expectedArea: '20m2', expectedPrefix: 'Nhà trọ' },
      { title: 'Phòng 18 m² WC riêng, giờ tự do, hợp sinh viên', priceMonth: 3300000, wardName: 'Phường 5', areaName: 'Gò Vấp', expectedArea: '18m2', expectedPrefix: 'Phòng' },
      { title: 'Phòng 21 m² sạch sẽ, gần chợ Hạnh Thông Tây, chính chủ', priceMonth: 3800000, wardName: 'Phường 11', areaName: 'Gò Vấp', expectedArea: '21m2', expectedPrefix: 'Phòng' },
      { title: 'Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech', priceMonth: 4500000, wardName: 'Phường 25', areaName: 'Bình Thạnh', expectedArea: '22m2', expectedPrefix: 'Phòng' },
      { title: 'Studio 25 m² có ban công, bếp riêng, nội thất đầy đủ', priceMonth: 5500000, wardName: 'Phường 25', areaName: 'Bình Thạnh', expectedArea: '25m2', expectedPrefix: 'Studio' },
    ];
    for (const d of demoFixtures) {
      const { title } = buildListingMeta(d);
      expect(title.length).toBeLessThanOrEqual(65);
      expect(title).not.toContain('…');
      expect(title).toContain(d.expectedArea);
      expect(title).toContain(d.areaName);
      expect(title.startsWith(d.expectedPrefix)).toBe(true);
      expect(title.charAt(0)).toBe(title.charAt(0).toUpperCase());
    }
  });

  it('builds OG image URLs and falls back from webp to PNG/JPG', () => {
    expect(buildOgImageUrl(null)).toBe('https://phongtrohcm.com/brand/og-default.png');
    expect(buildOgImageUrl('l/lst_demo_01/pho_demo_01.jpg')).toBe(
      'https://phongtrohcm.com/media/l/lst_demo_01/pho_demo_01-og.jpg'
    );
    expect(buildOgImageUrl('l/lst_demo_01/pho_demo_01.webp')).toBe(
      'https://phongtrohcm.com/brand/og-default.png'
    );
    expect(buildOgImageUrl('l/lst_demo_01/pho_demo_01.webp', '/og/quan-binh-thanh.png')).toBe(
      'https://phongtrohcm.com/og/quan-binh-thanh.png'
    );
    expect(deriveOgMediaKey('l/lst_1/pho_1')).toBe('l/lst_1/pho_1-og.webp');
    expect(getMediaKeyFallback('l/lst_demo_01/pho_demo_01-og.webp')).toBe(
      'l/lst_demo_01/pho_demo_01.webp'
    );
  });
});

describe('JSON-LD schemas (SPEC §9.2)', () => {
  it('builds site-wide Organization and WebSite with SearchAction', () => {
    const org = buildOrganizationJsonLd();
    expect(org['@type']).toBe('Organization');
    expect(org.telephone).toBe('+84976701703');
    expect(org.url).toBe('https://phongtrohcm.com');

    const site = buildWebSiteJsonLd();
    expect(site['@type']).toBe('WebSite');
    expect(site.potentialAction).toBeUndefined();
  });

  it('builds BreadcrumbList and ItemList for collections', () => {
    const bc = buildBreadcrumbJsonLd([
      { name: 'Trang chủ', url: '/' },
      { name: 'Quận Bình Thạnh', url: '/phong-tro/quan-binh-thanh' },
    ]);
    expect(bc['@type']).toBe('BreadcrumbList');
    expect((bc.itemListElement as unknown[]).length).toBe(2);

    const list = buildCollectionItemListJsonLd([
      { name: 'Phòng A', url: '/phong/phong-a-DEMO01' },
    ]);
    expect(list['@type']).toBe('ItemList');
    expect(list.numberOfItems).toBe(1);
  });

  it('builds Listing Accommodation JSON-LD with public geo, no house number, no fake ratings', () => {
    const ld = buildListingJsonLd({
      title: 'Phòng gác lửng 22m2',
      description: 'Mô tả phòng',
      url: '/phong/phong-gac-lung-DEMO01',
      type: 'co-gac',
      priceMonth: 4500000,
      status: 'active',
      areaM2: 22,
      wardName: 'Phường 25',
      areaName: 'Quận Bình Thạnh',
      publicLat: 10.802,
      publicLng: 106.714,
      images: ['/media/l/lst_demo_01/pho_demo_01-960.webp'],
      amenities: ['cho_de_xe', 'thang_may', 'may_lanh', 'gac_lung'],
    });

    const features = ld.amenityFeature as Array<{ name: string }>;
    expect(features.map((f) => f.name)).toEqual(['Chỗ để xe', 'Thang máy', 'Máy lạnh', 'Gác lửng']);
    for (const f of features) {
      expect(f.name).not.toContain('_');
    }

    expect(ld['@type']).toBe('Room');
    expect((ld.floorSize as Record<string, unknown>).value).toBe(22);
    expect((ld.address as Record<string, unknown>).streetAddress).toBeUndefined();
    expect((ld.geo as Record<string, unknown>).latitude).toBe(10.802);
    expect((ld.offers as Record<string, unknown>).priceCurrency).toBe('VND');
    expect((ld.offers as Record<string, unknown>).availability).toBe(
      'https://schema.org/InStock'
    );
    expect(ld.aggregateRating).toBeUndefined();
    expect(ld.review).toBeUndefined();

    const apt = buildListingJsonLd({
      title: 'Studio 30m2',
      description: 'Studio',
      url: '/phong/studio-DEMO02',
      type: 'chung-cu-mini',
      priceMonth: 6500000,
      status: 'rented',
      areaM2: 30,
      wardName: 'Phường 1',
      areaName: 'Quận 3',
      publicLat: 10.77,
      publicLng: 106.68,
      images: [],
      amenities: [],
    });
    expect(apt['@type']).toBe('Apartment');
    expect((apt.offers as Record<string, unknown>).availability).toBe(
      'https://schema.org/OutOfStock'
    );
  });

  it('escapes < in serialized JSON-LD to prevent script breakout', () => {
    const raw = serializeJsonLd({ name: '</script><script>alert(1)</script>' });
    expect(raw).not.toContain('</script>');
    expect(raw).toContain('\\u003c/script>');
  });
});

describe('Sitemap and robots (SPEC §9.3)', () => {
  it('only marks indexable page_index_state rows as indexable', () => {
    expect(isPageIndexRowIndexable({ state: 'index', override: null })).toBe(true);
    expect(isPageIndexRowIndexable({ state: 'noindex', override: null })).toBe(false);
    expect(isPageIndexRowIndexable({ state: 'noindex', override: 'index' })).toBe(true);
    expect(isPageIndexRowIndexable({ state: 'index', override: 'noindex' })).toBe(false);
  });

  it('paginates listing sitemaps at 5000 per file', () => {
    expect(SITEMAP_PAGE_SIZE).toBe(5000);
    expect(getSitemapListingPageCount(0)).toBe(0);
    expect(getSitemapListingPageCount(1)).toBe(1);
    expect(getSitemapListingPageCount(5000)).toBe(1);
    expect(getSitemapListingPageCount(5001)).toBe(2);
  });

  it('builds valid sitemap index and urlset XML with escaped entities', () => {
    const indexXml = buildSitemapIndexXml([
      { loc: '/sitemap-pages.xml', lastmod: '2026-12-01T00:00:00.000Z' },
      { loc: '/sitemap-listings-1.xml', lastmod: '2026-12-01T00:00:00.000Z' },
    ]);
    expect(indexXml).toContain('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(indexXml).toContain('<loc>https://phongtrohcm.com/sitemap-pages.xml</loc>');
    expect(indexXml).toContain('<loc>https://phongtrohcm.com/sitemap-listings-1.xml</loc>');

    const urlsetXml = buildUrlSetXml([
      { loc: '/phong/test&1', lastmod: '2026-12-01T00:00:00.000Z' },
    ]);
    expect(urlsetXml).toContain('<loc>https://phongtrohcm.com/phong/test&amp;1</loc>');
    expect(escapeXml('<>"\'&')).toBe('&lt;&gt;&quot;&apos;&amp;');
  });

  it('serves environment-specific robots.txt', () => {
    expect(getRobotsTxt('staging')).toBe(STAGING_ROBOTS_TXT);
    expect(getRobotsTxt('production')).toBe(PRODUCTION_ROBOTS_TXT);
    expect(PRODUCTION_ROBOTS_TXT).toContain('Disallow: /admin');
    expect(PRODUCTION_ROBOTS_TXT).toContain('Disallow: /*?*');
    expect(PRODUCTION_ROBOTS_TXT).toContain('Sitemap: https://phongtrohcm.com/sitemap.xml');
  });
});
