import { expect, test } from '@playwright/test';
import { mintEmulatorIdToken } from '../../src/server/auth';

async function signInAsAdmin(page: import('@playwright/test').Page) {
  const idToken = await mintEmulatorIdToken('+84976701703');
  const res = await page.request.post('/api/v1/auth/session', {
    data: { idToken, mode: 'login' },
  });
  expect(res.status()).toBe(200);
}

test.describe('T23b — Partners admin & public partner page', () => {
  test('non-admin gets 404 on /admin/doi-tac and 401/403 on /api/v1/admin/partners', async ({
    page,
    request,
  }) => {
    expect((await request.get('/admin/doi-tac')).status()).toBe(404);
    expect((await request.get('/admin/tin/moi')).status()).toBe(404);
    expect((await request.get('/api/v1/admin/partners')).status()).toBe(401);

    const mockId = `t23b_landlord_${Date.now()}`;
    await page.goto(`/api/v1/auth/zalo/start?return_to=%2Ftai-khoan&mock=${mockId}`);
    await page.waitForURL(/\/tai-khoan/);

    expect((await page.request.get('/admin/doi-tac')).status()).toBe(404);
    expect((await page.request.get('/api/v1/admin/partners')).status()).toBe(403);
    expect(
      (
        await page.request.post('/api/v1/admin/partners', {
          data: { name: 'Unauthorized Partner' },
        })
      ).status()
    ).toBe(403);
  });

  test('public partner page /nha-tro/minh-trung-royalhomesg & API hide private fields and route to hotline', async ({
    page,
    request,
  }) => {
    // Public API contract & privacy guard
    const apiRes = await request.get('/api/v1/partners/minh-trung-royalhomesg');
    expect(apiRes.status()).toBe(200);
    const apiText = await apiRes.text();
    const apiJson = JSON.parse(apiText) as {
      partner: { public_name: string; badge_label: string };
      contact: { hotline_display: string; zalo_url: string };
      listings: Array<{ id: string }>;
    };

    expect(apiJson.partner.public_name).toBe('Minh Trung Royalhomesg');
    expect(apiJson.partner.badge_label).toBe('Do phongtrohcm.com quản lý');
    expect(apiJson.contact.hotline_display).toBe('0976 701 703');
    expect(apiJson.contact.zalo_url).toBe('https://zalo.me/0976701703');
    expect(apiText).not.toContain('private_phone_e164');
    expect(apiText).not.toContain('private_zalo');
    expect(apiText).not.toContain('private_address');
    expect(apiText).not.toContain('private_note');
    expect(apiText).not.toContain('commission_rate_bp');

    // Public HTML page (mobile 390)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/nha-tro/minh-trung-royalhomesg');
    await expect(page.locator('.pp-title')).toHaveText('Minh Trung Royalhomesg');
    await expect(page.locator('.pp-managed-badge')).toContainText('Do phongtrohcm.com quản lý');
    await expect(page.locator('.pp-notice')).toContainText('0976 701 703');

    // Badge logo size guard (14x14)
    const logoBox = await page.locator('.pp-managed-badge img.badge-logo').boundingBox();
    expect(logoBox).not.toBeNull();
    expect(Math.round(logoBox!.width)).toBe(14);
    expect(Math.round(logoBox!.height)).toBe(14);

    // Sticky bar CTAs route to Nhân's hotline
    await expect(page.getByTestId('partner-cta-zalo')).toHaveAttribute(
      'href',
      'https://zalo.me/0976701703'
    );
    await expect(page.getByTestId('partner-cta-call')).toHaveAttribute('href', 'tel:+84976701703');

    const html = await page.content();
    expect(html).not.toContain('private_phone_e164');
    expect(html).not.toContain('commission_rate_bp');
  });

  test('admin can manage partners, run audited bulk action, export CSV, and open post-on-behalf', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsAdmin(page);

    // Visit /admin/doi-tac
    await page.goto('/admin/doi-tac');
    await expect(page.locator('.adm-page-title')).toHaveText('Nhà trọ đối tác');
    await expect(page.locator('#partners-table-body')).toContainText('Minh Trung Royalhomesg');

    // Create a partner via API with private fields and verify public API still hides them
    const uniqueName = `Đối tác QA ${Date.now()}`;
    const createRes = await page.request.post('/api/v1/admin/partners', {
      data: {
        name: uniqueName,
        display_name: `${uniqueName} Display`,
        intro: 'Phòng trọ mới xây sạch đẹp.',
        private_phone_e164: '+84909998877',
        private_address: '999 Đường Bí Mật, Bình Thạnh',
        commission_rate_bp: null,
      },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as {
      ok: boolean;
      partner: { id: string; slug: string; public_name: string };
    };
    expect(created.ok).toBe(true);
    expect(created.partner.public_name).toBe(`${uniqueName} Display`);

    // Verify public API never leaks private phone or address
    const pubRes = await page.request.get(`/api/v1/partners/${created.partner.slug}`);
    expect(pubRes.status()).toBe(200);
    const pubBody = await pubRes.text();
    expect(pubBody).toContain(`${uniqueName} Display`);
    expect(pubBody).not.toContain('+84909998877');
    expect(pubBody).not.toContain('999 Đường Bí Mật');

    // Detail page loads
    await page.goto(`/admin/doi-tac/${created.partner.id}`);
    await expect(page.locator('.adm-page-title')).toHaveText(`${uniqueName} Display`);
    await expect(page.locator('#pf-private-phone')).toHaveValue('+84909998877');

    // Audited bulk action
    const bulkRes = await page.request.post(`/api/v1/admin/partners/${created.partner.id}/bulk`, {
      data: { action: 'confirm_all' },
    });
    expect(bulkRes.status()).toBe(200);
    const bulkJson = (await bulkRes.json()) as { ok: boolean; audit_id: string };
    expect(bulkJson.ok).toBe(true);
    expect(bulkJson.audit_id).toMatch(/^aud_/);

    // Monthly CSV export
    const csvRes = await page.request.get('/api/v1/admin/partners/report.csv');
    expect(csvRes.status()).toBe(200);
    expect(csvRes.headers()['content-type']).toContain('text/csv');
    expect(await csvRes.text()).toContain('Minh Trung Royalhomesg');

    // Post-on-behalf picker
    await page.goto(`/admin/tin/moi?doi-tac=${created.partner.id}`);
    await expect(page.locator('.adm-page-title')).toHaveText('Đăng tin mới cho đối tác');
    await expect(page.locator('#partner-picker')).toHaveValue(created.partner.id);
  });
});
