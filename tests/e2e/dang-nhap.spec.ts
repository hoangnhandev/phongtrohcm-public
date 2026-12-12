import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('T39: /dang-nhap & Zalo OAuth error handling', () => {
  test('renders /dang-nhap with Zalo button and preserves return_to through mock login', async ({
    page,
  }) => {
    await page.goto('/dang-nhap?return_to=%2Fyeu-thich');

    const zaloBtn = page.locator('#auth-zalo-btn');
    await expect(zaloBtn).toBeVisible();
    await expect(zaloBtn).toContainText('Tiếp tục với Zalo');

    // Click the Zalo button (mock mode in non-prod) and verify it lands on /yeu-thich
    await zaloBtn.click();
    await expect(page).toHaveURL(/\/yeu-thich$/);

    // Logged-in visit to /dang-nhap redirects
    await page.goto('/dang-nhap');
    await expect(page).toHaveURL(/\/tai-khoan$/);
  });

  test('shows friendly alert and retry button for ?error=zalo_code_invalid', async ({ page }) => {
    await page.goto('/dang-nhap?error=zalo_code_invalid&return_to=%2Fyeu-thich');

    const alert = page.locator('[role="alert"]');
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('Phiên đăng nhập Zalo đã hết hạn hoặc bị gián đoạn');

    const retryBtn = alert.locator('a.auth-retry-btn');
    await expect(retryBtn).toBeVisible();
    await expect(retryBtn).toHaveAttribute('href', /return_to=%2Fyeu-thich/);
  });

  test('callback with bad state in browser redirects to /dang-nhap with alert', async ({ page }) => {
    await page.goto('/api/v1/auth/zalo/callback?code=bad_code&state=bad_state');
    await expect(page).toHaveURL(/\/dang-nhap\?error=zalo_state_invalid/);

    const alert = page.locator('[role="alert"]');
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('Phiên đăng nhập Zalo đã hết hạn hoặc bị gián đoạn');
  });

  test('has no horizontal overflow at 390 and 1280 and passes axe a11y', async ({ page }) => {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/dang-nhap');

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow).toBe(false);

      if (width === 1280) {
        const cardBox = await page.locator('.auth-card').boundingBox();
        expect(cardBox).not.toBeNull();
        expect(cardBox!.width).toBeLessThanOrEqual(480);
        // Horizontally centered within 1280px viewport
        const leftGap = cardBox!.x;
        const rightGap = 1280 - (cardBox!.x + cardBox!.width);
        expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(2);
      }

      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations).toEqual([]);

      await page.screenshot({ path: `evidence/T39/dang-nhap-${width}-normal.png`, fullPage: true });

      await page.goto('/dang-nhap?error=zalo_code_invalid&return_to=%2Fyeu-thich');
      await page.screenshot({ path: `evidence/T39/dang-nhap-${width}-error.png`, fullPage: true });
    }
  });
});
