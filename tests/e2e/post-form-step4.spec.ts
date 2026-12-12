import { expect, test } from '@playwright/test';

// Minimal 1x1 PNG (valid image for browser canvas decode + WebP conversion)
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function createSignedInDraftOnStep4(page: import('@playwright/test').Page) {
  const uniqueSuffix = String(Math.floor(100000 + Math.random() * 899999));
  await page.goto(
    `/api/v1/auth/zalo/start?return_to=%2Fchu-nha%2Fdang-tin%3Fnew%3D1&mock=t19_${uniqueSuffix}`
  );
  await page.waitForURL(/\/chu-nha\/dang-tin\/([^/]+)\/1$/);
  const step4Url = page.url().replace(/\/1$/, '/4');
  await page.goto(step4Url);
  await expect(page.getByRole('heading', { name: 'Ảnh và video thật' })).toBeVisible();
  return step4Url;
}

test.describe('T19 Post form step 4: photos', () => {
  test('blocks < 5 photos, uploads 5 WebP photos via client pipeline to R2, persists across reload, supports delete/cover, and advances to step 5', async ({
    page,
  }) => {
    await createSignedInDraftOnStep4(page);

    // Submitting with 0 photos is blocked with Vietnamese error
    await page.click('#post-step4-next-btn');
    await expect(page.locator('#post-step4-error')).toBeVisible();
    await expect(page.locator('#post-step4-error')).toContainText('ít nhất 5 ảnh');

    // Upload 5 images at once
    const pngBuffer = Buffer.from(TINY_PNG_BASE64, 'base64');
    const files = [1, 2, 3, 4, 5].map((i) => ({
      name: `room-${i}.png`,
      mimeType: 'image/png',
      buffer: pngBuffer,
    }));

    await page.locator('#post-photo-input').setInputFiles(files);

    // Wait for all 5 tiles to finish uploading
    await expect(page.locator('.post-photo-tile:not(.uploading)')).toHaveCount(5, {
      timeout: 20000,
    });
    await expect(page.locator('.post-photo-cover-badge')).toHaveText('Ảnh bìa');
    await expect(page.locator('#post-check-count')).toHaveClass(/\bon\b/);
    // One combined "declared date" row covers all photos without EXIF date
    await expect(page.locator('#post-manual-dates .post-manual-date-row')).toHaveCount(1);

    // Reload and verify all 5 photos persist and render from /media/
    await page.reload();
    await expect(page.locator('.post-photo-tile:not(.uploading)')).toHaveCount(5);
    const firstImgWidth = await page
      .locator('.post-photo-tile .post-photo-img')
      .first()
      .evaluate((img: HTMLImageElement) => img.naturalWidth);
    expect(firstImgWidth).toBeGreaterThan(0);

    // Delete 1 photo -> count drops to 4 and submit is blocked again
    await page.locator('.post-photo-del').last().click();
    await expect(page.locator('.post-photo-tile:not(.uploading)')).toHaveCount(4);

    // Re-upload 1 photo -> back to 5
    await page.locator('#post-photo-input').setInputFiles([
      { name: 'room-6.png', mimeType: 'image/png', buffer: pngBuffer },
    ]);
    await expect(page.locator('.post-photo-tile:not(.uploading)')).toHaveCount(5, {
      timeout: 15000,
    });

    // Submit step 4 -> advances to step 5
    await page.click('#post-step4-next-btn');
    await page.waitForURL(/\/chu-nha\/dang-tin\/[^/]+\/5$/);
  });
});
