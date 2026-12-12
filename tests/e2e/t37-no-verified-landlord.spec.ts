import { test, expect } from '@playwright/test';

const FORBIDDEN_STRINGS = [
  'Chủ nhà đã được xác minh',
  'Đã xác minh chủ',
  'Chỉ phòng đã xác minh',
  'Đối chiếu CCCD',
];

const PUBLIC_PAGES = [
  '/',
  '/phong-tro',
  '/phong-tro/quan-binh-thanh',
  '/cach-xac-minh',
  '/yeu-thich',
  '/cam-nang/kinh-nghiem-thue-tro-an-toan-tranh-lua-coc',
  '/cam-nang/phong-tro-go-vap-chon-phuong-va-cach-tim-phong',
  '/cam-nang/cach-tinh-tien-dien-nuoc-phong-tro-tphcm',
];

test.describe('T37: remove verified landlord (CCCD) concept', () => {
  test('public pages do not contain removed verified-landlord copy', async ({ page }) => {
    for (const path of PUBLIC_PAGES) {
      const res = await page.goto(path, { waitUntil: 'domcontentloaded' });
      if (!path.startsWith('/cam-nang/')) {
        expect(res?.status(), `status for ${path}`).toBeLessThan(400);
      }
      if (res && res.status() < 400) {
        const bodyText = await page.locator('body').innerText();
        for (const forbidden of FORBIDDEN_STRINGS) {
          expect(bodyText, `${path} should not contain "${forbidden}"`).not.toContain(forbidden);
        }
      }
    }
  });

  test('listing detail page does not contain removed verified-landlord copy', async ({ page }) => {
    await page.goto('/phong-tro', { waitUntil: 'domcontentloaded' });
    const firstCardLink = page.locator('.lcard a[href^="/phong/"]').first();
    await expect(firstCardLink).toBeVisible();
    const href = await firstCardLink.getAttribute('href');
    expect(href).toBeTruthy();

    await page.goto(href!, { waitUntil: 'domcontentloaded' });
    const bodyText = await page.locator('body').innerText();
    for (const forbidden of FORBIDDEN_STRINGS) {
      expect(bodyText, `${href} should not contain "${forbidden}"`).not.toContain(forbidden);
    }
  });

  test('legacy ?xac-minh=1 returns normal list and managed badge still renders', async ({ page }) => {
    const res = await page.goto('/phong-tro?xac-minh=1', { waitUntil: 'domcontentloaded' });
    expect(res?.status()).toBe(200);
    await expect(page.locator('.lcard').first()).toBeVisible();
    await expect(page.getByText('Do phongtrohcm.com quản lý').first()).toBeVisible();
  });
});
