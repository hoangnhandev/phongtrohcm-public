import { expect, test } from '@playwright/test';

const DESKTOP_VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

for (const vp of DESKTOP_VIEWPORTS) {
  test.describe(`Header-body alignment (${vp.width}x${vp.height})`, () => {
    test.use({ viewport: vp });

    test('home page header and main container left edges align', async ({ page }) => {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      const headerLeft = await page.locator('.d-header .in').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.left + parseFloat(getComputedStyle(el).paddingLeft || '0');
      });
      const bodyLeft = await page.locator('main .container').first().evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.left + parseFloat(getComputedStyle(el).paddingLeft || '0');
      });
      expect(Math.abs(headerLeft - bodyLeft)).toBeLessThanOrEqual(2);
    });

    for (const path of ['/phong-tro', '/phong-tro?view=map']) {
      test(`${path} header, title band, and list pane left edges align`, async ({ page }) => {
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        const headerLeft = await page.locator('.d-header .in').evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.left + parseFloat(getComputedStyle(el).paddingLeft || '0');
        });
        const titleLeft = await page.locator('.col-title-inner').evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.left + parseFloat(getComputedStyle(el).paddingLeft || '0');
        });
        const listLeft = await page.locator('.col-list-pane').evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.left + parseFloat(getComputedStyle(el).paddingLeft || '0');
        });
        expect(Math.abs(headerLeft - titleLeft)).toBeLessThanOrEqual(2);
        expect(Math.abs(headerLeft - listLeft)).toBeLessThanOrEqual(2);
      });
    }
  });
}

test.describe('Header-body alignment (390x844 mobile)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('/phong-tro mobile header and body align', async ({ page }) => {
    await page.goto('/phong-tro', { waitUntil: 'domcontentloaded' });
    const headerLeft = await page.locator('header >> visible=true').first().evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.left + parseFloat(getComputedStyle(el).paddingLeft || '0');
    });
    const titleLeft = await page.locator('.col-title-band').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.left + parseFloat(getComputedStyle(el).paddingLeft || '0');
    });
    expect(Math.abs(headerLeft - titleLeft)).toBeLessThanOrEqual(2);
  });
});
