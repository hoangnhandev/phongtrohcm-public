import { expect, test } from '@playwright/test';

const DEMO01_PATH = '/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01';

test.describe('T10 — Listing detail (03) & collection desktop footer', () => {
  test('DEMO01 renders H1, 5 costs, live estimate stepper, managed hotline, and redacts private data', async ({
    page,
    request,
  }) => {
    // 1. Response-grep test: exact lat/lng and self-landlord demo phone must NOT appear
    const res = await request.get(DEMO01_PATH);
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('10.7998');
    expect(html).not.toContain('106.7176');
    expect(html).not.toContain('+84900000001');
    expect(html).toContain('0976 701 703');
    expect(html).toContain('tel:+84976701703');

    await page.goto(DEMO01_PATH, { waitUntil: 'networkidle' });

    // Strictly ONE H1
    const h1 = page.locator('h1');
    await expect(h1).toHaveCount(1);
    await expect(h1).toContainText('Phòng gác lửng 22 m²');

    // 5 costs visible
    await expect(page.getByText('Chi phí hằng tháng')).toBeVisible();
    await expect(page.getByText('Tiền phòng')).toBeVisible();
    await expect(page.getByText('3.800đ/kWh', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('100.000đ').first()).toBeVisible();

    // Estimate updates live when occupants stepper is clicked
    const totalLocator = page.locator('[data-estimate-total]:visible').first();
    const initialTotal = (await totalLocator.textContent())?.trim();
    expect(initialTotal).toBe('4.724.000đ');

    await page.locator('[data-occ-inc]:visible').first().click();
    await expect(totalLocator).toHaveText('5.228.000đ');

    // Badge sheet opens and closes with Esc
    await page.locator('[data-badge-open="managed"]').click();
    const badgeSheet = page.locator('#badge-info-sheet');
    await expect(badgeSheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(badgeSheet).toBeHidden();

    // Report sheet opens and closes with Esc
    await page.locator('[data-report-open]:visible').first().click();
    const reportSheet = page.locator('#report-sheet');
    await expect(reportSheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(reportSheet).toBeHidden();

    // Viewport-specific checks
    const vp = page.viewportSize();
    if (vp && vp.width <= 430) {
      // Mobile sticky actionbar visible and unclipped
      const actionbar = page.locator('.m-actionbar');
      await expect(actionbar).toBeVisible();
      const box = await actionbar.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(vp.width - 2);
      const bookBtn = actionbar.getByRole('button', { name: /Đặt lịch xem/ });
      await expect(bookBtn).toBeVisible();

      // All 5 monthly cost rows (ending with Rác) must sit above the sticky actionbar
      const lastCostRow = page.locator('[data-cost-row="trash"]');
      await expect(lastCostRow).toBeVisible();
      const lastCostBox = await lastCostRow.boundingBox();
      expect(lastCostBox).not.toBeNull();
      expect(lastCostBox!.y + lastCostBox!.height).toBeLessThan(box!.y);
    } else if (vp && vp.width >= 1024) {
      // Desktop sticky aside visible and unclipped
      const aside = page.locator('.d-aside');
      await expect(aside).toBeVisible();
      await expect(aside.getByRole('button', { name: /Đặt lịch xem miễn phí/ })).toBeVisible();
    }
  });

  test('Collection desktop footer is full-width below the split and map pane does not overlap', async ({
    page,
  }) => {
    const vp = page.viewportSize();
    test.skip(!vp || vp.width < 1024, 'Desktop-only collection footer geometry check');

    await page.goto('/phong-tro/quan-binh-thanh', { waitUntil: 'networkidle' });

    const footerBox = await page.locator('.site-footer').boundingBox();
    const mapBox = await page.locator('.d-map-pane').boundingBox();

    expect(footerBox).not.toBeNull();
    expect(mapBox).not.toBeNull();
    expect(footerBox!.x).toBe(0);
    expect(Math.round(footerBox!.width)).toBe(vp!.width);
    expect(mapBox!.y + mapBox!.height).toBeLessThanOrEqual(footerBox!.y + 1);
  });

  test('Photo lightbox opens, navigates with prev/next buttons and arrow keys, and closes', async ({
    page,
  }) => {
    await page.goto(DEMO01_PATH, { waitUntil: 'networkidle' });

    await page.locator('[data-gallery-open]:visible').first().click();

    const galleryDialog = page.locator('#gallery-dialog');
    await expect(galleryDialog).toBeVisible();

    const lbCounter = page.locator('[data-lb-counter]');
    const lbImg = page.locator('[data-lb-img]');
    await expect(lbCounter).toHaveText(/^1 \/ \d+$/);
    const total = Number(((await lbCounter.textContent()) ?? '1 / 1').split('/')[1]?.trim() ?? '1');
    const firstSrc = await lbImg.getAttribute('src');

    if (total > 1) {
      // Click next (>)
      await page.locator('[data-lb-next]').click();
      await expect(lbCounter).toHaveText(`2 / ${total}`);
      const secondSrc = await lbImg.getAttribute('src');
      expect(secondSrc).not.toBe(firstSrc);

      // Click prev (<)
      await page.locator('[data-lb-prev]').click();
      await expect(lbCounter).toHaveText(`1 / ${total}`);
      await expect(lbImg).toHaveAttribute('src', firstSrc!);

      // Keyboard ArrowRight / ArrowLeft
      await page.keyboard.press('ArrowRight');
      await expect(lbCounter).toHaveText(`2 / ${total}`);
      await page.keyboard.press('ArrowLeft');
      await expect(lbCounter).toHaveText(`1 / ${total}`);
    }

    // Close lightbox
    await page.locator('.lb-close').click();
    await expect(galleryDialog).toBeHidden();
  });

  test('Mobile (390x844) taps gallery image to open lightbox, navigates with < / >, and closes', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(DEMO01_PATH, { waitUntil: 'networkidle' });

    await page.locator('[data-gallery-main-img]').click();

    const galleryDialog = page.locator('#gallery-dialog');
    await expect(galleryDialog).toBeVisible();

    const lbImgBox = await page.locator('[data-lb-img]').boundingBox();
    expect(lbImgBox).not.toBeNull();
    expect(lbImgBox!.width).toBeGreaterThanOrEqual(388);
    expect(lbImgBox!.x).toBeLessThanOrEqual(1);

    const lbCounter = page.locator('[data-lb-counter]');
    await expect(lbCounter).toHaveText(/^1 \/ \d+$/);
    const total = Number(((await lbCounter.textContent()) ?? '1 / 1').split('/')[1]?.trim() ?? '1');

    if (total > 1) {
      await page.locator('[data-lb-next]').click();
      await expect(lbCounter).toHaveText(`2 / ${total}`);

      await page.locator('[data-lb-prev]').click();
      await expect(lbCounter).toHaveText(`1 / ${total}`);
    }

    await page.locator('.lb-close').click();
    await expect(galleryDialog).toBeHidden();
  });
});
