import { expect, test } from '@playwright/test';
import { mintEmulatorIdToken } from '../../src/server/auth';

async function signInAsAdmin(page: import('@playwright/test').Page) {
  const idToken = await mintEmulatorIdToken('+84976701703');
  const res = await page.request.post('/api/v1/auth/session', {
    data: { idToken, mode: 'login' },
  });
  expect(res.status()).toBe(200);
}

test.describe('T25 — Admin CRM board', () => {
  test('non-admin gets 404 on /admin/crm and 401/403 on /api/v1/admin/leads', async ({
    page,
    request,
  }) => {
    expect((await request.get('/admin/crm')).status()).toBe(404);
    expect((await request.get('/api/v1/admin/leads')).status()).toBe(401);

    const mockId = `t25_landlord_${Date.now()}`;
    await page.goto(`/api/v1/auth/zalo/start?return_to=%2Ftai-khoan&mock=${mockId}`);
    await page.waitForURL(/\/tai-khoan/);

    expect((await page.request.get('/admin/crm')).status()).toBe(404);
    expect((await page.request.get('/api/v1/admin/leads')).status()).toBe(403);
    expect(
      (
        await page.request.post('/api/v1/admin/leads', {
          data: { tenant_name: 'Unauthorized', tenant_phone: '0909123456' },
        })
      ).status()
    ).toBe(403);
  });

  test('admin can create lead, add note, move to closed_won with commission, and verify append-only crm_events', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsAdmin(page);

    await page.goto('/admin/crm');
    await expect(page.locator('.adm-page-title')).toHaveText('Lead và CRM');

    // 4 KPI cells + 4 Kanban columns
    await expect(page.locator('.crm-kpi-cell')).toHaveCount(4);
    await expect(page.locator('.crm-col')).toHaveCount(4);
    await expect(page.locator('#crm-search-input')).toHaveAttribute('spellcheck', 'false');

    // Open Add Lead modal and create a manual lead
    const uniqueName = `Khách T25 ${Date.now().toString().slice(-4)}`;
    await page.click('#crm-add-lead-btn');
    await expect(page.locator('#crm-add-backdrop')).toBeVisible();
    await page.fill('#crm-add-name', uniqueName);
    await page.fill('#crm-add-phone', '0909123456');
    await page.fill('#crm-add-message', 'Gọi lại trước 16:00');
    await page.click('#crm-add-form button[type="submit"]');

    await page.waitForLoadState('networkidle');
    const createdCard = page.locator('.crm-card', { hasText: uniqueName }).first();
    await expect(createdCard).toBeVisible();
    const leadId = await createdCard.getAttribute('data-lead-id');
    expect(leadId).toBeTruthy();

    // Click card to open detail drawer
    await createdCard.click();
    await expect(page.locator('#crm-detail-backdrop')).toBeVisible();
    await expect(page.locator('#crm-detail-title')).toHaveText(uniqueName);

    // Add a note (append-only)
    await page.fill('#crm-note-input', 'Khách hẹn xem chiều mai');
    await page.click('#crm-note-form button[type="submit"]');
    await expect(page.locator('#crm-detail-timeline')).toContainText('Khách hẹn xem chiều mai');

    // Move stage to closed_won with commission_amount
    await page.selectOption('#crm-stage-select', 'closed_won');
    await expect(page.locator('#crm-commission-wrap')).toBeVisible();
    await page.fill('#crm-commission-input', '1500000');
    await page.fill('#crm-stage-note-input', 'Đã ký HĐ 12 tháng');
    await page.click('#crm-stage-form button[type="submit"]');

    await page.waitForLoadState('networkidle');

    // Verify card is now in "Đã chốt" column
    const closedCol = page.locator('.crm-col[data-crm-col="closed"]');
    await expect(closedCol.locator('.crm-card', { hasText: uniqueName })).toBeVisible();
    await expect(closedCol.locator('.crm-card', { hasText: uniqueName })).toContainText('1.500.000');

    // Verify no update/delete API exists for crm_events
    const delRes = await page.request.delete(`/api/v1/admin/crm-events/any`);
    expect(delRes.status()).toBe(404);
    const patchRes = await page.request.patch(`/api/v1/admin/crm-events/any`, {
      data: { note: 'tamper' },
    });
    expect(patchRes.status()).toBe(404);

    // Verify viewings view loads cleanly
    await page.goto('/admin/crm?view=viewings');
    await expect(page.locator('.adm-page-title')).toHaveText('Lịch xem');
    await expect(page.locator('.crm-table')).toBeVisible();
  });
});
