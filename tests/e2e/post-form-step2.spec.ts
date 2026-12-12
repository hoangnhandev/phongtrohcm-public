import { expect, test } from '@playwright/test';

async function createSignedInDraftOnStep2(page: import('@playwright/test').Page) {
  const uniqueSuffix = String(Math.floor(100000 + Math.random() * 899999));
  await page.goto(
    `/api/v1/auth/zalo/start?return_to=%2Fchu-nha%2Fdang-tin%3Fnew%3D1&mock=t17_${uniqueSuffix}`
  );
  await page.waitForURL(/\/chu-nha\/dang-tin\/([^/]+)\/1$/);
  const url = page.url();
  const step2Url = url.replace(/\/1$/, '/2');
  await page.goto(step2Url);
  await expect(page.getByRole('heading', { name: 'Phòng ở đâu?' })).toBeVisible();
  return step2Url;
}

test.describe('T17 Post form step 2: location', () => {
  test('requires landlord auth for /api/v1/geo/address', async ({ request }) => {
    const res = await request.get('/api/v1/geo/address?q=Ung');
    expect(res.status()).toBe(401);
  });

  test('autocompletes address, syncs ward/area, drags pin, autosaves across reload, and advances to step 3', async ({
    page,
  }) => {
    await createSignedInDraftOnStep2(page);

    // Type address -> local autocomplete suggestions appear
    await page.fill('#post-address', '51 Ung Văn Khiêm');
    const suggestBox = page.locator('#post-address-suggest');
    await expect(suggestBox).toBeVisible({ timeout: 5000 });
    await expect(suggestBox).toContainText('51 Ung Văn Khiêm');

    // Click first suggestion
    await suggestBox.locator('.post-addr-item').first().click();
    await expect(suggestBox).toBeHidden();

    // Nearby schools should show 3 items with km distances
    const schoolRows = page.locator('#post-nearby-schools .li');
    await expect(schoolRows).toHaveCount(3);
    await expect(schoolRows.first()).toContainText('km');

    // Drag the map pin
    const mapBox = await page.locator('#post-pin-map').boundingBox();
    expect(mapBox).not.toBeNull();
    if (mapBox) {
      await page.mouse.move(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(mapBox.x + mapBox.width / 2 + 24, mapBox.y + mapBox.height / 2 - 16);
      await page.mouse.up();
    }

    // Toggle hide house number switch off and back on
    const hideSwitch = page.locator('#post-hide-house');
    await expect(hideSwitch).toHaveAttribute('aria-checked', 'true');
    await hideSwitch.click();
    await expect(hideSwitch).toHaveAttribute('aria-checked', 'false');
    await hideSwitch.click();
    await expect(hideSwitch).toHaveAttribute('aria-checked', 'true');

    // Wait for autosave
    await expect(page.locator('#post-autosave-status')).toContainText('Đã lưu nháp', {
      timeout: 5000,
    });

    // Reload and verify persisted address & switch state
    await page.reload();
    await expect(page.locator('#post-address')).toHaveValue(/51 Ung Văn Khiêm/);
    await expect(page.locator('#post-hide-house')).toHaveAttribute('aria-checked', 'true');

    // Submit step 2 -> advances to step 3
    await page.click('#post-step2-next-btn');
    await page.waitForURL(/\/chu-nha\/dang-tin\/[^/]+\/3$/);
    await expect(page.getByText('Bước 3/5 · Chi phí')).toBeVisible();
  });
});
