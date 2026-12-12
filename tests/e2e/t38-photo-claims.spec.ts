import { expect, test } from '@playwright/test';

const FORBIDDEN_CLAIMS = [
  'đội ngũ chụp',
  'chụp tận nơi',
  'đến chụp',
  'Hẹn lịch chụp',
  'trực tiếp khảo sát',
];

async function loginAsLandlord(page: import('@playwright/test').Page) {
  await page.goto('/tai-khoan');
  const devBtn = page.locator('button[data-dev-login="landlord"]');
  if ((await devBtn.count()) > 0) {
    await devBtn.click();
    await page.waitForLoadState('networkidle');
  }
}

test.describe('T38: no photo/visit claims & 3 trust items', () => {
  test('homepage has 3 trust items and no forbidden claims on desktop (1440) and mobile (390)', async ({
    page,
  }) => {
    // Desktop 1440
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const desktopTrustItems = page.locator('.home-trust-desktop .home-trust-item');
    await expect(desktopTrustItems).toHaveCount(3);
    await expect(desktopTrustItems.nth(2)).toContainText('Người đăng đã xác minh số điện thoại');

    const bodyTextDesktop = await page.locator('body').innerText();
    for (const phrase of FORBIDDEN_CLAIMS) {
      expect(bodyTextDesktop).not.toContain(phrase);
    }

    // Mobile 390
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const mobileTrustSection = page.locator('section[aria-labelledby="heading-trust-mobile"]');
    await expect(mobileTrustSection.locator('.li .t-headline')).toHaveCount(3);
    await expect(mobileTrustSection.locator('.li .t-headline').nth(2)).toContainText(
      'Người đăng đã xác minh số điện thoại'
    );

    const bodyTextMobile = await page.locator('body').innerText();
    for (const phrase of FORBIDDEN_CLAIMS) {
      expect(bodyTextMobile).not.toContain(phrase);
    }
  });

  test('/ky-gui and /tai-khoan have no forbidden claims and /tai-khoan shows consignment row', async ({
    page,
  }) => {
    await page.goto('/ky-gui');
    const kyGuiText = await page.locator('body').innerText();
    for (const phrase of FORBIDDEN_CLAIMS) {
      expect(kyGuiText).not.toContain(phrase);
    }

    await loginAsLandlord(page);
    await page.goto('/tai-khoan');
    const acctText = await page.locator('body').innerText();
    for (const phrase of FORBIDDEN_CLAIMS) {
      expect(acctText).not.toContain(phrase);
    }
    await expect(page.locator('a[href="/ky-gui"]')).toContainText(
      'Ký gửi phòng cho phongtrohcm.com quản lý'
    );
  });

  test('listing detail page has no forbidden claims', async ({ page }) => {
    await page.goto('/phong-tro');
    const firstCard = page.locator('.lcard a[href^="/phong/"]').first();
    if ((await firstCard.count()) > 0) {
      await firstCard.click();
      await page.waitForLoadState('networkidle');
      const detailText = await page.locator('body').innerText();
      for (const phrase of FORBIDDEN_CLAIMS) {
        expect(detailText).not.toContain(phrase);
      }
    }
  });
});
