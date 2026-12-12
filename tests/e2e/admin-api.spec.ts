import { expect, test } from '@playwright/test';

const adminToken = process.env.ADMIN_API_TOKEN;

test.describe('T41 Admin API', () => {
  test('GET /api/admin/whoami without token returns 401 or 503', async ({ request }) => {
    const res = await request.get('/api/admin/whoami');
    expect([401, 503]).toContain(res.status());
    expect(res.headers()['x-request-id']).toBeTruthy();
  });

  test('GET /api/admin/whoami and /listings?status=pending with token', async ({ request }) => {
    test.skip(!adminToken, 'ADMIN_API_TOKEN not set in test environment');

    const whoami = await request.get('/api/admin/whoami', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(whoami.status()).toBe(200);
    const whoamiJson = (await whoami.json()) as { ok: boolean; endpoints: string[] };
    expect(whoamiJson.ok).toBe(true);
    expect(Array.isArray(whoamiJson.endpoints)).toBe(true);

    const listRes = await request.get('/api/admin/listings?status=pending', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(listRes.status()).toBe(200);
    const listJson = (await listRes.json()) as { items: unknown[] };
    expect(Array.isArray(listJson.items)).toBe(true);
  });
});
