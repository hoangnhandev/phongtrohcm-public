import { describe, expect, it, vi } from 'vitest';
import { apiApp } from '@/server/app';
import { AuthError, exchangeZaloCodeForProfile, isZaloRelayAvailable } from '@/server/auth';

describe('T39: exchangeZaloCodeForProfile', () => {
  const baseOpts = {
    code: 'secret_auth_code_123',
    codeVerifier: 'secret_verifier_456',
    appId: 'app_id_1',
    appSecret: 'super_secret_key_789',
  };

  it('classifies HTTP 200 with error body as ZALO_CODE_INVALID without retrying and logs no secrets', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: -14014,
          error_name: 'Invalid authorization code',
          error_reason: 'Authorization code expired or already used',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      await expect(
        exchangeZaloCodeForProfile({ ...baseOpts, fetchImpl: fetchMock as unknown as typeof fetch })
      ).rejects.toMatchObject({
        status: 502,
        code: 'ZALO_CODE_INVALID',
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const logged = errorSpy.mock.calls[0]?.join(' ') ?? '';
      expect(logged).toContain('-14014');
      expect(logged).not.toContain(baseOpts.code);
      expect(logged).not.toContain(baseOpts.codeVerifier);
      expect(logged).not.toContain(baseOpts.appSecret);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('retries once on network error and succeeds on second attempt', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'tok_abc' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'z123', name: 'Nguyen Van A' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const profile = await exchangeZaloCodeForProfile({
      ...baseOpts,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(profile).toEqual({ id: 'z123', name: 'Nguyen Van A' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('throws ZALO_UPSTREAM when token endpoint times out twice', async () => {
    const timeoutErr = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const fetchMock = vi.fn().mockRejectedValue(timeoutErr);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      await expect(
        exchangeZaloCodeForProfile({ ...baseOpts, fetchImpl: fetchMock as unknown as typeof fetch })
      ).rejects.toMatchObject({
        status: 502,
        code: 'ZALO_UPSTREAM',
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('throws ZALO_UPSTREAM when token endpoint returns 5xx twice', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      await expect(
        exchangeZaloCodeForProfile({ ...baseOpts, fetchImpl: fetchMock as unknown as typeof fetch })
      ).rejects.toBeInstanceOf(AuthError);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe('T39: /api/v1/auth/zalo route error handling', () => {
  const mockEnv = {
    APP_ENV: 'local',
    ZALO_APP_ID: '3243069111387375566',
    FEATURE_ZALO_LOGIN: '1',
    DB: {} as D1Database,
  };

  it('redirects browser navigation on callback with missing state cookie to /dang-nhap', async () => {
    const res = await apiApp.request(
      'http://127.0.0.1:4321/api/v1/auth/zalo/callback?code=abc&state=xyz',
      {
        headers: { Accept: 'text/html,application/xhtml+xml' },
      },
      mockEnv as never
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/dang-nhap?error=zalo_state_invalid');
  });

  it('returns JSON error for API callers (Accept: application/json) on callback with missing state cookie', async () => {
    const res = await apiApp.request(
      'http://127.0.0.1:4321/api/v1/auth/zalo/callback?code=abc&state=xyz',
      {
        headers: { Accept: 'application/json' },
      },
      mockEnv as never
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('ZALO_STATE_MISSING');
  });

  it('redirects browser navigation on /start when feature is disabled to /dang-nhap', async () => {
    const res = await apiApp.request(
      'http://127.0.0.1:4321/api/v1/auth/zalo/start?return_to=%2Fyeu-thich',
      {
        headers: { Accept: 'text/html' },
      },
      { ...mockEnv, FEATURE_ZALO_LOGIN: '0' } as never
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/dang-nhap?error=zalo_error&return_to=%2Fyeu-thich');
  });
});

describe('T39b: isZaloRelayAvailable', () => {
  it('succeeds for slow-but-OK response (> 800ms, < 4000ms)', async () => {
    const fetchMock = vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(() => resolve(new Response('ok', { status: 200 })), 900);
          init?.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(init.signal?.reason ?? new DOMException('Aborted', 'TimeoutError'));
          });
        })
    );

    const ok = await isZaloRelayAvailable({
      relayUrl: 'https://relay-slow-ok.example.com',
      relaySecret: 'secret_relay',
      appEnv: 'production',
      fetchImpl: fetchMock as unknown as typeof fetch,
      nowMs: 1_000_000,
    });

    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries once on timeout and returns true when second attempt succeeds', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Timeout', 'TimeoutError'))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    const ok = await isZaloRelayAvailable({
      relayUrl: 'https://relay-retry-ok.example.com',
      relaySecret: 'secret_relay',
      appEnv: 'production',
      fetchImpl: fetchMock as unknown as typeof fetch,
      nowMs: 2_000_000,
    });

    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns false after two consecutive failures and expires failure cache after 3s', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('network error'))
      .mockRejectedValueOnce(new TypeError('network error'))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    const t0 = 3_000_000;
    const first = await isZaloRelayAvailable({
      relayUrl: 'https://relay-fail-ttl.example.com',
      relaySecret: 'secret_relay',
      appEnv: 'production',
      fetchImpl: fetchMock as unknown as typeof fetch,
      nowMs: t0,
    });
    expect(first).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Still cached as false at t0 + 2999ms
    const cached = await isZaloRelayAvailable({
      relayUrl: 'https://relay-fail-ttl.example.com',
      relaySecret: 'secret_relay',
      appEnv: 'production',
      fetchImpl: fetchMock as unknown as typeof fetch,
      nowMs: t0 + 2_999,
    });
    expect(cached).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Expired at t0 + 3001ms -> re-probes and succeeds
    const afterExpiry = await isZaloRelayAvailable({
      relayUrl: 'https://relay-fail-ttl.example.com',
      relaySecret: 'secret_relay',
      appEnv: 'production',
      fetchImpl: fetchMock as unknown as typeof fetch,
      nowMs: t0 + 3_001,
    });
    expect(afterExpiry).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('caches success for 60s', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('ok', { status: 200 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));

    const t0 = 4_000_000;
    expect(
      await isZaloRelayAvailable({
        relayUrl: 'https://relay-ok-ttl.example.com',
        relaySecret: 'secret_relay',
        appEnv: 'production',
        fetchImpl: fetchMock as unknown as typeof fetch,
        nowMs: t0,
      })
    ).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Still cached at t0 + 59_999ms
    expect(
      await isZaloRelayAvailable({
        relayUrl: 'https://relay-ok-ttl.example.com',
        relaySecret: 'secret_relay',
        appEnv: 'production',
        fetchImpl: fetchMock as unknown as typeof fetch,
        nowMs: t0 + 59_999,
      })
    ).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Expired at t0 + 60_001ms
    expect(
      await isZaloRelayAvailable({
        relayUrl: 'https://relay-ok-ttl.example.com',
        relaySecret: 'secret_relay',
        appEnv: 'production',
        fetchImpl: fetchMock as unknown as typeof fetch,
        nowMs: t0 + 60_001,
      })
    ).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
