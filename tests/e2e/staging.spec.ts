import { expect, test } from '@playwright/test';

const L1_TO_L4_TITLES = [
  'Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech',
  'Studio 25 m² có ban công, bếp riêng, nội thất đầy đủ',
  'Phòng 18 m² WC riêng, giờ tự do, hợp sinh viên',
  'Nhà trọ mới xây, phòng 20 m², máy lạnh, có bảo vệ',
] as const;

test.describe('T05 staging demo listings & noindex', () => {
  test('GET /robots.txt disallows all and X-Robots-Tag is noindex, nofollow in staging', async ({
    request,
  }) => {
    const robotsRes = await request.get('/robots.txt');
    expect(robotsRes.status()).toBe(200);
    expect(robotsRes.headers()['x-robots-tag']).toBe('noindex, nofollow');
    const body = await robotsRes.text();
    expect(body).toContain('User-agent: *');
    expect(body).toContain('Disallow: /');

    const homeRes = await request.get('/');
    expect(homeRes.status()).toBe(200);
    expect(homeRes.headers()['x-robots-tag']).toBe('noindex, nofollow');
  });

  test('Home page displays L1-L4 demo listings with Ảnh minh hoạ labels', async ({ page }) => {
    await page.goto('/');

    for (const title of L1_TO_L4_TITLES) {
      await expect(page.getByText(title).first()).toBeVisible();
    }

    await expect(page.getByText('Ảnh minh hoạ').first()).toBeVisible();
    await expect(page.getByText('Do phongtrohcm.com quản lý').first()).toBeVisible();
  });

  test('Partner listing detail shows Nhân hotline and never exposes partner private phone', async ({
    page,
    request,
  }) => {
    await page.goto('/');
    await page.getByText(L1_TO_L4_TITLES[0]).click();
    await expect(page).toHaveURL(/\/phong\/.*-DEMO01$/);

    await expect(page.locator('h1')).toContainText(L1_TO_L4_TITLES[0]);
    await expect(page.getByText('Ảnh minh hoạ').first()).toBeVisible();
    await expect(page.getByRole('link', { name: /0976 701 703/ })).toBeVisible();

    const html = await page.content();
    expect(html).not.toContain('private_phone');

    // Verify media proxy serves the stand-in image with immutable cache header
    const mediaRes = await request.get('/media/l/lst_demo_01/pho_demo_01.webp');
    expect(mediaRes.status()).toBe(200);
    expect(mediaRes.headers()['content-type']).toContain('image/webp');
    expect(mediaRes.headers()['cache-control']).toContain('immutable');

    // Verify sized key fallback works and private verification docs are blocked
    const sizedRes = await request.get('/media/l/lst_demo_01/pho_demo_01-960.webp');
    expect(sizedRes.status()).toBe(200);
    expect(sizedRes.headers()['cache-control']).toContain('immutable');

    const privateRes = await request.get('/media/private/v/usr_1/id_1.webp');
    expect(privateRes.status()).toBe(404);

    // Verify detail gallery image has 480w / 960w / 1600w srcset
    const detailImg = page.locator('[data-gallery-main-img]');
    const detailSrcset = await detailImg.getAttribute('srcset');
    expect(detailSrcset).toContain('480w');
    expect(detailSrcset).toContain('960w');
    expect(detailSrcset).toContain('1600w');
  });

  test('Home listing cards render responsive 480w/960w/1600w srcset', async ({ page }) => {
    await page.goto('/');
    const cardImg = page.locator('.lcard img[srcset]').first();
    await expect(cardImg).toBeVisible();
    const srcset = await cardImg.getAttribute('srcset');
    expect(srcset).toContain('480w');
    expect(srcset).toContain('960w');
    expect(srcset).toContain('1600w');
  });

  test('Partner page /nha-tro/minh-trung-royalhomesg lists partner listings with hotline CTA', async ({
    page,
  }) => {
    await page.goto('/nha-tro/minh-trung-royalhomesg');
    await expect(page.locator('h1')).toContainText('Minh Trung Royalhomesg');
    await expect(page.getByRole('link', { name: /0976 701 703/ })).toBeVisible();

    for (const title of L1_TO_L4_TITLES) {
      await expect(page.getByText(title).first()).toBeVisible();
    }
  });

  test('GET /api/v1/listings filters by area=binh-thanh and sorts by gia-tang', async ({
    request,
  }) => {
    const res = await request.get('/api/v1/listings?area=binh-thanh&sort=gia-tang');
    expect(res.status()).toBe(200);
    expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow');

    const body = (await res.json()) as {
      items: Array<{
        public_id: string;
        title: string;
        price_month: number;
        area_slug: string;
      }>;
      next_cursor: string | null;
      stats: { count: number; median_price: number | null; histogram: Record<string, number> } | null;
    };

    expect(body.items.length).toBeGreaterThanOrEqual(2);
    const publicIds = body.items.map((i) => i.public_id);
    expect(publicIds).toContain('DEMO01');
    expect(publicIds).toContain('DEMO02');

    for (let i = 1; i < body.items.length; i++) {
      expect(body.items[i]!.price_month).toBeGreaterThanOrEqual(body.items[i - 1]!.price_month);
    }

    expect(body.stats).not.toBeNull();
    expect(body.stats?.count).toBe(0); // demo listings excluded from public area stats
  });
});
