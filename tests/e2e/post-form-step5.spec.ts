import { expect, test } from '@playwright/test';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function signInWithPhoneOtp(page: import('@playwright/test').Page) {
  const uniqueSuffix = String(Math.floor(100000 + Math.random() * 899999));
  const phoneLocal = `913${uniqueSuffix}`;
  const oct3 = Math.floor(1 + Math.random() * 250);
  const oct4 = Math.floor(1 + Math.random() * 250);
  await page.setExtraHTTPHeaders({ 'cf-connecting-ip': `10.20.${oct3}.${oct4}` });

  await page.goto('/chu-nha');
  await page.fill('#ph', phoneLocal);
  await page.click('#auth-sms-btn');
  await page.waitForURL(/\/chu-nha\/otp/);

  const boxes = page.locator('[data-otp-idx]');
  const validDigits = '123456';
  for (let i = 0; i < 6; i++) {
    await boxes.nth(i).fill(validDigits[i]!);
  }
  await page.click('#otp-submit-btn');
  await page.waitForURL(/\/tai-khoan/);
}

test.describe('T20 Post form step 5: review, private verification, and submit', () => {
  test('renders preview + section links, uploads private verification doc (404 on /media), requires commitment, and submits to pending', async ({
    page,
  }) => {
    await signInWithPhoneOtp(page);

    // Create draft and fill steps 1-4 via API + step 4 UI
    await page.goto('/chu-nha/dang-tin?new=1');
    await page.waitForURL(/\/chu-nha\/dang-tin\/([^/]+)\/1$/);
    const match = page.url().match(/\/chu-nha\/dang-tin\/([^/]+)\/1$/);
    expect(match).not.toBeNull();
    const draftId = match![1]!;

    // Populate steps 1, 2, 3 via PATCH /api/v1/landlord/listings/:id
    const patch1 = await page.request.patch(`/api/v1/landlord/listings/${draftId}`, {
      data: {
        step: 1,
        autosave: true,
        data: {
          room_type: 'phong-co-gac',
          title: 'Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech',
          area_m2: 22,
          max_occupants: 2,
          furniture: 'basic',
          amenities: ['may_lanh', 'wc_rieng', 'gac_lung', 'cua_so'],
          description: 'Giờ giấc tự do, không chung chủ.',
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
          price_month: 4200000,
          deposit_vnd: 4200000,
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

    // Upload 5 photos on step 4
    await page.goto(`/chu-nha/dang-tin/${draftId}/4`);
    const pngBuffer = Buffer.from(TINY_PNG_BASE64, 'base64');
    const files = [1, 2, 3, 4, 5].map((i) => ({
      name: `t20-room-${i}.png`,
      mimeType: 'image/png',
      buffer: pngBuffer,
    }));
    await page.locator('#post-photo-input').setInputFiles(files);
    await expect(page.locator('.post-photo-tile:not(.uploading)')).toHaveCount(5, {
      timeout: 20000,
    });

    // Navigate to Step 5
    await page.click('#post-step4-next-btn');
    await page.waitForURL(new RegExp(`/chu-nha/dang-tin/${draftId}/5$`));

    // Verify preview card & section summary links
    await expect(page.getByRole('heading', { name: 'Xem lại trước khi gửi' })).toBeVisible();
    await expect(page.getByTestId('post-preview-card')).toContainText('4,2 triệu');
    await expect(page.getByTestId('post-preview-card')).toContainText(
      'Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech'
    );
    // Exact house number must NEVER appear in preview
    await expect(page.getByTestId('post-preview-card')).not.toContainText('51 Ung Văn Khiêm');

    const editLinks = page.locator('.post-review-edit[href*="/chu-nha/dang-tin/"]');
    await expect(editLinks).toHaveCount(4);
    await expect(editLinks.nth(0)).toHaveAttribute('href', `/chu-nha/dang-tin/${draftId}/1`);
    await expect(editLinks.nth(1)).toHaveAttribute('href', `/chu-nha/dang-tin/${draftId}/2`);
    await expect(editLinks.nth(2)).toHaveAttribute('href', `/chu-nha/dang-tin/${draftId}/3`);
    await expect(editLinks.nth(3)).toHaveAttribute('href', `/chu-nha/dang-tin/${draftId}/4`);

    // Upload private verification doc (CCCD)
    // T37: step 5 has NO verification doc upload slots, and POST /api/v1/landlord/verifications returns 410
    await expect(page.locator('[data-testid="post-verify-section"]')).toHaveCount(0);
    await expect(page.locator('[data-verify-upload]')).toHaveCount(0);
    const verRes = await page.request.post('/api/v1/landlord/verifications', {
      multipart: {
        type: 'cccd',
        file: { name: 'cccd-front.png', mimeType: 'image/png', buffer: pngBuffer },
      },
    });
    expect(verRes.status()).toBe(410);

    // Private verification docs must NEVER be publicly reachable via /media/
    const privateFetch = await page.request.get('/media/private/v/any-user/sample.png');
    expect(privateFetch.status()).toBe(404);

    // Submitting without commitment checkbox is blocked
    await page.click('#post-step5-submit-btn');
    await expect(page.locator('#post-step5-error')).toBeVisible();
    await expect(page.locator('#post-step5-error')).toContainText('cam kết');

    // Check commitment and submit -> pending
    await page.check('#post-commit-checkbox');
    const [submitRes] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes(`/api/v1/landlord/listings/${draftId}/submit`) &&
          r.request().method() === 'POST'
      ),
      page.click('#post-step5-submit-btn'),
    ]);
    expect(submitRes.status()).toBe(200);
    const submitBody = (await submitRes.json()) as {
      ok: boolean;
      listing: { status: string; risk_score: number };
      flags: Array<{ code: string }>;
    };
    expect(submitBody.listing.status).toBe('pending');
    expect(submitBody.flags.some((f) => f.code === 'NEW_ACCOUNT')).toBe(true);
    await expect(page.locator('#post-submit-success')).toBeVisible();
    await expect(page.locator('#post-step5-submit-btn')).toBeDisabled();
  });
});
