import { expect, test } from '@playwright/test';

async function signInLandlord(page: import('@playwright/test').Page) {
  const mockId = `t22_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  await page.goto(`/api/v1/auth/zalo/start?return_to=%2Ftai-khoan&mock=${mockId}`);
  await page.waitForURL(/\/tai-khoan/);
}

test.describe('T22 — Account tab + tab bar wiring', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('renders support group with hotline and account tab active for guests', async ({ page }) => {
    await page.goto('/tai-khoan');
    await expect(page.locator('h1')).toHaveText('Tài khoản');
    await expect(
      page.locator('section[aria-labelledby="acct-sec-support"] a[href="tel:0976701703"]'),
    ).toContainText('Hotline 0976 701 703');
    await expect(page.locator('footer')).toContainText('một sản phẩm của HOANGNHAN');

    const activeTab = page.locator('.tabbar .tab.on');
    await expect(activeTab).toHaveCount(1);
    await expect(activeTab).toContainText('Tài khoản');
    await expect(activeTab).toHaveAttribute('aria-current', 'page');

    // Đăng phòng tab points to /chu-nha/dang-tin
    await expect(page.locator('.tabbar a[href="/chu-nha/dang-tin"]')).toContainText('Đăng phòng');
  });

  test('signed-in user can edit profile and changes persist across reload', async ({ page }) => {
    await signInLandlord(page);

    await expect(page.locator('#acct-edit-profile-btn')).toBeVisible();
    await page.click('#acct-edit-profile-btn');
    await expect(page.locator('#acct-profile-sheet')).toBeVisible();

    await page.fill('#acct-input-name', 'Minh Trung Royalhomesg');
    await page.fill('#acct-input-zalo', '0976 701 703');
    await page.fill('#acct-input-bio', 'Quản lý phòng trọ Bình Thạnh');
    await page.click('#acct-profile-save');

    await expect(page.locator('#acct-display-name')).toHaveText('Minh Trung Royalhomesg');
    await expect(page.locator('#acct-avatar-initials')).toHaveText('MT');

    await page.reload();
    await expect(page.locator('#acct-display-name')).toHaveText('Minh Trung Royalhomesg');
    await expect(page.locator('#acct-avatar-initials')).toHaveText('MT');
  });

  test('tab bar active states are correct across wired mobile pages', async ({ page }) => {
    await signInLandlord(page);

    const cases: Array<{ path: string; expectedTab: string }> = [
      { path: '/', expectedTab: 'Tìm phòng' },
      { path: '/phong-tro/quan-binh-thanh', expectedTab: 'Tìm phòng' },
      { path: '/yeu-thich', expectedTab: 'Yêu thích' },
      { path: '/chu-nha/phong', expectedTab: 'Đăng phòng' },
      { path: '/tai-khoan', expectedTab: 'Tài khoản' },
    ];

    for (const c of cases) {
      await page.goto(c.path);
      const activeTab = page.locator('.tabbar .tab.on');
      await expect(activeTab, `active tab on ${c.path}`).toHaveCount(1);
      await expect(activeTab, `active tab label on ${c.path}`).toContainText(c.expectedTab);
      await expect(activeTab, `aria-current on ${c.path}`).toHaveAttribute('aria-current', 'page');
    }
  });
});
