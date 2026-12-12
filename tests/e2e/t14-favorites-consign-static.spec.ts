import { expect, test } from '@playwright/test';

test.describe('T14 — Favorites, consignment & static pages', () => {
  test('favorites add/remove persists across reload and shows price-drop state', async ({ page }) => {
    await page.goto('/phong-tro/quan-binh-thanh');

    const firstFavBtn = page.locator('[data-fav-btn]').first();
    await expect(firstFavBtn).toBeVisible();
    const listingId = await firstFavBtn.getAttribute('data-listing-id');
    expect(listingId).toBeTruthy();

    await firstFavBtn.click();
    await expect(firstFavBtn).toHaveAttribute('aria-pressed', 'true');

    // Reload and confirm persistence
    await page.reload();
    const persistedBtn = page.locator(`[data-fav-btn][data-listing-id="${listingId}"]`).first();
    await expect(persistedBtn).toHaveAttribute('aria-pressed', 'true');

    // Navigate to /yeu-thich and confirm saved room renders
    await page.goto('/yeu-thich');
    await expect(page.locator(`[data-fav-card="${listingId}"]`)).toBeVisible();

    // Inject a higher savedPrice to verify price-drop badge renders
    await page.evaluate((id) => {
      localStorage.setItem(
        'ptc_fav',
        JSON.stringify([{ id, savedAt: Date.now() - 86_400_000, savedPrice: 9_900_000 }])
      );
    }, listingId);
    await page.reload();
    await expect(page.locator('.badge-warn', { hasText: /Giảm/ })).toBeVisible();

    // Remove favorite and verify empty state persists across reload
    await page.locator(`[data-remove-fav="${listingId}"]`).click();
    await expect(page.locator('[data-fav-empty]')).toBeVisible();
    await page.reload();
    await expect(page.locator('[data-fav-empty]')).toBeVisible();
  });

  test('consignment form at /ky-gui validates and creates a consign lead', async ({ page }) => {
    await page.goto('/ky-gui');
    await expect(page.locator('h1')).toContainText('Gửi phòng cho phongtrohcm.com quản lý');

    // Invalid phone shows Vietnamese error
    await page.fill('#consign-name', 'Anh Minh');
    await page.fill('#consign-phone', '028123456');
    await page.selectOption('#consign-area', 'binh-thanh');
    await page.click('[data-consign-submit]');
    await expect(page.locator('[data-consign-error]')).toBeVisible();

    // Valid submission succeeds and shows hotline
    await page.fill('#consign-phone', '0909 888 777');
    await page.fill('#consign-count', '4');
    await page.fill('#consign-price', '4,5 triệu');
    await page.click('[data-consign-submit]');

    await expect(page.locator('[data-consign-success]')).toBeVisible();
    await expect(page.locator('[data-consign-success]')).toContainText('0976 701 703');
  });

  test('static pages render 200 with title, meta description, and canonical', async ({ page }) => {
    const routes = [
      '/huong-dan/tranh-lua-coc',
      '/cach-xac-minh',
      '/gioi-thieu',
      '/lien-he',
      '/quy-dinh-dang-tin',
      '/chinh-sach-bao-mat',
      '/dieu-khoan',
    ];

    for (const route of routes) {
      const res = await page.goto(route);
      expect(res?.status(), `${route} status`).toBe(200);
      const title = await page.title();
      expect(title.length, `${route} title`).toBeGreaterThan(10);
      const desc = await page.locator('meta[name="description"]').getAttribute('content');
      expect(desc && desc.length > 20, `${route} meta description`).toBe(true);
      const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
      expect(canonical, `${route} canonical`).toContain(`https://phongtrohcm.com${route}`);
    }
  });
});
