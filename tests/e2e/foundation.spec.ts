import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

test.describe('T01–T04 foundation', () => {
  test('GET /api/v1/health returns ok', async ({ request }) => {
    const res = await request.get('/api/v1/health');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.service).toBe('phongtrohcm-api');
  });

  test('GET / renders home page', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toContainText('Phòng trọ thật, giá rõ');
  });

  test('GET /dev/ui passes axe, 44px tap targets, and captures screenshots', async ({ page }) => {
    mkdirSync('evidence/T00', { recursive: true });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dev/ui');
    await expect(page.locator('h1')).toContainText('UI Gallery');
    await expect(page.locator('footer')).toContainText('một sản phẩm của HOANGNHAN');

    const axeResults = await new AxeBuilder({ page }).analyze();
    const seriousOrCritical = axeResults.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical'
    );
    expect(seriousOrCritical).toEqual([]);

    const buttons = page.locator('.btn, .chip, .tab, .iconbtn');
    const count = await buttons.count();
    for (let i = 0; i < count; i++) {
      const box = await buttons.nth(i).boundingBox();
      if (box) {
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    }

    await page.screenshot({ path: 'evidence/T00/dev-ui-390.png', fullPage: true });

    // Open bottom sheet and verify CTA is fully visible above tab bar and >= 44px
    await page.click('[data-sheet-open="demo-sheet"]');
    const cta = page.locator('#demo-sheet-backdrop [data-sheet-close="demo-sheet"].btn');
    await expect(cta).toBeVisible();
    const ctaBox = await cta.boundingBox();
    expect(ctaBox).not.toBeNull();
    if (ctaBox) {
      expect(ctaBox.height).toBeGreaterThanOrEqual(44);
      expect(ctaBox.y + ctaBox.height).toBeLessThanOrEqual(844);
    }
    await cta.click();
    await expect(page.locator('#demo-sheet-backdrop')).not.toHaveClass(/open/);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: 'evidence/T00/dev-ui-1440.png', fullPage: true });
  });
});
