import { expect, test } from '@playwright/test';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/**
 * QA blocker fix B: a Zalo-only user (phone_verified_at = null) must be able to
 * verify the phone inline on step 5 and have the submit retried automatically.
 * Also covers return_to carry-through from the /chu-nha CTA (fix C).
 */
test('Zalo user verifies phone inline on step 5 and submit succeeds', async ({ page }) => {
  const unique = String(Math.floor(100000 + Math.random() * 899999));
  const phoneLocal = `914${unique}`;
  const oct3 = Math.floor(1 + Math.random() * 250);
  const oct4 = Math.floor(1 + Math.random() * 250);
  await page.setExtraHTTPHeaders({ 'cf-connecting-ip': `10.30.${oct3}.${oct4}` });

  // Landlord mock login with return_to pointing at the posting form
  await page.goto(
    `/api/v1/auth/zalo/start?return_to=%2Fchu-nha%2Fdang-tin%3Fnew%3D1&mock=landlord_${unique}`
  );
  await page.waitForURL(/\/chu-nha\/dang-tin\/([^/]+)\/1$/);
  const match = page.url().match(/\/chu-nha\/dang-tin\/([^/]+)\/1$/);
  expect(match).not.toBeNull();
  const draftId = match![1]!;

  // Steps 1-3 via API
  const patch1 = await page.request.patch(`/api/v1/landlord/listings/${draftId}`, {
    data: {
      step: 1,
      autosave: true,
      data: {
        room_type: 'phong-co-gac',
        title: 'Phòng trọ Zalo test 20 m², gần trường',
        area_m2: 20,
        max_occupants: 2,
        furniture: 'none',
        amenities: ['wc_rieng'],
        description: 'Phòng test.',
      },
    },
  });
  expect(patch1.status()).toBe(200);
  const patch2 = await page.request.patch(`/api/v1/landlord/listings/${draftId}`, {
    data: {
      step: 2,
      autosave: true,
      data: {
        area_id: 'binh-thanh',
        ward_id: 'binh-thanh-phuong-25',
        street: 'Ung Văn Khiêm',
        house_number: '51',
        hide_house_number: true,
        lat: 10.8035,
        lng: 106.7145,
      },
    },
  });
  expect(patch2.status()).toBe(200);
  const patch3 = await page.request.patch(`/api/v1/landlord/listings/${draftId}`, {
    data: {
      step: 3,
      autosave: true,
      data: {
        price_month: 4000000,
        deposit_vnd: 4000000,
        min_lease_months: 6,
        elec_mode: 'per_kwh',
        elec_price: 3800,
        water_mode: 'per_person',
        water_price: 100000,
        parking_included: false,
        parking_price: 100000,
        wifi_included: true,
        wifi_price: 0,
        trash_included: false,
        trash_price: 20000,
        other_fees: [],
      },
    },
  });
  expect(patch3.status()).toBe(200);

  // Step 4: upload 5 photos
  await page.goto(`/chu-nha/dang-tin/${draftId}/4`);
  const pngBuffer = Buffer.from(TINY_PNG_BASE64, 'base64');
  const files = [1, 2, 3, 4, 5].map((i) => ({
    name: `zalo-room-${i}.png`,
    mimeType: 'image/png',
    buffer: pngBuffer,
  }));
  await page.locator('#post-photo-input').setInputFiles(files);
  await expect(page.locator('.post-photo-tile:not(.uploading)')).toHaveCount(5, {
    timeout: 20000,
  });
  await page.click('#post-step4-next-btn');
  await page.waitForURL(new RegExp(`/chu-nha/dang-tin/${draftId}/5$`));

  // Unverified Zalo user sees the verify note + inline sheet is present
  await expect(page.getByTestId('post-phone-verify-note')).toBeVisible();
  await expect(page.locator('#phone-verify-sheet')).toHaveCount(1);

  // Submit → 403 PHONE_VERIFICATION_REQUIRED → sheet opens inline
  await page.check('#post-commit-checkbox');
  await page.click('#post-step5-submit-btn');
  await expect(page.locator('#phone-verify-sheet')).toBeVisible();

  // Verify the phone via the emulator OTP flow inside the sheet
  await page.fill('#pvs-phone', phoneLocal);
  await page.click('#pvs-send-btn');
  await expect(page.locator('#pvs-step-otp')).toBeVisible();
  await page.fill('#pvs-code', '123456');
  await page.click('#pvs-verify-btn');

  // After verification the sheet closes, the submit retries with the same draft
  await expect(page.locator('#post-submit-success')).toBeVisible({ timeout: 20000 });
  expect(page.url()).toContain(`/chu-nha/dang-tin/${draftId}/5`);
});
