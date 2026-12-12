import { expect, test } from '@playwright/test';

test.describe('T15 Auth: Firebase Phone Emulator + Zalo Login', () => {
  test('phone OTP emulator flow: wrong code error, cooldown visible, then valid login + logout', async ({
    page,
  }) => {
    const uniqueSuffix = String(Math.floor(100000 + Math.random() * 899999));
    const phoneLocal = `912${uniqueSuffix}`;

    await page.goto('/chu-nha');
    await expect(page.getByRole('heading', { name: 'Đăng phòng miễn phí' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nhận mã xác nhận qua SMS' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Tiếp tục với Zalo/ })).toBeVisible();

    await page.fill('#ph', phoneLocal);
    await page.click('#auth-sms-btn');

    await page.waitForURL(/\/chu-nha\/otp/);
    await expect(page.getByRole('heading', { name: 'Nhập mã xác nhận' })).toBeVisible();
    await expect(page.locator('#otp-countdown')).toContainText(/Gửi lại sau 0:/);

    // Wrong OTP code -> Vietnamese error
    const boxes = page.locator('[data-otp-idx]');
    for (let i = 0; i < 6; i++) {
      await boxes.nth(i).fill('0');
    }
    await page.click('#otp-submit-btn');
    await expect(page.locator('#otp-error')).toContainText('Mã xác nhận không đúng');

    // Valid emulator OTP code (123456) -> signed in on /tai-khoan
    const validDigits = '123456';
    for (let i = 0; i < 6; i++) {
      await boxes.nth(i).fill(validDigits[i]!);
    }
    await page.click('#otp-submit-btn');

    await page.waitForURL(/\/tai-khoan/);
    await expect(page.locator('[data-user-role]')).toHaveAttribute('data-user-role', 'landlord');

    // /api/v1/me returns authenticated user; /api/v1/admin/ping returns 403 for landlord
    const meRes = await page.request.get('/api/v1/me');
    expect(meRes.status()).toBe(200);
    const adminPingRes = await page.request.get('/api/v1/admin/ping');
    expect(adminPingRes.status()).toBe(403);

    // Logout
    await page.click('#acct-logout-btn');
    await page.waitForURL(/\/chu-nha/);
    const meAfterLogout = await page.request.get('/api/v1/me');
    expect(meAfterLogout.status()).toBe(401);
  });

  test('rejects forged JWT at POST /api/v1/auth/session', async ({ request }) => {
    const res = await request.post('/api/v1/auth/session', {
      data: {
        idToken: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIiwicGhvbmVfbnVtYmVyIjoiKzg0OTc2NzAxNzAzIn0.forged_sig',
        mode: 'login',
      },
    });
    expect(res.status()).toBe(401);
  });

  test('mocked Zalo user must verify phone once, then skips on reload', async ({ page }) => {
    const zaloMock = `e2e${Date.now()}`;
    const uniqueSuffix = String(Math.floor(100000 + Math.random() * 899999));
    const phoneLocal = `938${uniqueSuffix}`;

    await page.goto(`/api/v1/auth/zalo/start?return_to=%2Ftai-khoan&mock=${zaloMock}`);
    await page.waitForURL(/\/tai-khoan/);

    // Unverified Zalo user sees one-time phone verification prompt
    await expect(page.locator('#acct-verify-phone-btn')).toBeVisible();
    await page.click('#acct-verify-phone-btn');
    await expect(page.locator('#phone-verify-sheet')).toBeVisible();

    await page.fill('#pvs-phone', phoneLocal);
    await page.click('#pvs-send-btn');
    await expect(page.locator('#pvs-step-otp')).toBeVisible();

    await page.fill('#pvs-code', '123456');
    await page.click('#pvs-verify-btn');

    await page.waitForLoadState('networkidle');
    // After one-time verification, prompt is gone and stays gone on reload
    await expect(page.locator('#acct-verify-phone-btn')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#acct-verify-phone-btn')).toHaveCount(0);
  });
});
