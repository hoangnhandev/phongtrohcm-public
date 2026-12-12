import { expect, test } from '@playwright/test';
import { mintEmulatorIdToken } from '../../src/server/auth';

async function signInAsAdmin(page: import('@playwright/test').Page) {
  const idToken = await mintEmulatorIdToken('+84976701703');
  const res = await page.request.post('/api/v1/auth/session', {
    data: { idToken, mode: 'login' },
  });
  expect(res.status()).toBe(200);
}

test.describe('T23 — Moderation service & Admin queue (/admin/duyet)', () => {
  test('non-admin gets 404 on /admin/* and 401/403 on /api/v1/admin/*', async ({ page, request }) => {
    // Unauthenticated
    const anonAdminPage = await request.get('/admin/duyet');
    expect(anonAdminPage.status()).toBe(404);

    const anonAdminRoot = await request.get('/admin');
    expect(anonAdminRoot.status()).toBe(404);

    const anonQueueApi = await request.get('/api/v1/admin/queue');
    expect(anonQueueApi.status()).toBe(401);

    // Landlord (non-admin)
    const mockId = `t23_landlord_${Date.now()}`;
    await page.goto(`/api/v1/auth/zalo/start?return_to=%2Ftai-khoan&mock=${mockId}`);
    await page.waitForURL(/\/tai-khoan/);

    const landlordAdminPage = await page.request.get('/admin/duyet');
    expect(landlordAdminPage.status()).toBe(404);

    const landlordQueueApi = await page.request.get('/api/v1/admin/queue');
    expect(landlordQueueApi.status()).toBe(403);

    const landlordDecisionApi = await page.request.post('/api/v1/admin/listings/fake_id/decision', {
      data: { decision: 'approve' },
    });
    expect(landlordDecisionApi.status()).toBe(403);
  });

  test('admin can view /admin/duyet queue, switch tabs, and inspect review pane', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsAdmin(page);

    // /admin redirects to /admin/duyet
    await page.goto('/admin');
    await page.waitForURL(/\/admin\/duyet/);

    await expect(page.locator('.adm-page-title')).toHaveText('Duyệt tin');
    await expect(page.locator('.adm-sidebar')).toBeVisible();
    await expect(page.locator('.adm-nav-item.is-active')).toContainText('Duyệt tin');
    await expect(page.locator('.adm-queue-head')).toContainText('rủi ro cao trước');

    // Verify API returns 200 for admin
    const apiRes = await page.request.get('/api/v1/admin/queue?tab=pending');
    expect(apiRes.status()).toBe(200);
    const body = (await apiRes.json()) as {
      ok: boolean;
      counts: { pending: number; changes: number; handled: number };
      items: unknown[];
    };
    expect(body.ok).toBe(true);
    expect(typeof body.counts.pending).toBe('number');

    // Switch to "Đã xử lý" tab (contains seeded active demo listings)
    await page.click('[data-queue-tab="handled"]');
    await expect(page.locator('[data-queue-tab="handled"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.locator('.adm-qcard').first()).toBeVisible();
    await expect(page.locator('.adm-rev-title')).toBeVisible();
    await expect(page.locator('.adm-check-card')).toBeVisible();
    await expect(page.locator('[data-decision="reject"]')).toBeVisible();
    await expect(page.locator('[data-decision="request_changes"]')).toBeVisible();
    await expect(page.locator('[data-decision="approve"]')).toBeVisible();

    if (process.env.CAPTURE_T23_EVIDENCE === '1') {
      await page.screenshot({ path: 'evidence/T23/chromium-1440-admin-duyet.png', fullPage: false });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: 'evidence/T23/chromium-390-admin-duyet.png', fullPage: false });
    }
  });
});
