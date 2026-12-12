import { expect, test } from '@playwright/test';
import { mintEmulatorIdToken } from '../../src/server/auth';

async function signInAsAdmin(page: import('@playwright/test').Page) {
  const idToken = await mintEmulatorIdToken('+84976701703');
  const res = await page.request.post('/api/v1/auth/session', {
    data: { idToken, mode: 'login' },
  });
  expect(res.status()).toBe(200);
}

test.describe('T26 — Cross-post, reports, settings, weekly stats', () => {
  test('non-admin gets 404 on T26 admin pages and 401/403 on T26 APIs', async ({
    page,
    request,
  }) => {
    for (const p of ['/admin/dang-cheo', '/admin/bao-cao', '/admin/cai-dat', '/admin/so-lieu']) {
      expect((await request.get(p)).status()).toBe(404);
    }
    expect((await request.get('/api/v1/admin/stats')).status()).toBe(401);
    expect((await request.get('/api/v1/admin/reports')).status()).toBe(401);
    expect((await request.get('/api/v1/admin/settings')).status()).toBe(401);

    const mockId = `t26_landlord_${Date.now()}`;
    await page.goto(`/api/v1/auth/zalo/start?return_to=%2Ftai-khoan&mock=${mockId}`);
    await page.waitForURL(/\/tai-khoan/);

    expect((await page.request.get('/admin/dang-cheo')).status()).toBe(404);
    expect((await page.request.get('/api/v1/admin/stats')).status()).toBe(403);
    expect((await page.request.get('/api/v1/admin/settings')).status()).toBe(403);
  });

  test('admin can copy Facebook/Zalo cross-post templates, log post, update settings, and export CSV', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsAdmin(page);

    // 1. Cross-post page
    await page.goto('/admin/dang-cheo');
    await expect(page.locator('.adm-page-title')).toHaveText('Đăng chéo');

    const fbText = await page.locator('#cp-fb-text').inputValue();
    const zaloText = await page.locator('#cp-zalo-text').inputValue();
    expect(fbText).toContain('utm_source=facebook');
    expect(fbText).toContain('0976 701 703');
    expect(fbText).toContain('Chưa xem phòng thì chưa cọc');
    expect(zaloText).toContain('utm_source=zalo');
    expect(zaloText).not.toContain('#phongtro');

    // Copy button works (including in WebKit)
    const copyFbBtn = page.locator('#cp-copy-fb-btn');
    await copyFbBtn.click();
    await expect(copyFbBtn).toHaveAttribute('data-copied', 'true');

    // Log a manual cross-post
    const uniqueGroup = `Nhom T26 ${Date.now().toString().slice(-4)}`;
    await page.locator('#cp-log-group').fill(uniqueGroup);
    await page.locator('#cp-log-submit').click();
    await expect(page.locator('#cp-log-tbody')).toContainText(uniqueGroup);

    // 2. Reports page
    await page.goto('/admin/bao-cao');
    await expect(page.locator('.adm-page-title')).toHaveText('Báo cáo vi phạm');

    // 3. Settings page
    await page.goto('/admin/cai-dat');
    await expect(page.locator('.adm-page-title')).toHaveText('Cài đặt');
    await page.locator('#set-min-listings').fill('5');
    await page.locator('#settings-save-btn').click();
    await expect(page.locator('#settings-status-msg')).toContainText('Đã lưu cài đặt thành công');

    // 4. Weekly stats + per-partner CSV
    await page.goto('/admin/so-lieu');
    await expect(page.locator('.adm-page-title')).toHaveText('Số liệu tuần');
    const csvHref = await page.locator('#stats-export-all-csv').getAttribute('href');
    expect(csvHref).toContain('/api/v1/admin/partners/report.csv');
    if (csvHref) {
      const csvRes = await page.request.get(csvHref);
      expect(csvRes.status()).toBe(200);
      expect(csvRes.headers()['content-type']).toContain('text/csv');
    }
  });
});
