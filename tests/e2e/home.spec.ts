import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

test.describe('T07 01-home page', () => {
  test('Mobile 390: hero, segmented control, search submit, chips, listings, trust, tabbar, footer & screenshot', async ({
    page,
  }) => {
    mkdirSync('evidence/T07', { recursive: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    // Hero copy
    await expect(page.locator('h1')).toContainText('Phòng trọ thật, giá rõ');
    await expect(
      page.getByText('Tin được kiểm tra trước khi hiện. Mọi chi phí ghi rõ từ đầu, toàn TP.HCM.')
    ).toBeVisible();

    // Segmented control switches placeholder
    const mobileForm = page.locator('[data-home-search="mobile"]');
    const queryInput = mobileForm.locator('input[name="q"]');
    await expect(queryInput).toHaveAttribute('placeholder', 'Quận, phường hoặc tên đường');

    await mobileForm.getByRole('tab', { name: 'Gần trường' }).click();
    await expect(queryInput).toHaveAttribute('placeholder', /Tên trường/);

    await mobileForm.getByRole('tab', { name: 'Theo khu vực' }).click();
    await expect(queryInput).toHaveAttribute('placeholder', 'Quận, phường hoặc tên đường');

    // District chips match exact mobile design order (not sorted by live count)
    const mobileChips = page.locator('.home-hero .chips.scroll.mobile-only .chip');
    await expect(mobileChips).toHaveCount(6);
    const chipTexts = await mobileChips.evaluateAll((els) =>
      els.map((el) => {
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('.count').forEach((c) => c.remove());
        return clone.textContent?.trim() ?? '';
      })
    );
    expect(chipTexts).toEqual([
      'Bình Thạnh',
      'Gò Vấp',
      'Quận 10',
      'Phú Nhuận',
      'Tân Bình',
      'Thủ Đức',
    ]);

    // Mobile default price stays "Mọi mức giá"
    await expect(mobileForm.locator('select[name="price"]')).toHaveValue('');

    // Verified listings, trust section, tabbar, footer
    await expect(page.getByRole('heading', { name: 'Phòng đã kiểm duyệt mới nhất' })).toBeVisible();
    await expect(page.locator('.lcard .count', { hasText: /Video/ })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Vì sao tin ở đây đáng tin' })).toBeVisible();
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Cách chúng tôi xác minh' })
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tìm phòng gần trường' })).toBeVisible();
    await expect(page.locator('.tabbar .tab.on')).toContainText('Tìm phòng');
    await expect(page.locator('footer')).toContainText('một sản phẩm của HOANGNHAN');
    const mobileBrandLink = page.locator('footer .footer-mobile .by a', { hasText: 'HOANGNHAN' });
    await expect(mobileBrandLink).toHaveAttribute('href', 'https://hoangnhandev.com');
    await expect(mobileBrandLink).toHaveAttribute('target', '_blank');
    await expect(mobileBrandLink).toHaveAttribute('rel', /noopener/);

    // No public Demo badge
    await expect(page.locator('.badge', { hasText: /^Demo$/ })).toHaveCount(0);

    // Accessibility check
    const axeResults = await new AxeBuilder({ page }).analyze();
    const seriousOrCritical = axeResults.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical'
    );
    expect(seriousOrCritical).toEqual([]);

    // Scroll through page to trigger lazy-loaded images before full-page screenshot
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 500) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 80));
      }
      window.scrollTo(0, 0);
      await Promise.all(
        Array.from(document.images)
          .filter((img) => img.offsetParent !== null && !img.complete)
          .map((img) => new Promise((r) => { img.onload = r; img.onerror = r; }))
      );
    });

    // Capture 390x844 viewport screenshot (tab bar visible in-frame)
    await page.screenshot({ path: 'evidence/T07/home-390-viewport.png', fullPage: false });

    // Open mobile hamburger menu, verify links, capture open-menu viewport shot, dismiss via Esc
    const menuBtn = page.getByRole('button', { name: 'Mở menu' });
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    const menuDialog = page.getByRole('dialog', { name: 'Menu' });
    await expect(menuDialog).toBeVisible();
    for (const label of [
      'Tìm phòng',
      'Gần trường',
      'Theo quận',
      'Cách xác minh',
      'Đăng nhập',
      'Đăng phòng miễn phí',
    ]) {
      await expect(menuDialog.getByRole('link', { name: label })).toBeVisible();
    }
    await page.screenshot({ path: 'evidence/T07/home-390-menu-open.png', fullPage: false });

    await page.keyboard.press('Escape');
    await expect(menuDialog).toBeHidden();

    // Capture full-page 390 screenshot
    await page.screenshot({ path: 'evidence/T07/home-390.png', fullPage: true });

    // Search submit navigates to T08 URL shape
    await queryInput.fill('Bình Thạnh');
    await mobileForm.locator('select[name="price"]').selectOption('3-5');
    await mobileForm.getByRole('button', { name: 'Tìm phòng' }).click();
    await expect(page).toHaveURL(/\/phong-tro\/quan-binh-thanh\?gia=3-5$/);
  });

  test('Desktop 1440 & 1024: header, two-column hero, trust strip, 4-card grid, district tiles, CTA, footer & screenshots', async ({
    page,
  }) => {
    mkdirSync('evidence/T07', { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // Desktop header & nav
    await expect(page.locator('.d-header')).toBeVisible();
    await expect(page.locator('.tabbar')).toBeHidden();
    await expect(page.locator('h1')).toContainText('Phòng trọ thật, giá rõ');

    // Desktop default price preset is 3–5 triệu
    const desktopForm = page.locator('[data-home-search="desktop"]');
    await expect(desktopForm.locator('select[name="price"]')).toHaveValue('3-5');

    // Hero overlay card & trust strip & 4-card grid & district tiles
    await expect(page.locator('.home-hero-card')).toBeVisible();
    await expect(page.locator('.home-hero-card-title')).toContainText('P. ');
    await expect(page.locator('.home-trust-desktop')).toBeVisible();
    await expect(page.locator('.home-cards-grid .lcard')).toHaveCount(4);
    await expect(page.locator('.home-cards-grid .lcard .count', { hasText: /Video/ })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Phòng trọ theo quận' })).toBeVisible();
    await expect(page.locator('.home-district-tile')).toHaveCount(8);
    await expect(page.locator('footer')).toContainText('một sản phẩm của HOANGNHAN');
    const desktopBrandLink = page.locator('footer .footer-desktop .by a', { hasText: 'HOANGNHAN' });
    await expect(desktopBrandLink).toHaveAttribute('href', 'https://hoangnhandev.com');
    await expect(desktopBrandLink).toHaveAttribute('target', '_blank');
    await expect(desktopBrandLink).toHaveAttribute('rel', /noopener/);

    // Accessibility check on desktop
    const axeResults = await new AxeBuilder({ page }).analyze();
    const seriousOrCritical = axeResults.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical'
    );
    expect(seriousOrCritical).toEqual([]);

    await page.screenshot({ path: 'evidence/T07/home-1440.png', fullPage: true });

    // 1024 intermediate breakpoint
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.screenshot({ path: 'evidence/T07/home-1024.png', fullPage: true });

    // Submitting desktop search without changing price navigates with gia=3-5
    await page.setViewportSize({ width: 1440, height: 900 });
    await desktopForm.getByRole('button', { name: 'Tìm phòng' }).click();
    await expect(page).toHaveURL(/\/phong-tro\?gia=3-5$/);
  });
});
