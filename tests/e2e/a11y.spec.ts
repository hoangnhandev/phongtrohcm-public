import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mintEmulatorIdToken } from '../../src/server/auth';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function signInAsAdmin(page: Page) {
  const idToken = await mintEmulatorIdToken('+84976701703');
  const res = await page.request.post('/api/v1/auth/session', {
    data: { idToken, mode: 'login' },
  });
  expect(res.status()).toBe(200);
}

async function signInAsLandlord(page: Page) {
  const uniqueSuffix = String(Math.floor(100000 + Math.random() * 899999));
  await page.goto(
    `/api/v1/auth/zalo/start?return_to=%2Fchu-nha%2Fdang-tin%3Fnew%3D1&mock=t30_${uniqueSuffix}`
  );
  await page.waitForURL(/\/chu-nha\/dang-tin\/[^/]+\/1$/);
  const match = page.url().match(/\/chu-nha\/dang-tin\/([^/]+)\/1$/);
  expect(match).not.toBeNull();
  return match![1];
}

async function expectNoSeriousAxeViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const seriousOrCritical = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical'
  );
  if (seriousOrCritical.length > 0) {
    const summary = seriousOrCritical
      .map(
        (v) =>
          `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} nodes: ${v.nodes
            .slice(0, 3)
            .map((n) => n.target.join(' '))
            .join(', ')})`
      )
      .join('\n');
    expect(seriousOrCritical, `Axe serious/critical violations on ${label}:\n${summary}`).toEqual(
      []
    );
  }
}

test.describe('T30 — Accessibility (WCAG 2.2 AA)', () => {
  test('axe 0 serious/critical on all public page types (390px mobile)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const publicRoutes = [
      '/',
      '/phong-tro/quan-binh-thanh',
      '/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01',
      '/nha-tro/minh-trung-royalhomesg',
      '/yeu-thich',
      '/ky-gui',
      '/huong-dan/tranh-lua-coc',
      '/chu-nha',
      '/dat-lich/thanh-cong',
    ];

    for (const route of publicRoutes) {
      await page.goto(route, { waitUntil: 'networkidle' });
      await expectNoSeriousAxeViolations(page, `public mobile ${route}`);
    }
  });

  test('axe 0 serious/critical on key public pages (1440px desktop)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const desktopRoutes = [
      '/',
      '/phong-tro/quan-binh-thanh',
      '/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01',
      '/nha-tro/minh-trung-royalhomesg',
    ];

    for (const route of desktopRoutes) {
      await page.goto(route, { waitUntil: 'networkidle' });
      await expectNoSeriousAxeViolations(page, `public desktop ${route}`);
    }
  });

  test('axe 0 serious/critical on landlord post form, my listings, and account', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const draftId = await signInAsLandlord(page);

    const landlordRoutes = [
      `/chu-nha/dang-tin/${draftId}/1`,
      `/chu-nha/dang-tin/${draftId}/2`,
      `/chu-nha/dang-tin/${draftId}/3`,
      `/chu-nha/dang-tin/${draftId}/4`,
      `/chu-nha/dang-tin/${draftId}/5`,
      '/chu-nha/phong',
      '/tai-khoan',
    ];

    for (const route of landlordRoutes) {
      await page.goto(route, { waitUntil: 'networkidle' });
      await expectNoSeriousAxeViolations(page, `landlord ${route}`);
    }
  });

  test('axe 0 serious/critical on admin pages (1440px desktop)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsAdmin(page);

    const adminRoutes = [
      '/admin/duyet',
      '/admin/doi-tac',
      '/admin/crm',
      '/admin/dang-cheo',
      '/admin/bao-cao',
      '/admin/cai-dat',
      '/admin/so-lieu',
    ];

    for (const route of adminRoutes) {
      await page.goto(route, { waitUntil: 'networkidle' });
      await expectNoSeriousAxeViolations(page, `admin ${route}`);
    }
  });

  test('keyboard path & focus management: booking sheet open, trap, Esc return, and submit', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01', {
      waitUntil: 'networkidle',
    });

    const trigger = page.locator('.actionbar [data-book-btn]');
    await trigger.focus();
    await page.keyboard.press('Enter');

    const sheet = page.locator('#booking-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('role', 'dialog');
    await expect(sheet).toHaveAttribute('aria-modal', 'true');

    // Focus should be inside the sheet
    const focusInside = await page.evaluate(() => {
      const dialog = document.getElementById('booking-sheet');
      return Boolean(dialog && dialog.contains(document.activeElement));
    });
    expect(focusInside).toBe(true);

    // Focus trap: Shift+Tab from first focusable stays inside dialog
    await page.keyboard.press('Shift+Tab');
    const stillInsideAfterShiftTab = await page.evaluate(() => {
      const dialog = document.getElementById('booking-sheet');
      return Boolean(dialog && dialog.contains(document.activeElement));
    });
    expect(stillInsideAfterShiftTab).toBe(true);

    // Esc closes and returns focus to trigger
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    const returnedToTrigger = await page.evaluate(() => {
      return document.activeElement?.hasAttribute('data-book-btn') ?? false;
    });
    expect(returnedToTrigger).toBe(true);

    // Re-open with keyboard and complete booking via keyboard
    await page.keyboard.press('Enter');
    await expect(sheet).toBeVisible();
    await sheet.locator('[data-bk-name]').focus();
    await page.keyboard.type('Minh Anh');
    await sheet.locator('[data-bk-phone]').focus();
    await page.keyboard.type('0901234567');
    await sheet.locator('[data-bk-submit]').focus();
    await page.keyboard.press('Enter');

    await expect(page.locator('#booking-success-sheet')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#booking-success-sheet')).toContainText('0976 701 703');
  });

  test('keyboard path & focus management: collection filter sheet', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/phong-tro/quan-binh-thanh', { waitUntil: 'networkidle' });

    const filterBtn = page.locator('[aria-controls="collection-filter-sheet"]').first();
    await filterBtn.focus();
    await page.keyboard.press('Enter');

    const sheet = page.locator('#collection-filter-sheet');
    await expect(sheet).toBeVisible();

    const focusInside = await page.evaluate(() => {
      const dialog = document.getElementById('collection-filter-sheet');
      return Boolean(dialog && dialog.contains(document.activeElement));
    });
    expect(focusInside).toBe(true);

    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test('keyboard path: post form step 1 and admin moderation queue', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsLandlord(page);

    // Fill step 1 using keyboard
    await page.locator('#post-title').focus();
    await page.keyboard.type('Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech');
    await page.locator('#post-area').focus();
    await page.keyboard.type('22');
    await page.locator('#post-next-btn').focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/chu-nha\/dang-tin\/[^/]+\/2$/);

    // Admin keyboard navigation on /admin/duyet
    await signInAsAdmin(page);
    await page.goto('/admin/duyet', { waitUntil: 'networkidle' });
    const firstTab = page.locator('.adm-tab, [role="tab"], .adm-nav a').first();
    await firstTab.focus();
    await page.keyboard.press('Tab');
    const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? '');
    expect(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']).toContain(activeTag);
  });

  test('prefers-reduced-motion disables transitions and animations', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'networkidle' });

    const durations = await page.evaluate(() => {
      const el = document.querySelector('.btn, a, button') ?? document.body;
      const cs = getComputedStyle(el);
      return {
        transitionDuration: cs.transitionDuration,
        animationDuration: cs.animationDuration,
      };
    });
    expect(durations.transitionDuration).toBe('0s');
    expect(durations.animationDuration).toBe('0s');
  });

  test('200% zoom at 390px has no horizontal overflow on key public pages', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const routes = [
      '/',
      '/phong-tro/quan-binh-thanh',
      '/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01',
    ];

    for (const route of routes) {
      await page.goto(route, { waitUntil: 'networkidle' });
      // Simulate 200% text zoom (WCAG 1.4.4 Resize Text)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow at 200% text zoom on ${route}: ${overflow.scrollWidth} > ${overflow.clientWidth}`
      ).toBeLessThanOrEqual(overflow.clientWidth + 2);
    }
  });
});
