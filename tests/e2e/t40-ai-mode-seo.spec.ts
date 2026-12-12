import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const VIEWPORTS = [
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'desktop-1280', width: 1280, height: 800 },
];

test.describe('T40 AI Mode SEO', () => {
  for (const vp of VIEWPORTS) {
    test(`district hub renders price insights, answer-first copy, FAQ, and valid JSON-LD (${vp.name})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/phong-tro/binh-tan');

      await expect(page.getByTestId('answer-first-copy')).toBeVisible();
      await expect(page.getByTestId('price-insights-block')).toBeVisible();
      await expect(page.getByTestId('faq-section')).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);

      const jsonLdTexts = await page
        .locator('script[type="application/ld+json"]')
        .allTextContents();
      expect(jsonLdTexts.length).toBeGreaterThan(0);
      for (const raw of jsonLdTexts) {
        expect(() => JSON.parse(raw)).not.toThrow();
      }
      const parsed = jsonLdTexts.map((raw) => JSON.parse(raw) as { '@type'?: string });
      expect(parsed.some((p) => p['@type'] === 'FAQPage')).toBe(true);
    });

    test(`/phong-tro has no horizontal overflow (${vp.name})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/phong-tro');
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);
    });
  }

  test('school page renders answer-first copy and FAQ', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/phong-tro/gan-dai-hoc-bach-khoa-tphcm');
    await expect(page.getByTestId('answer-first-copy')).toBeVisible();
    await expect(page.getByTestId('faq-section')).toBeVisible();
  });

  test('district hub passes axe accessibility check', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/phong-tro/binh-tan');
    const results = await new AxeBuilder({ page })
      .exclude('.leaflet-control-attribution')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});
