import { expect, test } from '@playwright/test';

test.describe('Round-3 staging UI fixes', () => {
  test('/tranh-lua-coc redirects permanently (301) to /huong-dan/tranh-lua-coc', async ({
    request,
    page,
  }) => {
    const res = await request.get('/tranh-lua-coc', { maxRedirects: 0 });
    expect(res.status()).toBe(301);
    expect(res.headers()['location']).toMatch(/\/huong-dan\/tranh-lua-coc$/);

    await page.goto('/tranh-lua-coc', { waitUntil: 'domcontentloaded' });
    expect(new URL(page.url()).pathname).toBe('/huong-dan/tranh-lua-coc');
    await expect(page.locator('h1')).toBeVisible();
  });

  test('mobile footer and tabbar include env(safe-area-inset-bottom) clearance', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/tai-khoan', { waitUntil: 'domcontentloaded' });

    const hasSafeAreaRules = await page.evaluate(() => {
      const rules: string[] = [];
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of Array.from(sheet.cssRules)) {
            rules.push(rule.cssText);
          }
        } catch {
          // ignore cross-origin stylesheets
        }
      }
      const joined = rules.join('\n');
      return {
        footerHasSafeArea:
          joined.includes('.has-tabbar .footer') && joined.includes('safe-area-inset-bottom'),
        tabbarHasSafeArea:
          joined.includes('.tabbar') && joined.includes('safe-area-inset-bottom'),
      };
    });

    expect(hasSafeAreaRules.footerHasSafeArea).toBe(true);
    expect(hasSafeAreaRules.tabbarHasSafeArea).toBe(true);

    const credit = page.locator('footer .by').first();
    const tabbar = page.locator('nav.tabbar').first();
    await credit.scrollIntoViewIfNeeded();
    const creditBox = await credit.boundingBox();
    const tabbarBox = await tabbar.boundingBox();
    expect(creditBox).not.toBeNull();
    expect(tabbarBox).not.toBeNull();
    expect(tabbarBox!.height).toBeLessThanOrEqual(68);
    expect(tabbarBox!.y - (creditBox!.y + creditBox!.height)).toBeGreaterThanOrEqual(40);
  });

  test('mobile /tai-khoan logout button has >= 16px gap above footer and /phong-tro map pill clears tabbar', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    // Log in via dev session helper if available, or check /tai-khoan
    await page.goto('/tai-khoan', { waitUntil: 'domcontentloaded' });
    const logoutBtn = page.locator('#acct-logout-btn');
    if (await logoutBtn.count()) {
      await logoutBtn.scrollIntoViewIfNeeded();
      const logoutBox = await logoutBtn.boundingBox();
      const footerBox = await page.locator('footer.footer').first().boundingBox();
      expect(logoutBox).not.toBeNull();
      expect(footerBox).not.toBeNull();
      expect(footerBox!.y - (logoutBox!.y + logoutBox!.height)).toBeGreaterThanOrEqual(16);
    }

    await page.goto('/phong-tro', { waitUntil: 'domcontentloaded' });
    const mapPill = page.locator('.m-map-fab-wrap').first();
    const tabbar = page.locator('nav.tabbar').first();
    const mapBox = await mapPill.boundingBox();
    const tabbarBox = await tabbar.boundingBox();
    expect(mapBox).not.toBeNull();
    expect(tabbarBox).not.toBeNull();
    expect(mapBox!.y + mapBox!.height).toBeLessThanOrEqual(tabbarBox!.y);
  });
});
