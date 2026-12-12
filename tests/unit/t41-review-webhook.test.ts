import { describe, expect, it, vi } from 'vitest';
import { buildReviewWebhookPayload, sendReviewWebhook } from '@/server/review-webhook';

describe('T41 review webhook', () => {
  it('builds exact payload shape', () => {
    const payload = buildReviewWebhookPayload(
      {
        id: 'lst_123',
        public_id: 'PT123456',
        title: 'Phòng trọ mới',
        district: 'Bình Thạnh',
        ward: 'Phường 25',
        price_month: 3_500_000,
        owner_kind: 'self',
        submitted_at: 1_700_000_000,
      },
      'https://phongtrohcm.com/'
    );

    expect(payload).toEqual({
      event: 'listing.pending',
      id: 'lst_123',
      public_id: 'PT123456',
      title: 'Phòng trọ mới',
      district: 'Bình Thạnh',
      ward: 'Phường 25',
      price: 3_500_000,
      owner_kind: 'self',
      submitted_at: '2023-11-14T22:13:20.000Z',
      admin_url: 'https://phongtrohcm.com/admin/duyet',
    });
  });

  it('skips when REVIEW_WEBHOOK_URL or REVIEW_WEBHOOK_SECRET is missing without calling fetch', async () => {
    const fetchMock = vi.fn();
    const payload = buildReviewWebhookPayload(
      {
        id: 'lst_1',
        title: 'Test',
        district: 'Quận 1',
        price_month: 2_000_000,
        owner_kind: 'self',
      },
      'https://phongtrohcm.com'
    );

    const r1 = await sendReviewWebhook({
      env: { REVIEW_WEBHOOK_URL: '', REVIEW_WEBHOOK_SECRET: 'sec' },
      payload,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(r1).toEqual({ sent: false, reason: 'not_configured' });

    const r2 = await sendReviewWebhook({
      env: { REVIEW_WEBHOOK_URL: 'https://example.com/hook', REVIEW_WEBHOOK_SECRET: '' },
      payload,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(r2).toEqual({ sent: false, reason: 'not_configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends POST with Authorization Bearer header and never throws on error', async () => {
    const payload = buildReviewWebhookPayload(
      {
        id: 'lst_2',
        title: 'Test 2',
        district: 'Quận 3',
        price_month: 4_000_000,
        owner_kind: 'partner',
      },
      'https://phongtrohcm.com',
      { test: true }
    );

    const okFetch = vi.fn().mockResolvedValue(new Response('ok', { status: 202 }));
    const res = await sendReviewWebhook({
      env: {
        REVIEW_WEBHOOK_URL: 'https://example.com/hook',
        REVIEW_WEBHOOK_SECRET: 'hook-secret',
      },
      payload,
      fetchImpl: okFetch as unknown as typeof fetch,
    });

    expect(res).toEqual({ sent: true, status: 202 });
    expect(okFetch).toHaveBeenCalledTimes(1);
    const [, init] = okFetch.mock.calls[0]!;
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer hook-secret',
    });

    const warnMock = vi.fn();
    const failFetch = vi.fn().mockRejectedValue(new Error('network timeout'));
    const failRes = await sendReviewWebhook({
      env: {
        REVIEW_WEBHOOK_URL: 'https://example.com/hook',
        REVIEW_WEBHOOK_SECRET: 'hook-secret',
      },
      payload,
      fetchImpl: failFetch as unknown as typeof fetch,
      log: warnMock,
    });
    expect(failRes).toEqual({ sent: false, reason: 'fetch_error' });
    expect(warnMock).toHaveBeenCalledTimes(1);
    expect(warnMock.mock.calls[0]![0]).not.toContain('hook-secret');
    expect(warnMock.mock.calls[0]![0]).not.toContain('https://example.com/hook');
  });
});
