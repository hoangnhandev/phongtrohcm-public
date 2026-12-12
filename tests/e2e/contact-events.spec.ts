import { expect, test } from '@playwright/test';

const DETAIL_URL = '/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01';

test.describe('T13 contact click logging & partner phone guard', () => {
  test('logs view once per day (cookie dedupe) and logs Zalo/Call clicks via /api/v1/events', async ({
    page,
  }) => {
    const events: Array<{ type: string; listingId?: string }> = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/v1/events') && req.method() === 'POST') {
        try {
          const parsed = JSON.parse(req.postData() ?? '{}') as {
            type?: string;
            listingId?: string;
          };
          if (parsed.type) {
            events.push({ type: parsed.type, listingId: parsed.listingId });
          }
        } catch {
          // ignore
        }
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    const viewReqPromise = page.waitForRequest(
      (req) => req.url().includes('/api/v1/events') && req.method() === 'POST'
    );
    await page.goto(DETAIL_URL, { waitUntil: 'networkidle' });
    await viewReqPromise;

    expect(events.filter((e) => e.type === 'view')).toHaveLength(1);

    // Reloading the same day should NOT send a second view beacon (cookie dedupe)
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    expect(events.filter((e) => e.type === 'view')).toHaveLength(1);

    // Verify Zalo and Call hrefs point to phongtrohcm.com hotline (0976 701 703)
    const zaloLink = page.locator('.d-cta-row a[data-contact-event="zalo_click"]');
    const callLink = page.locator('.d-cta-row a[data-contact-event="call_click"]');
    await expect(zaloLink).toHaveAttribute('href', 'https://zalo.me/0976701703');
    await expect(callLink).toHaveAttribute('href', 'tel:+84976701703');

    // Prevent external navigation while verifying click fires sendBeacon
    await page.evaluate(() => {
      document.querySelectorAll<HTMLAnchorElement>('[data-contact-event]').forEach((a) => {
        a.addEventListener('click', (e) => e.preventDefault());
      });
    });

    const zaloReqPromise = page.waitForRequest(
      (req) =>
        req.url().includes('/api/v1/events') &&
        req.method() === 'POST' &&
        (req.postData() ?? '').includes('zalo_click')
    );
    await zaloLink.click();
    await zaloReqPromise;

    const callReqPromise = page.waitForRequest(
      (req) =>
        req.url().includes('/api/v1/events') &&
        req.method() === 'POST' &&
        (req.postData() ?? '').includes('call_click')
    );
    await callLink.click();
    await callReqPromise;

    expect(events.some((e) => e.type === 'zalo_click')).toBe(true);
    expect(events.some((e) => e.type === 'call_click')).toBe(true);
  });

  test('POST /api/v1/events deduplicates per visitor per day and partner phone never leaks', async ({
    request,
  }) => {
    const listingsRes = await request.get('/api/v1/listings');
    expect(listingsRes.status()).toBe(200);
    const listingsText = await listingsRes.text();
    const listingsJson = JSON.parse(listingsText) as { items: Array<{ id: string }> };
    const firstId = listingsJson.items[0]?.id;
    expect(firstId).toBeTruthy();

    const uniqueVid = `e2e_${Date.now()}`;
    const res1 = await request.post('/api/v1/events', {
      headers: {
        'content-type': 'text/plain;charset=UTF-8',
        cookie: `pthcm_vid=${uniqueVid}`,
      },
      data: JSON.stringify({ type: 'zalo_click', listingId: firstId }),
    });
    expect(res1.status()).toBe(200);
    expect(await res1.json()).toMatchObject({ ok: true, recorded: 1, deduped: 0 });

    const res2 = await request.post('/api/v1/events', {
      headers: {
        'content-type': 'application/json',
        cookie: `pthcm_vid=${uniqueVid}`,
      },
      data: JSON.stringify({ type: 'zalo_click', listingId: firstId }),
    });
    expect(res2.status()).toBe(200);
    expect(await res2.json()).toMatchObject({ ok: true, recorded: 0, deduped: 1 });

    // Partner private phone guard on public HTML and JSON
    const detailHtml = await (await request.get(DETAIL_URL)).text();
    const partnerHtml = await (await request.get('/nha-tro/minh-trung-royalhomesg')).text();
    for (const body of [detailHtml, partnerHtml, listingsText]) {
      expect(body).not.toContain('private_phone');
    }
  });
});
