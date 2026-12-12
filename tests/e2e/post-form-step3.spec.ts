import { expect, test } from '@playwright/test';

async function createSignedInDraftOnStep3(page: import('@playwright/test').Page) {
  const uniqueSuffix = String(Math.floor(100000 + Math.random() * 899999));
  await page.goto(
    `/api/v1/auth/zalo/start?return_to=%2Fchu-nha%2Fdang-tin%3Fnew%3D1&mock=t18_${uniqueSuffix}`
  );
  await page.waitForURL(/\/chu-nha\/dang-tin\/([^/]+)\/1$/);
  const step3Url = page.url().replace(/\/1$/, '/3');
  await page.goto(step3Url);
  await expect(page.getByRole('heading', { name: 'Chi phí hằng tháng' })).toBeVisible();
  return step3Url;
}

test.describe('T18 Post form step 3: costs', () => {
  test('validates missing costs, updates live estimate, toggles modes, autosaves across reload, and advances to step 4', async ({
    page,
  }) => {
    await createSignedInDraftOnStep3(page);

    // Fill rent, deposit, elec, water, parking — leave trash empty
    await page.fill('#post-price-month', '4200000');
    await page.fill('#post-deposit-amount', '4200000');
    await page.fill('#post-elec-price', '3800');
    await page.fill('#post-water-price', '100000');
    await page.selectOption('#post-parking-mode', 'paid');
    await page.fill('#post-parking-price', '100000');

    // Live estimate should match 06b3: 4.700.000đ/tháng
    await expect(page.locator('#post-estimate-value')).toHaveText('4.700.000đ/tháng');

    // Select trash = paid with empty price -> blocked with inline error
    await page.selectOption('#post-trash-mode', 'paid');
    await page.click('#post-step3-next-btn');
    const trashErr = page.locator('[data-error-for="trash_price"]');
    await expect(trashErr).toBeVisible();
    await expect(trashErr).toContainText('Vui lòng nhập phí rác.');
    await expect(page.locator('[data-wrap-for="trash_price"]')).toHaveClass(/error/);

    // Switch electricity mode to Giá nhà nước -> hides elec price input
    await page.click('[data-elec-mode="state"]');
    await expect(page.locator('#post-elec-price-wrap')).toBeHidden();
    await expect(page.locator('#post-elec-state-help')).toBeVisible();
    // Switch back to Theo kWh
    await page.click('[data-elec-mode="per_kwh"]');
    await expect(page.locator('#post-elec-price-wrap')).toBeVisible();

    // Toggle Wifi mode to paid -> shows wifi price input; toggle back to unknown -> hides it
    const wifiModeSelect = page.locator('#post-wifi-mode');
    await expect(wifiModeSelect).toHaveValue('unknown');
    await wifiModeSelect.selectOption('paid');
    await expect(page.locator('#post-wifi-price-wrap')).toBeVisible();
    await wifiModeSelect.selectOption('unknown');
    await expect(page.locator('#post-wifi-price-wrap')).toBeHidden();

    // Add an other fee row
    await page.click('#post-add-other-fee');
    const otherRow = page.locator('.post-other-fee-row').first();
    await otherRow.locator('input').nth(0).fill('Dịch vụ chung');
    await otherRow.locator('input').nth(1).fill('100000');
    await expect(page.locator('#post-estimate-value')).toHaveText('4.800.000đ/tháng');

    // Select trash = free -> error clears
    await page.selectOption('#post-trash-mode', 'free');
    await expect(trashErr).toBeHidden();

    // Wait for autosave
    await expect(page.locator('#post-autosave-status')).toContainText('Đã lưu nháp', {
      timeout: 5000,
    });

    // Reload and verify persisted values
    await page.reload();
    await expect(page.locator('#post-price-month')).toHaveValue('4.200.000');
    await expect(page.locator('#post-trash-mode')).toHaveValue('free');
    await expect(page.locator('#post-estimate-value')).toHaveText('4.800.000đ/tháng');

    // Submit step 3 -> advances to step 4
    await page.click('#post-step3-next-btn');
    await page.waitForURL(/\/chu-nha\/dang-tin\/[^/]+\/4$/);
    await expect(page.getByText('Bước 4/5 · Ảnh')).toBeVisible();
  });
});
