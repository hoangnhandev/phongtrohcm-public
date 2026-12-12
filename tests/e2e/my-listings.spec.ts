import { expect, test } from '@playwright/test';

async function signInLandlordToMyListings(page: import('@playwright/test').Page) {
  const uniqueSuffix = String(Math.floor(100000 + Math.random() * 899999));
  await page.goto(
    `/api/v1/auth/zalo/start?return_to=%2Fchu-nha%2Fphong&mock=t21_${uniqueSuffix}`
  );
  await page.waitForURL(/\/chu-nha\/phong$/);
}

test.describe('T21 My listings (/chu-nha/phong)', () => {
  test('redirects unauthenticated users to /chu-nha with return_to', async ({ page }) => {
    await page.goto('/chu-nha/phong');
    await expect(page).toHaveURL(/\/chu-nha\?return_to=%2Fchu-nha%2Fphong/);
  });

  test('renders 06d shell, empty state, and lists newly created drafts with filter chips', async ({
    page,
  }) => {
    await signInLandlordToMyListings(page);

    await expect(page.getByRole('heading', { name: 'Phòng của tôi' })).toBeVisible();
    await expect(page.getByText('Chưa có phòng nào')).toBeVisible();

    // Create a draft via API as this signed-in landlord
    const createRes = await page.request.post('/api/v1/landlord/listings', {
      data: {},
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as { draft: { id: string } };

    // Update step 1 title so card shows a readable title
    const patchRes = await page.request.patch(`/api/v1/landlord/listings/${created.draft.id}`, {
      data: {
        step: 1,
        autosave: true,
        data: {
          title: 'Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech',
          area_m2: 22,
        },
      },
    });
    expect(patchRes.status()).toBe(200);

    // Verify GET /api/v1/landlord/listings and GET /api/v1/landlord/leads
    const listApiRes = await page.request.get('/api/v1/landlord/listings');
    expect(listApiRes.status()).toBe(200);
    const listJson = (await listApiRes.json()) as {
      ok: boolean;
      counts: { all: number; draft: number };
      items: Array<{ id: string; title: string; stats_30d: { views: number } }>;
    };
    expect(listJson.ok).toBe(true);
    expect(listJson.counts.all).toBe(1);
    expect(listJson.items[0]?.title).toBe('Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech');
    expect(listJson.items[0]?.stats_30d.views).toBe(0);

    const leadsApiRes = await page.request.get('/api/v1/landlord/leads');
    expect(leadsApiRes.status()).toBe(200);
    const leadsJson = (await leadsApiRes.json()) as { ok: boolean; items: unknown[] };
    expect(leadsJson.ok).toBe(true);
    expect(leadsJson.items).toEqual([]);

    // Reload /chu-nha/phong and verify UI card + chips + edit link
    await page.reload();
    await expect(page.locator('[data-listing-card]')).toHaveCount(1);
    await expect(page.getByText('Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech')).toBeVisible();
    await expect(page.locator('[data-count="all"]')).toHaveText('1');

    // Filter to "Đang hiển thị" hides the draft card
    await page.click('[data-filter="active"]');
    await expect(page.locator('[data-listing-card]')).toBeHidden();

    // Filter back to "Tất cả" shows it again
    await page.click('[data-filter="all"]');
    await expect(page.locator('[data-listing-card]')).toBeVisible();

    // Edit link points to step 1 of that draft
    const editHref = await page.locator('.ml-edit-link').first().getAttribute('href');
    expect(editHref).toBe(`/chu-nha/dang-tin/${created.draft.id}/1`);
  });

  for (const vp of [
    { name: 'mobile', width: 390, height: 844 },
    { name: 'desktop', width: 1920, height: 1080 },
  ]) {
    test(`options sheet opens cleanly on ${vp.name} (${vp.width}x${vp.height}) for draft listing`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await signInLandlordToMyListings(page);

      const createRes = await page.request.post('/api/v1/landlord/listings', { data: {} });
      expect(createRes.status()).toBe(201);
      const created = (await createRes.json()) as { draft: { id: string } };

      await page.reload();
      const optionsBtn = page.locator('[data-options-btn]').first();
      await expect(optionsBtn).toBeVisible();
      await optionsBtn.click();

      const backdrop = page.locator('#ml-options-backdrop');
      const sheet = page.locator('#ml-options-sheet');

      await expect(backdrop).toHaveClass(/\bopen\b/);
      await expect(backdrop).toHaveCSS('opacity', '1');
      const pointerEvents = await backdrop.evaluate(
        (el) => window.getComputedStyle(el).pointerEvents
      );
      expect(pointerEvents).not.toBe('none');

      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveCSS('opacity', '1');

      const backdropZ = await backdrop.evaluate((el) => Number(window.getComputedStyle(el).zIndex));
      expect(backdropZ).toBeGreaterThan(30);

      const optEdit = page.locator('[data-opt-edit]');
      const optView = page.locator('[data-opt-view]');
      const optConfirm = page.locator('[data-opt-confirm]');

      await expect(optEdit).toBeVisible();
      await expect(optEdit).toHaveAttribute('href', `/chu-nha/dang-tin/${created.draft.id}/1`);
      await expect(optView).toBeHidden();
      await expect(optConfirm).toBeHidden();

      await optEdit.click();
      await expect(page).toHaveURL(new RegExp(`/chu-nha/dang-tin/${created.draft.id}/1$`));
    });
  }
});
