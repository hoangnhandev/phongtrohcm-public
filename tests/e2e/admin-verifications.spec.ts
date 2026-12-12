import { expect, test } from '@playwright/test';
import { mintEmulatorIdToken } from '../../src/server/auth';

async function signInAsUser(page: import('@playwright/test').Page, phoneE164: string) {
  const idToken = await mintEmulatorIdToken(phoneE164);
  const res = await page.request.post('/api/v1/auth/session', {
    data: { idToken, mode: 'login' },
  });
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { user: { id: string } };
  return body.user.id;
}

test.describe('T24 — Verification review, signed URLs, badge logic & ban flow', () => {
  test('non-admin gets 404 on /admin/chu-nha, 401/403 on admin APIs, and private docs are 404 publicly', async ({
    page,
    request,
  }) => {
    expect((await request.get('/admin/chu-nha')).status()).toBe(404);
    expect((await request.get('/api/v1/admin/landlords')).status()).toBe(401);
    expect((await request.get('/media/private/v/u1/doc.jpg')).status()).toBe(404);

    const mockId = `t24_landlord_${Date.now()}`;
    await page.goto(`/api/v1/auth/zalo/start?return_to=%2Ftai-khoan&mock=${mockId}`);
    await page.waitForURL(/\/tai-khoan/);

    expect((await page.request.get('/admin/chu-nha')).status()).toBe(404);
    expect((await page.request.get('/api/v1/admin/landlords')).status()).toBe(403);
  });

  test('admin views landlord on /admin/chu-nha, records site_visit, and bans landlord', async ({
    browser,
  }) => {
    // 1. Landlord signs in (phone OTP) and creates a draft listing
    const landlordCtx = await browser.newContext();
    const landlordPage = await landlordCtx.newPage();
    const suffix = String(Date.now()).slice(-7);
    const landlordPhone = `+8491${suffix}`;
    const landlordId = await signInAsUser(landlordPage, landlordPhone);

    // Create a draft listing so we can test managed toggle + ban archiving
    const draftRes = await landlordPage.request.post('/api/v1/landlord/listings', {
      data: {},
    });
    expect(draftRes.status()).toBe(201);
    const draftBody = (await draftRes.json()) as { draft: { id: string } };
    const listingId = draftBody.draft.id;
    await landlordCtx.close();

    // 2. Admin signs in and opens /admin/chu-nha and /admin/chu-nha/:id
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await signInAsUser(adminPage, '+84976701703');

    await adminPage.goto('/admin/chu-nha');
    await expect(adminPage.getByTestId('admin-landlords-page')).toBeVisible();
    await expect(adminPage.getByTestId(`open-landlord-${landlordId}`)).toBeVisible();

    await adminPage.goto(`/admin/chu-nha/${landlordId}`);
    await expect(adminPage.getByTestId('owner-verified-state')).toHaveCount(0);

    // 3. Toggle managed fails without site_visit, succeeds after recording site_visit
    const failManaged = await adminPage.request.post(`/api/v1/admin/listings/${listingId}/managed`, {
      data: { is_managed: true },
    });
    expect(failManaged.status()).toBe(400);

    const visitRes = await adminPage.request.post(
      `/api/v1/admin/landlords/${landlordId}/site-visit`,
      { data: { note: 'Đã khảo sát' } }
    );
    expect(visitRes.status()).toBe(201);

    const okManaged = await adminPage.request.post(`/api/v1/admin/listings/${listingId}/managed`, {
      data: { is_managed: true },
    });
    expect(okManaged.status()).toBe(200);

    // 6. Ban landlord -> status banned, listings archived, verified_level reset
    const banRes = await adminPage.request.post(`/api/v1/admin/landlords/${landlordId}/status`, {
      data: {
        status: 'banned',
        reason: 'Kiểm thử khóa tài khoản T24',
        block_phone: true,
        block_dhashes: true,
      },
    });
    expect(banRes.status()).toBe(200);
    const banBody = (await banRes.json()) as {
      status: string;
      archived_listings: number;
      verified_level: string;
    };
    expect(banBody.status).toBe('banned');
    expect(banBody.archived_listings).toBeGreaterThanOrEqual(1);
    expect(banBody.verified_level).toBe('none');

    await adminPage.reload();
    await expect(adminPage.getByTestId('landlord-status')).toContainText('Đã khóa');

    await adminCtx.close();
  });
});
