import { expect, test } from '@playwright/test';

async function signInLandlordViaMockZalo(page: import('@playwright/test').Page) {
  const uniqueSuffix = String(Math.floor(100000 + Math.random() * 899999));
  await page.goto(
    `/api/v1/auth/zalo/start?return_to=%2Fchu-nha%2Fdang-tin%3Fnew%3D1&mock=t16_${uniqueSuffix}`
  );
  await page.waitForURL(/\/chu-nha\/dang-tin\/[^/]+\/1$/);
}

test.describe('T16 Post form shell + step 1', () => {
  test('redirects unauthenticated users from /chu-nha/dang-tin to /chu-nha', async ({ page }) => {
    await page.goto('/chu-nha/dang-tin');
    await expect(page).toHaveURL(/\/chu-nha\?return_to=/);
  });

  test('creates draft, validates Vietnamese errors, autosaves across reload, and advances to step 2', async ({
    page,
  }) => {
    await signInLandlordViaMockZalo(page);

    await expect(page.getByRole('heading', { name: 'Đăng phòng' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Phòng của anh chị thế nào?' })).toBeVisible();
    await expect(page.locator('#post-autosave-status')).toContainText('Tự lưu nháp');

    // Submit empty form -> Vietnamese validation errors
    await page.click('#post-next-btn');
    await expect(page.locator('[data-error-for="title"]')).toContainText(
      'Tiêu đề cần ít nhất 10 ký tự.'
    );
    await expect(page.locator('[data-error-for="area_m2"]')).toContainText(
      'Diện tích tối thiểu 5 m².'
    );

    // Fill step 1 fields
    await page.click('[data-room-type="phong-co-gac"]');
    await page.fill('#post-title', 'Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech');
    await expect(page.locator('#post-title-count')).toHaveText('47/70');
    await page.fill('#post-area', '22');
    await page.fill('#post-occupants', '2');
    await page.click('[data-furniture="basic"]');
    await page.click('[data-amenity="may_lanh"]');
    await page.click('[data-amenity="wc_rieng"]');
    await page.fill('#post-desc', 'Giờ giấc tự do, không chung chủ.');
    await page.fill('#post-available-from', '2026-12-05');

    // Wait for autosave to complete
    await expect(page.locator('#post-autosave-status')).toContainText('Đã lưu nháp', {
      timeout: 5000,
    });

    // Reload and verify autosaved values survived
    await page.reload();
    await expect(page.locator('[data-room-type="phong-co-gac"]')).toHaveClass(/\bon\b/);
    await expect(page.locator('#post-title')).toHaveValue(
      'Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech'
    );
    await expect(page.locator('#post-area')).toHaveValue('22');
    await expect(page.locator('#post-occupants')).toHaveValue('2');
    await expect(page.locator('[data-furniture="basic"]')).toHaveClass(/\bon\b/);
    await expect(page.locator('[data-amenity="may_lanh"]')).toHaveClass(/\bon\b/);
    await expect(page.locator('[data-amenity="wc_rieng"]')).toHaveClass(/\bon\b/);
    await expect(page.locator('[data-amenity="gac_lung"]')).toHaveClass(/\bon\b/);
    await expect(page.locator('#post-desc')).toHaveValue('Giờ giấc tự do, không chung chủ.');
    await expect(page.locator('#post-date-display')).toHaveText('05/12/2026');

    // Submit valid step 1 -> navigates to step 2
    await page.click('#post-next-btn');
    await page.waitForURL(/\/chu-nha\/dang-tin\/[^/]+\/2$/);
    await expect(page.getByText('Bước 2/5 · Vị trí')).toBeVisible();
  });
});
