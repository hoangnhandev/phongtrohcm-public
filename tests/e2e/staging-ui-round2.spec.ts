import { expect, test } from '@playwright/test';

async function getFirstListingHref(page: import('@playwright/test').Page): Promise<string> {
  await page.goto('/phong-tro');
  const firstLink = page.locator('a[href^="/phong/"]').first();
  await expect(firstLink).toBeVisible();
  const href = await firstLink.getAttribute('href');
  expect(href).toBeTruthy();
  return href!;
}

test.describe('Round-2 UI fixes: .sheet modals visibility & centering', () => {
  for (const vp of [
    { name: 'desktop-1920', width: 1920, height: 1080 },
    { name: 'mobile-390', width: 390, height: 844 },
  ]) {
    test(`#booking-sheet, #badge-info-sheet, #report-sheet, #collection-filter-sheet are visible at opacity 1 (${vp.name})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      const listingHref = await getFirstListingHref(page);

      // 1. Collection filter sheet on /phong-tro
      const filterTrigger = page.locator('[aria-controls="collection-filter-sheet"]').first();
      if (await filterTrigger.isVisible()) {
        await filterTrigger.click();
        const filterSheet = page.locator('#collection-filter-sheet');
        await expect(filterSheet).toBeVisible();
        const filterOpacity = await filterSheet.evaluate((el) => getComputedStyle(el).opacity);
        expect(filterOpacity).toBe('1');
        const filterBox = await filterSheet.boundingBox();
        expect(filterBox).not.toBeNull();
        expect(filterBox!.width).toBeGreaterThan(200);
        expect(filterBox!.height).toBeGreaterThan(200);
        if (vp.width >= 1024) {
          expect(Math.abs(filterBox!.x + filterBox!.width / 2 - vp.width / 2)).toBeLessThanOrEqual(
            2
          );
        }
        await page.keyboard.press('Escape');
      }

      // 2. Listing detail modals on /phong/[slug]
      await page.goto(listingHref);

      // Booking sheet
      const bookingBtn = page.getByRole('button', { name: /Đặt lịch xem/i }).first();
      await expect(bookingBtn).toBeVisible();
      await bookingBtn.click();
      const bookingSheet = page.locator('#booking-sheet');
      await expect(bookingSheet).toBeVisible();
      const bookingOpacity = await bookingSheet.evaluate((el) => getComputedStyle(el).opacity);
      expect(bookingOpacity).toBe('1');
      const bookingBox = await bookingSheet.boundingBox();
      expect(bookingBox).not.toBeNull();
      expect(bookingBox!.width).toBeGreaterThan(250);
      expect(bookingBox!.height).toBeGreaterThan(200);
      if (vp.width >= 1024) {
        expect(Math.abs(bookingBox!.x + bookingBox!.width / 2 - vp.width / 2)).toBeLessThanOrEqual(
          2
        );
      }
      await page.keyboard.press('Escape');

      // Badge info sheet (if listing has managed badge)
      const badgeBtn = page.locator('[aria-controls="badge-info-sheet"]').first();
      if (await badgeBtn.isVisible()) {
        await badgeBtn.click();
        const badgeSheet = page.locator('#badge-info-sheet');
        await expect(badgeSheet).toBeVisible();
        const badgeOpacity = await badgeSheet.evaluate((el) => getComputedStyle(el).opacity);
        expect(badgeOpacity).toBe('1');
        const badgeBox = await badgeSheet.boundingBox();
        expect(badgeBox).not.toBeNull();
        expect(badgeBox!.width).toBeGreaterThan(200);
        if (vp.width >= 1024) {
          expect(Math.abs(badgeBox!.x + badgeBox!.width / 2 - vp.width / 2)).toBeLessThanOrEqual(2);
        }
        await page.keyboard.press('Escape');
      }

      // Report sheet
      const reportBtn = page.locator('[aria-controls="report-sheet"]').first();
      if (await reportBtn.isVisible()) {
        await reportBtn.click();
        const reportSheet = page.locator('#report-sheet');
        await expect(reportSheet).toBeVisible();
        const reportOpacity = await reportSheet.evaluate((el) => getComputedStyle(el).opacity);
        expect(reportOpacity).toBe('1');
        const reportBox = await reportSheet.boundingBox();
        expect(reportBox).not.toBeNull();
        expect(reportBox!.width).toBeGreaterThan(200);
        if (vp.width >= 1024) {
          expect(Math.abs(reportBox!.x + reportBox!.width / 2 - vp.width / 2)).toBeLessThanOrEqual(
            2
          );
        }
        await page.keyboard.press('Escape');
      }
    });
  }
});

test.describe('Round-2 UI fixes: mobile footer clearance & desktop sticky footer', () => {
  test('mobile 390x844 footer HOANGNHAN credit sits above fixed bottom nav on /tai-khoan', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/tai-khoan');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

    const credit = page.locator('footer .by').first();
    const tabbar = page.locator('nav.tabbar[aria-label="Điều hướng chính"]');
    await expect(credit).toBeVisible();
    await expect(tabbar).toBeVisible();

    const creditBox = await credit.boundingBox();
    const tabbarBox = await tabbar.boundingBox();
    expect(creditBox).not.toBeNull();
    expect(tabbarBox).not.toBeNull();
    expect(creditBox!.y + creditBox!.height).toBeLessThanOrEqual(tabbarBox!.y + 2);
  });

  test('desktop 1920x1080 /yeu-thich footer sticks to bottom with no pale gap below', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/yeu-thich');

    const footer = page.locator('footer.footer').first();
    await expect(footer).toBeVisible();
    const box = await footer.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeGreaterThanOrEqual(1078);
  });
});
