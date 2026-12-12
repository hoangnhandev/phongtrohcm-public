import { expect, test } from '@playwright/test';

test.describe('T27 — SEO meta, JSON-LD, sitemaps, robots', () => {
  test('home page has SPEC §9.1 meta, theme-color, OG image, and site-wide JSON-LD', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(
      'Phòng trọ TPHCM đã kiểm duyệt, giá rõ ràng | phongtrohcm.com'
    );

    const themeColor = await page.locator('meta[name="theme-color"]').getAttribute('content');
    expect(themeColor).toBe('#0E4D5C');

    const ogImage = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(ogImage).toMatch(/^https?:\/\/.+\/brand\/og-default\.png$/);

    const ldScripts = await page.locator('script[type="application/ld+json"]').allTextContents();
    const parsed = ldScripts.map((s) => JSON.parse(s) as Record<string, unknown>);
    const types = parsed.map((p) => p['@type']);
    expect(types).toContain('Organization');
    expect(types).toContain('WebSite');

    const org = parsed.find((p) => p['@type'] === 'Organization');
    expect(org?.telephone).toBe('+84976701703');
  });

  test('collection page has BreadcrumbList + ItemList JSON-LD and area meta template', async ({
    page,
  }) => {
    await page.goto('/phong-tro/quan-binh-thanh');
    const title = await page.title();
    expect(title).toMatch(
      /^Phòng trọ (?:Quận )?Bình Thạnh giá rẻ, đã kiểm duyệt \d{2}\/\d{4} \| phongtrohcm\.com$/
    );

    const ldScripts = await page.locator('script[type="application/ld+json"]').allTextContents();
    const parsed = ldScripts.map((s) => JSON.parse(s) as Record<string, unknown>);
    const types = parsed.map((p) => p['@type']);
    expect(types).toContain('BreadcrumbList');
    expect(types).toContain('ItemList');
  });

  test('listing detail has Accommodation + Offer JSON-LD with no house number or fake ratings', async ({
    page,
  }) => {
    await page.goto('/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01');
    const title = await page.title();
    expect(title.length).toBeLessThanOrEqual(65);
    expect(title).toContain('| phongtrohcm.com');

    const ogImage = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(ogImage).toMatch(/^https?:\/\/.+\.(png|jpe?g)$/);

    const ldScripts = await page.locator('script[type="application/ld+json"]').allTextContents();
    const parsed = ldScripts.map((s) => JSON.parse(s) as Record<string, unknown>);
    const room = parsed.find((p) => p['@type'] === 'Room' || p['@type'] === 'Apartment');
    expect(room).toBeTruthy();
    expect((room?.address as Record<string, unknown>)?.streetAddress).toBeUndefined();
    expect((room?.offers as Record<string, unknown>)?.priceCurrency).toBe('VND');
    expect(room?.aggregateRating).toBeUndefined();
  });

  test('sitemap index, sitemap-pages, and sitemap-listings-1 return valid XML', async ({
    request,
  }) => {
    const indexRes = await request.get('/sitemap.xml');
    expect(indexRes.status()).toBe(200);
    expect(indexRes.headers()['content-type']).toContain('application/xml');
    expect(indexRes.headers()['cache-control']).toContain('max-age=3600');
    const indexXml = await indexRes.text();
    expect(indexXml).toContain('<sitemapindex');
    expect(indexXml).toContain('https://phongtrohcm.com/sitemap-pages.xml');
    expect(indexXml).toContain('https://phongtrohcm.com/sitemap-listings-1.xml');

    const pagesRes = await request.get('/sitemap-pages.xml');
    expect(pagesRes.status()).toBe(200);
    const pagesXml = await pagesRes.text();
    expect(pagesXml).toContain('<urlset');
    expect(pagesXml).toContain('<loc>https://phongtrohcm.com/</loc>');
    expect(pagesXml).toContain('<loc>https://phongtrohcm.com/huong-dan/tranh-lua-coc</loc>');

    const listingsRes = await request.get('/sitemap-listings-1.xml');
    expect(listingsRes.status()).toBe(200);
    const listingsXml = await listingsRes.text();
    expect(listingsXml).toContain('<urlset');
    expect(listingsXml).toContain('DEMO01');

    const invalidPageRes = await request.get('/sitemap-listings-0.xml');
    expect(invalidPageRes.status()).toBe(404);
  });
});
