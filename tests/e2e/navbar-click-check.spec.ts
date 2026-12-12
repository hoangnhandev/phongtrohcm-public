import { test, expect, type Page } from '@playwright/test';

async function checkPageHealth(page: Page, label: string, issues: string[]) {
  const url = page.url();
  const metrics = await page.evaluate(() => {
    const innerWidth = window.innerWidth;
    const scrollWidth = document.documentElement.scrollWidth;

    const getVisible = (selectors: string[]) => {
      for (const sel of selectors) {
        const els = Array.from(document.querySelectorAll(sel));
        for (const el of els) {
          const r = el.getBoundingClientRect();
          const st = window.getComputedStyle(el);
          if (r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden') {
            return el;
          }
        }
      }
      return null;
    };

    const headerIn = getVisible(['.d-header .in', 'header .topbar', 'header .nav-in', 'header']);
    const bodyEl = getVisible([
      '.col-title-inner',
      '.col-list-pane',
      '.col-title-band',
      'main .home-mobile-pad',
      'main .container',
      'main .wrap',
      'main.sp-main',
      'main.cn-main',
      'main.fav-main',
      'main.acct-main',
      'main.nf-main',
      'main > section',
      'main',
    ]);

    const contentEdgeLeft = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return Math.round(r.left + parseFloat(window.getComputedStyle(el).paddingLeft || '0'));
    };

    return {
      innerWidth,
      scrollWidth,
      hLeft: contentEdgeLeft(headerIn),
      bLeft: contentEdgeLeft(bodyEl),
      hClass: headerIn ? headerIn.className : '',
      bClass: bodyEl ? bodyEl.className : '',
    };
  });

  if (metrics.scrollWidth > metrics.innerWidth) {
    issues.push(
      `[${label}] (${url}) Horizontal overflow: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
    );
  }

  // Note: narrow centered pages (sp-main, fav-main, acct-main, cn-main, nf-main) are intentionally centered (max-width 780-960px)
  const isCenteredNarrow = ['sp-main', 'cn-main', 'fav-main', 'acct-main', 'nf-main'].some((c) =>
    metrics.bClass.includes(c)
  );
  if (!isCenteredNarrow && metrics.hLeft !== null && metrics.bLeft !== null) {
    const leftDiff = Math.abs(metrics.hLeft - metrics.bLeft);
    if (leftDiff > 2) {
      issues.push(
        `[${label}] (${url}) Left-edge alignment mismatch: header(${metrics.hClass})=${metrics.hLeft}px vs body(${metrics.bClass})=${metrics.bLeft}px (diff=${leftDiff}px)`
      );
    }
  }
}

const PUBLIC_AND_OWNER_ROUTES = [
  '/',
  '/phong-tro',
  '/phong-tro/quan-1',
  '/phong-tro/quan-1/duoi-3-trieu',
  '/gan-truong',
  '/cach-xac-minh',
  '/yeu-thich',
  '/tai-khoan',
  '/ky-gui',
  '/gioi-thieu',
  '/lien-he',
  '/dieu-khoan',
  '/chinh-sach-bao-mat',
  '/quy-dinh-dang-tin',
  '/tranh-lua-coc',
  '/huong-dan/tranh-lua-coc',
  '/cam-nang',
  '/chu-nha',
  '/chu-nha/otp',
  '/chu-nha/phong',
  '/chu-nha/dang-tin',
  '/dat-lich/thanh-cong',
  '/404-not-found-test',
];

test.describe('Navbar & Full-Site Route Audit', () => {
  test('Desktop 1440x900: navbar click-through + all public/owner routes', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const issues: string[] = [];
    const consoleErrors: string[] = [];
    const httpErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error' && !page.url().includes('/404-not-found-test')) {
        consoleErrors.push(`${page.url()}: ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(`${page.url()}: pageerror ${err.message}`);
    });
    page.on('response', (res) => {
      const url = res.url();
      if (res.status() >= 400 && !url.includes('favicon') && !url.includes('/404-not-found-test')) {
        httpErrors.push(`${res.status()} ${url}`);
      }
    });

    // 1. Click all desktop navbar links
    const navLinks = [
      { label: 'Tìm phòng', selector: '.d-header a:visible', text: 'Tìm phòng' },
      { label: 'Gần trường', selector: '.d-header a:visible', text: 'Gần trường' },
      { label: 'Theo quận', selector: '.d-header a:visible', text: 'Theo quận' },
      { label: 'Cách xác minh', selector: '.d-header a:visible', text: 'Cách xác minh' },
      { label: 'Yêu thích', selector: '.d-header a[href*="/yeu-thich"]:visible' },
      { label: 'Tài khoản', selector: '.d-header a[href*="/tai-khoan"]:visible, .d-header a[href*="/chu-nha"]:visible' },
      { label: '+ Đăng phòng miễn phí', selector: '.d-header a[href*="/dang-tin"]:visible, .d-header a[href*="/dang-phong"]:visible' },
    ];

    for (const item of navLinks) {
      await page.goto('/', { waitUntil: 'networkidle' });
      const loc = item.text
        ? page.locator(item.selector).filter({ hasText: item.text }).first()
        : page.locator(item.selector).first();
      await expect(loc, `Navbar link "${item.label}" should be visible`).toBeVisible();
      await loc.click();
      await page.waitForLoadState('networkidle');
      await checkPageHealth(page, `Desktop Nav: ${item.label}`, issues);
    }

    // 2. Visit all public & owner routes
    for (const route of PUBLIC_AND_OWNER_ROUTES) {
      await page.goto(route, { waitUntil: 'networkidle' });
      await checkPageHealth(page, `Desktop Route: ${route}`, issues);
    }

    expect(httpErrors, `HTTP errors: ${httpErrors.join('; ')}`).toEqual([]);
    expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(issues, `Layout/alignment issues:\n${issues.join('\n')}`).toEqual([]);
  });

  test('Mobile 390x844: navbar/tabbar click-through + all public/owner routes', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const issues: string[] = [];
    const consoleErrors: string[] = [];
    const httpErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error' && !page.url().includes('/404-not-found-test')) {
        consoleErrors.push(`${page.url()}: ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(`${page.url()}: pageerror ${err.message}`);
    });
    page.on('response', (res) => {
      const url = res.url();
      if (res.status() >= 400 && !url.includes('favicon') && !url.includes('/404-not-found-test')) {
        httpErrors.push(`${res.status()} ${url}`);
      }
    });

    // 1. Click all bottom tabbar links
    await page.goto('/', { waitUntil: 'networkidle' });
    const tabbarLinks = page.locator('.tabbar a:visible, nav.tabbar a:visible');
    const count = await tabbarLinks.count();
    for (let i = 0; i < count; i++) {
      await page.goto('/', { waitUntil: 'networkidle' });
      const link = page.locator('.tabbar a:visible, nav.tabbar a:visible').nth(i);
      const text = (await link.textContent())?.trim() || `tab-${i}`;
      await link.click();
      await page.waitForLoadState('networkidle');
      await checkPageHealth(page, `Mobile Tabbar: ${text}`, issues);
    }

    // 2. Visit all public & owner routes
    for (const route of PUBLIC_AND_OWNER_ROUTES) {
      await page.goto(route, { waitUntil: 'networkidle' });
      await checkPageHealth(page, `Mobile Route: ${route}`, issues);
    }

    expect(httpErrors, `HTTP errors: ${httpErrors.join('; ')}`).toEqual([]);
    expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(issues, `Layout/alignment issues:\n${issues.join('\n')}`).toEqual([]);
  });
});
