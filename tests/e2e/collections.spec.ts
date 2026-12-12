import { expect, test } from '@playwright/test';

test.describe('T08 collection pages', () => {
  test('Bình Thạnh canonical collection renders H1, listing cards with 5 costs & badges', async ({
    page,
  }) => {
    const res = await page.goto('/phong-tro/quan-binh-thanh');
    expect(res?.status()).toBe(200);

    const h1 = page.locator('h1');
    await expect(h1).toHaveCount(1);
    await expect(h1).toContainText('Phòng trọ Bình Thạnh');

    const cards = page.locator('article.lcard');
    expect(await cards.count()).toBeGreaterThan(0);

    const firstCard = cards.first();
    await expect(firstCard.locator('.costs')).toContainText('Điện');
    await expect(firstCard.locator('.costs')).toContainText('Nước');
    await expect(firstCard.locator('.costs')).toContainText('Xe');
    await expect(firstCard.locator('.costs')).toContainText('Wifi');
    await expect(firstCard.locator('.costs')).toContainText('Rác');
    await expect(firstCard.locator('.tl .badge')).toBeVisible();
  });

  test('short named-quận alias 301s to canonical quan- URL', async ({ request }) => {
    const res = await request.get('/phong-tro/binh-thanh', { maxRedirects: 0 });
    expect(res.status()).toBe(301);
    expect(res.headers()['location']).toBe('/phong-tro/quan-binh-thanh');
  });

  test('trailing slash 301s to no-slash URL', async ({ request }) => {
    const res = await request.get('/phong-tro/quan-binh-thanh/', { maxRedirects: 0 });
    expect(res.status()).toBe(301);
    expect(res.headers()['location']).toBe('/phong-tro/quan-binh-thanh');
  });

  test('query-param URL emits noindex,follow and clean canonical', async ({ page }) => {
    await page.goto('/phong-tro/quan-binh-thanh?gia=3-5');
    const robots = await page.locator('meta[name="robots"]').getAttribute('content');
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(robots).toBe('noindex,follow');
    expect(canonical).toBe('https://phongtrohcm.com/phong-tro/quan-binh-thanh');
  });

  test('empty state renders cleanly for area/type with 0 listings', async ({ page }) => {
    const res = await page.goto('/phong-tro/can-gio');
    expect(res?.status()).toBe(200);
    await expect(page.locator('.empty-state')).toBeVisible();
    await expect(page.locator('.empty-state h2')).toContainText('Khu vực này chưa có phòng đăng');
  });

  test('unknown area, ward, school, or type returns 404', async ({ request }) => {
    expect((await request.get('/phong-tro/khong-ton-tai')).status()).toBe(404);
    expect((await request.get('/phong-tro/phuong-khong-ton-tai')).status()).toBe(404);
    expect((await request.get('/phong-tro/gan-truong-khong-ton-tai')).status()).toBe(404);
    expect((await request.get('/loai-khong-ton-tai/quan-binh-thanh')).status()).toBe(404);
  });

  test('filter sheet opens and closes with Escape', async ({ page }) => {
    await page.goto('/phong-tro/quan-binh-thanh');
    const trigger = page.locator('[data-filter-open]:visible').first();
    await trigger.click();

    const sheet = page.locator('#collection-filter-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('#filter-sheet-title')).toHaveText('Bộ lọc');

    await page.keyboard.press('Escape');
    await expect(page.locator('#collection-filter-root')).toBeHidden();
  });

  test('managed badge icon is 14x14, pill is 24px tall, and clears heart by >= 8px at 390px', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/phong-tro/quan-binh-thanh');

    const badge = page.locator('article.lcard .ph .badge-managed').first();
    await expect(badge).toBeVisible();

    const icon = badge.locator('img');
    await expect(icon).toBeVisible();

    const fav = badge.locator('xpath=ancestor::div[contains(@class,"ph")]').locator('.fav');
    const ph = badge.locator('xpath=ancestor::div[contains(@class,"ph")]');

    const [badgeBox, iconBox, favBox, phBox] = await Promise.all([
      badge.boundingBox(),
      icon.boundingBox(),
      fav.boundingBox(),
      ph.boundingBox(),
    ]);

    expect(badgeBox).not.toBeNull();
    expect(iconBox).not.toBeNull();
    expect(favBox).not.toBeNull();
    expect(phBox).not.toBeNull();

    // Icon must be ~14x14 (not inflated by .lcard .ph img)
    expect(iconBox!.width).toBeGreaterThanOrEqual(12);
    expect(iconBox!.width).toBeLessThanOrEqual(16);
    expect(iconBox!.height).toBeGreaterThanOrEqual(12);
    expect(iconBox!.height).toBeLessThanOrEqual(16);

    // Badge pill must be ~24px tall and hug content (much narrower than photo)
    expect(badgeBox!.height).toBeGreaterThanOrEqual(22);
    expect(badgeBox!.height).toBeLessThanOrEqual(26);
    expect(badgeBox!.width).toBeLessThan(phBox!.width * 0.75);

    // Badge right edge must clear heart button left edge by at least 8px
    expect(badgeBox!.x + badgeBox!.width).toBeLessThanOrEqual(favBox!.x - 8);
  });
});
