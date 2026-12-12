import { expect, test } from '@playwright/test';

const DETAIL_PATH = '/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01';
const COLLECTION_PATH = '/phong-tro/quan-binh-thanh';

test.describe('smoke: home, collection, detail', () => {
  test('home renders hero and listing cards', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.ok()).toBeTruthy();
    await expect(page.locator('h1')).toContainText('Phòng trọ thật, giá rõ');
    await expect(page.locator('.lcard').first()).toBeVisible();
    const cover = page.locator('.lcard .ph .lcard-cover-link img, .lcard .ph > img').first();
    if (await cover.count()) {
      await expect(cover).toBeVisible();
      expect(await cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
  });

  test('collection lists rooms', async ({ page }) => {
    const response = await page.goto(COLLECTION_PATH);
    expect(response?.ok()).toBeTruthy();
    await expect(page.locator('.lcard').first()).toBeVisible();
  });

  test('detail shows the demo listing and costs stay usable', async ({ page }) => {
    const response = await page.goto(DETAIL_PATH);
    expect(response?.ok()).toBeTruthy();
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.getByText('Rác', { exact: false }).first()).toBeVisible();
  });

  test('managed badge logo stays 14px when present', async ({ page }) => {
    await page.goto(COLLECTION_PATH);
    const logo = page.locator('.badge-managed img, img.badge-logo').first();
    if ((await logo.count()) === 0) {
      test.skip(true, 'No managed badge on this page of the seed.');
      return;
    }
    await expect(logo).toBeVisible();
    const box = await logo.boundingBox();
    expect(box).toBeTruthy();
    expect(box!.width).toBeGreaterThanOrEqual(12);
    expect(box!.width).toBeLessThanOrEqual(16);
    expect(box!.height).toBeGreaterThanOrEqual(12);
    expect(box!.height).toBeLessThanOrEqual(16);
  });

  test('booking sheet opens and closes cleanly', async ({ page }) => {
    await page.goto(DETAIL_PATH, { waitUntil: 'networkidle' });
    const bookBtn = page.locator('[data-book-btn]:visible').first();
    await expect(bookBtn).toBeVisible();
    await bookBtn.click();
    const sheet = page.locator('#booking-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('#booking-sheet-title')).toHaveText('Đặt lịch xem phòng');
    await page.keyboard.press('Escape');
    await expect(page.locator('#booking-root')).toBeHidden();
  });
});
