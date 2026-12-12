import { expect, test } from '@playwright/test';

test.describe('OG, Brand Icons, Empty Collections, and 404', () => {
  test('brand icons and site.webmanifest are linked in head and return 200', async ({ page, request }) => {
    await page.goto('/');

    await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute(
      'href',
      '/favicon.svg'
    );
    await expect(page.locator('link[rel="icon"][href="/favicon.ico"]')).toHaveCount(1);
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
      'href',
      '/apple-touch-icon.png'
    );
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/site.webmanifest');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0E4D5C');

    for (const path of [
      '/favicon.svg',
      '/favicon.ico',
      '/apple-touch-icon.png',
      '/icon-192.png',
      '/icon-512.png',
      '/icon-512-maskable.png',
    ]) {
      const res = await request.get(path);
      expect(res.status(), `${path} should be 200`).toBe(200);
    }

    const manifestRes = await request.get('/site.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      name: string;
      lang: string;
      theme_color: string;
      icons: Array<{ src: string }>;
    };
    expect(manifest.name).toBe('Phòng Trọ HCM');
    expect(manifest.lang).toBe('vi');
    expect(manifest.theme_color).toBe('#0E4D5C');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
  });

  test('valid empty collection returns 200, noindex, Vietnamese CTA, and no ItemList JSON-LD', async ({
    page,
  }) => {
    const res = await page.goto('/phong-tro/quan-10');
    expect(res?.status()).toBe(200);
    expect(res?.headers()['x-robots-tag'] ?? '').toContain('noindex');

    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('.empty-state')).toBeVisible();
    await expect(page.locator('.empty-state')).toContainText('0976 701 703');
    await expect(page.locator('.empty-state a[href="tel:0976701703"]')).toBeVisible();
    await expect(page.locator('.empty-state a[href="https://zalo.me/0976701703"]')).toBeVisible();
    await expect(page.locator('.empty-state a[href="/phong-tro"]')).toBeVisible();

    const jsonLdScripts = await page.locator('script[type="application/ld+json"]').allTextContents();
    for (const raw of jsonLdScripts) {
      const parsed = JSON.parse(raw) as { '@type'?: string };
      expect(parsed['@type']).not.toBe('ItemList');
    }
  });

  test('unknown route and unknown collection slug render branded Vietnamese 404 with HTTP 404 and noindex', async ({
    page,
  }) => {
    for (const badPath of ['/duong-dan-khong-ton-tai-404', '/phong-tro/khu-vuc-khong-ton-tai']) {
      const res = await page.goto(badPath);
      expect(res?.status(), `${badPath} should return 404`).toBe(404);
      expect(res?.headers()['x-robots-tag'] ?? '').toContain('noindex');

      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expect(page.locator('h1')).toContainText('Không tìm thấy');
      await expect(page.locator('form[role="search"] input[type="search"]')).toBeVisible();
      await expect(page.locator('main a[href="/phong-tro"]')).toBeVisible();
      await expect(page.locator('main a[href="/"]')).toBeVisible();
      await expect(page.locator('main a[href="tel:0976701703"]')).toBeVisible();
    }
  });

  test('OG tags are absolute, 200, and use og:type=article on guide pages', async ({
    page,
    request,
  }) => {
    // Home
    await page.goto('/');
    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'website');
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image'
    );
    const homeOg = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(homeOg).toMatch(/^https?:\/\/.+\/brand\/og-default\.png$/);
    expect((await request.get(homeOg!)).status()).toBe(200);
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute('content', '1200');
    await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute('content', '630');
    const homeAlt = await page.locator('meta[property="og:image:alt"]').getAttribute('content');
    expect(homeAlt?.length).toBeGreaterThan(5);

    // Collection
    await page.goto('/phong-tro/quan-binh-thanh');
    const colOg = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(colOg).toMatch(/^https?:\/\/.+\/og\/quan-binh-thanh\.png$/);
    expect((await request.get(colOg!)).status()).toBe(200);

    // Guide page -> og:type=article
    await page.goto('/huong-dan/tranh-lua-coc');
    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'article');
  });
});
