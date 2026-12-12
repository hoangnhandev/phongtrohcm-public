import { expect, test } from '@playwright/test';

test.describe('T36: guest banner & header auth flash (#70)', () => {
  test('logged-in user never sees guest banner or Đăng nhập in header on /yeu-thich', async ({
    page,
    request,
  }, testInfo) => {
    // Sign in via dev/emulator OTP endpoint
    const loginRes = await request.post('/api/v1/auth/otp/verify', {
      data: {
        phone: '0976701703',
        code: '123456',
      },
    });
    if (!loginRes.ok()) {
      // Fallback: skip if emulator auth is not enabled in this environment
      test.skip(true, `Auth emulator unavailable (${loginRes.status()})`);
      return;
    }

    const sessionRes = await request.get('/api/v1/session');
    const sessionJson = (await sessionRes.json()) as { authenticated?: boolean };
    expect(sessionJson.authenticated).toBe(true);

    // Install MutationObserver before any page JS runs
    await page.addInitScript(() => {
      (window as unknown as Record<string, unknown>).__t36 = {
        sawGuestBanner: false,
        sawLoginText: false,
      };

      const check = () => {
        const state = (window as unknown as Record<string, { sawGuestBanner: boolean; sawLoginText: boolean }>).__t36;
        if (!state) return;

        const banner = document.querySelector<HTMLElement>('[data-guest-only]');
        if (banner && !banner.hidden) {
          const style = window.getComputedStyle(banner);
          const rect = banner.getBoundingClientRect();
          if (style.display !== 'none' && style.visibility !== 'hidden' && rect.height > 0) {
            state.sawGuestBanner = true;
          }
        }

        const headerLinks = document.querySelectorAll<HTMLAnchorElement>(
          'header a[href="/tai-khoan"], .d-header a[href="/tai-khoan"]'
        );
        for (const link of headerLinks) {
          if (link.textContent?.trim() === 'Đăng nhập') {
            state.sawLoginText = true;
          }
        }
      };

      const observer = new MutationObserver(check);
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'style', 'class'],
      });
      document.addEventListener('DOMContentLoaded', check);
    });

    page.on('domcontentloaded', async () => {
      await page.screenshot({
        path: `evidence/T35/t36-logged-in-domcontentloaded-${testInfo.project.name}.png`,
      });
    });

    const response = await page.goto('/yeu-thich');
    expect(response?.status()).toBe(200);
    const html = await response?.text();
    expect(html).not.toContain('data-guest-only');

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    const result = await page.evaluate(
      () => (window as unknown as Record<string, { sawGuestBanner: boolean; sawLoginText: boolean }>).__t36
    );
    expect(result?.sawGuestBanner).toBe(false);
    expect(result?.sawLoginText).toBe(false);
  });

  test('guest user sees guest banner, Đăng nhập in header, and immediate tab counts', async ({
    page,
  }, testInfo) => {
    await page.addInitScript(() => {
      localStorage.setItem('ptc_fav', JSON.stringify([{ id: 'lst_1', slug: 'p1', title: 'Test' }]));
      localStorage.setItem('ptc_bookings', JSON.stringify([{ id: 'bk_1' }]));
    });

    await page.goto('/yeu-thich', { waitUntil: 'networkidle' });
    await expect(page.locator('[data-guest-only]')).toBeVisible();
    await expect(page.locator('[data-fav-tab="saved"]')).toContainText('Đã lưu (1)');

    await page.screenshot({
      path: `evidence/T35/t36-guest-${testInfo.project.name}.png`,
    });
  });
});
