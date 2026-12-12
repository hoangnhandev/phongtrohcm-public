import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const ROUTES = [
  '/',
  '/phong-tro',
  '/gan-truong',
  '/cam-nang',
  '/cach-xac-minh',
  '/yeu-thich',
  '/tai-khoan',
  '/trang-khong-ton-tai-t34',
];

const WIDTHS = [390, 1024, 1280, 1440] as const;

for (const width of WIDTHS) {
  test.describe(`T34 layout & header at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const route of ROUTES) {
      test(`${route} has no horizontal overflow and valid header`, async ({ page }) => {
        await page.goto(route, { waitUntil: 'domcontentloaded' });

        const overflow = await page.evaluate(() => {
          return document.documentElement.scrollWidth > document.documentElement.clientWidth;
        });
        expect(overflow, `Horizontal overflow on ${route} at ${width}px`).toBe(false);

        if (width >= 1024) {
          const headerCheck = await page.evaluate(() => {
            const header = document.querySelector('header.d-header');
            if (!header) return { ok: false, reason: 'missing .d-header' };
            const logo = header.querySelector('.brand img') as HTMLImageElement | null;
            if (!logo) return { ok: false, reason: 'missing logo' };
            const logoRect = logo.getBoundingClientRect();
            if (logoRect.width < 120) {
              return { ok: false, reason: `logo width ${logoRect.width} < 120` };
            }
            const navLinks = Array.from(header.querySelectorAll('.d-nav a'));
            if (navLinks.length < 5) {
              return { ok: false, reason: `expected >=5 nav links, got ${navLinks.length}` };
            }
            const hasGuide = navLinks.some((a) => a.getAttribute('href') === '/cam-nang');
            if (!hasGuide) return { ok: false, reason: 'missing Cẩm nang link' };

            for (const link of navLinks) {
              const range = document.createRange();
              range.selectNodeContents(link);
              const rects = range.getClientRects();
              if (rects.length > 1) {
                return { ok: false, reason: `nav link "${link.textContent?.trim()}" wrapped (${rects.length} rects)` };
              }
            }
            return { ok: true, reason: '' };
          });
          expect(headerCheck.ok, `${route} @ ${width}px: ${headerCheck.reason}`).toBe(true);
        }
      });
    }
  });
}

test('/phong-tro hub has index,follow and is in sitemap-pages.xml', async ({ page, request }) => {
  await page.goto('/phong-tro', { waitUntil: 'domcontentloaded' });
  const robots = await page.locator('meta[name="robots"]').getAttribute('content');
  expect(robots?.replace(/\s+/g, '')).toBe('index,follow');

  const sitemapRes = await request.get('/sitemap-pages.xml');
  expect(sitemapRes.status()).toBe(200);
  const xml = await sitemapRes.text();
  expect(xml).toContain('https://phongtrohcm.com/phong-tro');
});

test('listing cost-row labels are single-line at 1024px', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto('/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01', {
    waitUntil: 'domcontentloaded',
  });
  const wrappedLabels = await page.evaluate(() => {
    const labels = Array.from(document.querySelectorAll('.detail-costs-sec .cost-name'));
    return labels
      .map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return { text: el.textContent?.trim() ?? '', rects: range.getClientRects().length };
      })
      .filter((item) => item.rects > 1);
  });
  expect(wrappedLabels).toEqual([]);
});

for (const w of [1024, 1280, 1440] as const) {
  test(`/gan-truong district cards contain school cards at ${w}px`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto('/gan-truong', { waitUntil: 'domcontentloaded' });
    const result = await page.evaluate((width) => {
      const grid = document.querySelector('.schools-groups');
      const gridWidth = grid ? grid.getBoundingClientRect().width : 0;
      const groups = Array.from(document.querySelectorAll('.school-group'));
      const overflows: string[] = [];
      for (const group of groups) {
        const gRect = group.getBoundingClientRect();
        const cards = Array.from(group.querySelectorAll('.school-card'));
        for (const card of cards) {
          const cRect = card.getBoundingClientRect();
          if (cRect.left < gRect.left - 1 || cRect.right > gRect.right + 1) {
            overflows.push(`${card.textContent?.trim()}: card[${cRect.left},${cRect.right}] vs group[${gRect.left},${gRect.right}]`);
          }
        }
      }
      return { gridWidth, overflows, width };
    }, w);
    if (w === 1440) {
      expect(result.gridWidth).toBeGreaterThanOrEqual(1100);
    }
    expect(result.overflows).toEqual([]);
  });
}

test('L13: /cam-nang/[slug] wide table scrolls inside .md-table-wrap without 390px overflow', async ({ page }) => {
  execFileSync('pnpm', ['cam-nang:publish', '--', '--only', 'mau-cam-nang-khu-vuc-binh-thanh'], {
    stdio: 'inherit',
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/cam-nang/mau-cam-nang-khu-vuc-binh-thanh', { waitUntil: 'domcontentloaded' });

  const metrics = await page.evaluate(() => {
    const wrap = document.querySelector('.md-table-wrap') as HTMLElement | null;
    if (!wrap) {
      throw new Error('missing .md-table-wrap on fixture article');
    }
    const style = window.getComputedStyle(wrap);
    return {
      docScrollWidth: document.documentElement.scrollWidth,
      overflowX: style.overflowX,
      wrapScrollWidth: wrap.scrollWidth,
      wrapClientWidth: wrap.clientWidth,
    };
  });

  expect(metrics.docScrollWidth).toBeLessThanOrEqual(390);
  expect(metrics.overflowX).toBe('auto');
  expect(metrics.wrapScrollWidth).toBeGreaterThan(metrics.wrapClientWidth);
});
