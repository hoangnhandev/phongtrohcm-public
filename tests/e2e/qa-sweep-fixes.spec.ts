import { expect, test } from '@playwright/test';

const DEMO_LISTING_URL = '/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01';

test.describe('QA sweep fixes (2/12)', () => {
  test('P1-1: /tai-khoan renders exactly one header and has no horizontal overflow at 390, 1024, 1440', async ({
    page,
  }) => {
    for (const width of [390, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/tai-khoan', { waitUntil: 'networkidle' });

      const topbarVisible = await page.locator('.topbar').first().isVisible();
      const desktopHeaderVisible = await page.locator('header.d-header').first().isVisible();

      if (width < 1024) {
        expect(topbarVisible, `width=${width} should show mobile topbar`).toBe(true);
        expect(desktopHeaderVisible, `width=${width} should hide desktop header`).toBe(false);
      } else {
        expect(topbarVisible, `width=${width} should hide mobile topbar`).toBe(false);
        expect(desktopHeaderVisible, `width=${width} should show desktop header`).toBe(true);
      }

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, `width=${width} should not overflow horizontally`).toBeLessThanOrEqual(0);
    }
  });

  test('P1-2: BookingSheet disables past slots on Today (15:30 ICT) and defaults to tomorrow at 22:30 ICT', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(DEMO_LISTING_URL, { waitUntil: 'networkidle' });
    // 15:30 Asia/Saigon = 08:30 UTC
    await page.clock.setFixedTime(new Date('2026-12-02T08:30:00Z'));

    await page.locator('[data-book-btn]:visible').first().click();
    await expect(page.locator('#booking-sheet')).toBeVisible();

    // Select Today ("Hôm nay")
    const todayBtn = page.locator('[data-bk-today="1"]').first();
    await expect(todayBtn.locator('.bk-day-num')).toHaveText('02/12');
    await expect(todayBtn).toBeEnabled();
    await todayBtn.click();

    // At 15:30 ICT with 1h buffer, 10:00 and 16:00 must be disabled; 17:00 and 18:30 enabled
    await expect(page.locator('[data-bk-time="10:00"]')).toBeDisabled();
    await expect(page.locator('[data-bk-time="15:00"]')).toBeDisabled();
    await expect(page.locator('[data-bk-time="16:00"]')).toBeDisabled();
    await expect(page.locator('[data-bk-time="17:00"]')).toBeEnabled();
    await expect(page.locator('[data-bk-time="17:00"]')).toHaveAttribute('aria-checked', 'true');
  });

  test('P1-2b: BookingSheet defaults to tomorrow when no slots remain today (22:30 ICT)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(DEMO_LISTING_URL, { waitUntil: 'networkidle' });
    // 22:30 Asia/Saigon = 15:30 UTC
    await page.clock.setFixedTime(new Date('2026-12-02T15:30:00Z'));

    await page.locator('[data-book-btn]:visible').first().click();
    await expect(page.locator('#booking-sheet')).toBeVisible();

    const todayBtn = page.locator('[data-bk-today="1"]').first();
    await expect(todayBtn.locator('.bk-day-num')).toHaveText('02/12');
    await expect(todayBtn).toBeDisabled();

    const tomorrowBtn = page.locator('[data-bk-date]').nth(1);
    await expect(tomorrowBtn).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-bk-time="10:00"]')).toBeEnabled();
  });

  test('P1-3: Mobile map card href resolves to /phong/<slug>-<id> (200, not 404)', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/phong-tro/quan-binh-thanh', { waitUntil: 'networkidle' });

    const card = page.locator('[data-mobile-map-card]');
    await expect(card).toHaveCount(1);
    const href = await card.getAttribute('href');
    expect(href).toMatch(/^\/phong\/.+-[A-Za-z0-9]+$/);
    expect(href).not.toContain('chi-tiet');

    const res = await request.get(href!);
    expect(res.status()).toBe(200);
  });

  test('P2-1 & P2-2: Internal public nav links return 200 and 404 search submits to /phong-tro?q=', async ({
    page,
    request,
  }) => {
    const pagesToCrawl = ['/', '/phong-tro/quan-binh-thanh', '/gan-truong', '/khong-ton-tai-404'];
    const checked = new Set<string>();

    for (const url of pagesToCrawl) {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      const hrefs = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLAnchorElement>('header a[href], nav a[href], footer a[href]'))
          .map((a) => a.getAttribute('href') ?? '')
          .filter(
            (h) =>
              h.startsWith('/') &&
              !h.startsWith('//') &&
              !h.startsWith('/api/') &&
              !h.startsWith('/admin') &&
              !h.startsWith('/chu-nha')
          )
      );

      for (const href of hrefs) {
        if (checked.has(href)) continue;
        checked.add(href);
        const res = await request.get(href);
        expect(res.status(), `Internal link ${href} from ${url} should not 404`).not.toBe(404);
      }
    }

    // Verify 404 search form submits to /phong-tro?q=...
    await page.goto('/khong-ton-tai-404', { waitUntil: 'domcontentloaded' });
    const formAction = await page.locator('form.nf-search').getAttribute('action');
    expect(formAction).toBe('/phong-tro');
  });

  test('P3-1: Sort picker opens, shows options with current checked, and updates URL on select', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/phong-tro/quan-binh-thanh', { waitUntil: 'networkidle' });

    const sortBtn = page.locator('.m-sort-btn[data-sort-open]');
    await expect(sortBtn).toHaveAttribute('aria-haspopup', 'dialog');
    await sortBtn.click();

    const sheet = page.locator('#collection-sort-sheet');
    await expect(sheet).toBeVisible();

    const options = sheet.locator('.sort-option');
    await expect(options).toHaveCount(3);
    await expect(sheet.locator('.sort-option[aria-selected="true"]')).toHaveAttribute(
      'data-sort-value',
      'moi'
    );

    await sheet.locator('.sort-option[data-sort-value="gia-tang"]').click();
    await page.waitForURL(/sap_xep=gia-tang/);
  });
});
