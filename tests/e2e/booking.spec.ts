import { expect, test } from '@playwright/test';

const DETAIL_URL = '/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01';

test.describe('T12 booking sheet and success flow', () => {
  test('mobile 390: open booking sheet, validate, submit, and show success with hotline', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(DETAIL_URL, { waitUntil: 'networkidle' });

    const bookBtn = page.locator('.actionbar [data-book-btn]');
    await expect(bookBtn).toBeVisible();
    await bookBtn.click();

    const sheet = page.locator('#booking-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('#booking-sheet-title')).toHaveText('Đặt lịch xem phòng');

    // Select a different time slot and verify CTA updates
    await sheet.locator('[data-bk-time="14:00"]').click();
    await expect(sheet.locator('[data-bk-submit]')).toContainText('Xác nhận lịch: 14:00,');

    // Validation error for invalid phone
    await sheet.locator('[data-bk-name]').fill('Minh Anh');
    await sheet.locator('[data-bk-phone]').fill('12345');
    await sheet.locator('[data-bk-submit]').click();
    await expect(sheet.locator('[data-bk-error]')).toBeVisible();
    await expect(sheet.locator('[data-bk-error]')).toContainText('không hợp lệ');

    // Submit with valid VN mobile phone
    await sheet.locator('[data-bk-phone]').fill('90 123 4567');
    await sheet.locator('[data-bk-submit]').click();

    const successSheet = page.locator('#booking-success-sheet');
    await expect(successSheet).toBeVisible();
    await expect(successSheet.locator('#booking-success-title')).toHaveText('Đã đặt lịch xem');
    await expect(successSheet).toContainText('+84 90 123 45xx');
    await expect(successSheet).toContainText('0976 701 703');
    await expect(successSheet.locator('[data-bk-ics]')).toBeVisible();

    // Close via Xong button
    await successSheet.getByRole('button', { name: 'Xong' }).click();
    await expect(page.locator('#booking-root')).toBeHidden();
  });

  test('desktop 1440: open booking modal from aside and submit', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(DETAIL_URL, { waitUntil: 'networkidle' });

    const asideBookBtn = page.locator('.d-aside [data-book-btn]');
    await expect(asideBookBtn).toBeVisible();
    await asideBookBtn.click();

    const sheet = page.locator('#booking-sheet');
    await expect(sheet).toBeVisible();
    await sheet.locator('[data-bk-name]').fill('Nguyễn Văn An');
    await sheet.locator('[data-bk-phone]').fill('0912345678');
    await sheet.locator('[data-bk-submit]').click();

    const successSheet = page.locator('#booking-success-sheet');
    await expect(successSheet).toBeVisible();
    await expect(successSheet).toContainText('0976 701 703');
  });

  test('standalone /dat-lich/thanh-cong page is noindex and shows hotline', async ({ page }) => {
    const res = await page.goto('/dat-lich/thanh-cong?when=Thứ%20Ba%2001/12/2026%20lúc%2010:00');
    expect(res?.status()).toBe(200);
    expect(res?.headers()['x-robots-tag']).toContain('noindex');
    await expect(page.locator('h1')).toHaveText('Đã đặt lịch xem');
    await expect(page.locator('body')).toContainText('0976 701 703');
  });

  test('API enforces 5/hour/IP rate limit', async ({ request, page }) => {
    // Grab listing_id from the detail page DOM
    await page.goto(DETAIL_URL, { waitUntil: 'domcontentloaded' });
    const listingId = await page.locator('#booking-root').getAttribute('data-listing-id');
    expect(listingId).toBeTruthy();

    const uniqueIp = `198.51.100.${Math.floor(Math.random() * 200) + 20}`;
    const tomorrowIct = new Date(Date.now() + (7 + 24) * 3600 * 1000).toISOString().slice(0, 10);
    const body = {
      listing_id: listingId,
      tenant_name: 'Rate Limit Test',
      phone: '0901234567',
      date: tomorrowIct,
      time: '10:00',
      turnstile_token: 'test-turnstile-token',
    };

    for (let i = 0; i < 5; i++) {
      const r = await request.post('/api/v1/leads/booking', {
        data: body,
        headers: { 'cf-connecting-ip': uniqueIp },
      });
      expect(r.status()).toBe(201);
    }

    const blocked = await request.post('/api/v1/leads/booking', {
      data: body,
      headers: { 'cf-connecting-ip': uniqueIp },
    });
    expect(blocked.status()).toBe(429);
    const json = (await blocked.json()) as { error?: { code?: string; message_vi?: string } };
    expect(json.error?.code).toBe('RATE_LIMITED');
    expect(json.error?.message_vi).toContain('0976 701 703');
  });
});
