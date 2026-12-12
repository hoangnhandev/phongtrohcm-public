import { expect, test } from '@playwright/test';
import { mintEmulatorIdToken } from '../../src/server/auth';

async function signInAsAdmin(page: import('@playwright/test').Page) {
  const idToken = await mintEmulatorIdToken('+84976701703');
  const res = await page.request.post('/api/v1/auth/session', {
    data: { idToken, mode: 'login' },
  });
  expect(res.status()).toBe(200);
}

async function readSidebarBadges(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const out: Record<string, string> = {};
    document.querySelectorAll<HTMLElement>('[data-nav-badge]').forEach((el) => {
      const key = el.dataset.navBadge || '';
      out[key] = (el.textContent || '').trim();
    });
    return out;
  });
}

test.describe('Staging UI audit fixes (all 12 groups)', () => {
  test('desktop 1920 & 1440: admin padding, alignment, sidebar badges, filter=managed, highlight sync, copy', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('/favicon')) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await signInAsAdmin(page);

    for (const vp of [
      { width: 1920, height: 1080 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);

      // Group 1: outer padding (24px) aligned with topbar on 6 admin pages
      const paddedRoutes: Array<{ path: string; selector: string }> = [
        { path: '/admin/so-lieu', selector: '.ops-grid' },
        { path: '/admin/crm', selector: '.crm-wrap' },
        { path: '/admin/crm?view=viewings', selector: '.crm-wrap' },
        { path: '/admin/dang-cheo', selector: '.ops-grid' },
        { path: '/admin/bao-cao', selector: '.ops-grid' },
        { path: '/admin/cai-dat', selector: '.ops-grid' },
      ];

      let expectedBadges: Record<string, string> | null = null;

      for (const route of paddedRoutes) {
        await page.goto(route.path, { waitUntil: 'networkidle' });
        const metrics = await page.evaluate((sel) => {
          const topbar = document.querySelector('.adm-topbar')!;
          const title = document.querySelector('.adm-page-title')!;
          const wrap = document.querySelector(sel)!;
          const child = Array.from(wrap.children).find(
            (el) => getComputedStyle(el).display !== 'none'
          ) as HTMLElement;
          const style = getComputedStyle(wrap);
          const topRect = topbar.getBoundingClientRect();
          const titleRect = title.getBoundingClientRect();
          const childRect = child.getBoundingClientRect();
          return {
            paddingLeft: parseFloat(style.paddingLeft),
            paddingRight: parseFloat(style.paddingRight),
            paddingTop: parseFloat(style.paddingTop),
            leftDiff: Math.abs(titleRect.left - childRect.left),
            rightGap: Math.abs(topRect.right - 24 - childRect.right),
          };
        }, route.selector);

        expect(metrics.paddingLeft, `${route.path} @${vp.width} paddingLeft`).toBe(24);
        expect(metrics.paddingRight, `${route.path} @${vp.width} paddingRight`).toBe(24);
        expect(metrics.paddingTop, `${route.path} @${vp.width} paddingTop`).toBe(24);
        expect(metrics.leftDiff, `${route.path} @${vp.width} left aligned with topbar`).toBeLessThanOrEqual(2);
        expect(metrics.rightGap, `${route.path} @${vp.width} right aligned with topbar`).toBeLessThanOrEqual(2);

        // Group 6: sidebar badges consistent across all pages
        const badges = await readSidebarBadges(page);
        expect(Object.keys(badges).sort()).toEqual([
          'bao-cao',
          'chu-nha',
          'crm',
          'doi-tac',
          'duyet',
          'lich-xem',
          'phong-quan-ly',
        ]);
        if (!expectedBadges) {
          expectedBadges = badges;
        } else {
          expect(badges, `${route.path} sidebar badges`).toEqual(expectedBadges);
        }
      }

      // Group 1b: /admin/bao-cao table flush inside card & empty status collapsed
      await page.goto('/admin/bao-cao', { waitUntil: 'networkidle' });
      const baoCaoCheck = await page.evaluate(() => {
        const card = document.querySelector('.ops-card-table')!;
        const thead = card.querySelector('thead')!;
        const statusEl = document.getElementById('rep-status-msg')!;
        const cardRect = card.getBoundingClientRect();
        const theadRect = thead.getBoundingClientRect();
        return {
          statusDisplay: getComputedStyle(statusEl).display,
          topDelta: Math.abs(theadRect.top - cardRect.top),
          leftDelta: Math.abs(theadRect.left - cardRect.left),
        };
      });
      expect(baoCaoCheck.statusDisplay).toBe('none');
      expect(baoCaoCheck.topDelta).toBeLessThanOrEqual(2);
      expect(baoCaoCheck.leftDelta).toBeLessThanOrEqual(2);

      // Group 2: wide-screen alignment on partner/landlord/new-listing pages
      const partnerRoutes = [
        '/admin/doi-tac',
        '/admin/doi-tac/prt_demo_royalhomesg',
        '/admin/chu-nha',
        '/admin/chu-nha/usr_demo_landlord_hanh',
        '/admin/tin/moi?doi-tac=prt_demo_royalhomesg',
      ];
      for (const path of partnerRoutes) {
        await page.goto(path, { waitUntil: 'networkidle' });
        const badges = await readSidebarBadges(page);
        expect(badges, `${path} sidebar badges`).toEqual(expectedBadges);

        const align = await page.evaluate(() => {
          const topbar = document.querySelector('.adm-topbar')!;
          const title = document.querySelector('.adm-page-title')!;
          const wrap = document.querySelector('.adm-partners-wrap')!;
          const visibleChildren = Array.from(wrap.children).filter(
            (el) => getComputedStyle(el).display !== 'none'
          );
          const first = visibleChildren[0] as HTMLElement;
          const topRect = topbar.getBoundingClientRect();
          const titleRect = title.getBoundingClientRect();
          const firstRect = first.getBoundingClientRect();
          return {
            leftDiff: Math.abs(titleRect.left - firstRect.left),
            rightDiff: Math.abs(topRect.right - 24 - firstRect.right),
          };
        });
        expect(align.leftDiff, `${path} @${vp.width} left aligned`).toBeLessThanOrEqual(2);
        expect(align.rightDiff, `${path} @${vp.width} right aligned`).toBeLessThanOrEqual(2);
      }

      // Group 8 & 11: /admin/chu-nha/[id] 3-col KPI, heading size < h1, translated Vietnamese labels
      await page.goto('/admin/chu-nha/usr_demo_landlord_hanh', { waitUntil: 'networkidle' });
      const chuNhaDetail = await page.evaluate(() => {
        const h1Size = parseFloat(getComputedStyle(document.querySelector('h1')!).fontSize);
        const h2Sizes = Array.from(document.querySelectorAll('.adm-card h2')).map((h) =>
          parseFloat(getComputedStyle(h).fontSize)
        );
        const kpiCards = Array.from(document.querySelectorAll('.adm-kpi-card'));
        const kpiGridRect = document.querySelector('.adm-kpi-grid')!.getBoundingClientRect();
        const lastCardRect = kpiCards[kpiCards.length - 1]!.getBoundingClientRect();
        const pageText = document.body.innerText;
        return {
          h1Size,
          maxH2Size: Math.max(...h2Sizes),
          kpiRightGap: Math.abs(kpiGridRect.right - lastCardRect.right),
          hasRawEn: /\b(Ban flow|site visit|tài khoản landlord|suspended hoặc banned|deposit_account)\b/i.test(
            pageText
          ),
        };
      });
      expect(chuNhaDetail.maxH2Size).toBeLessThan(chuNhaDetail.h1Size);
      expect(chuNhaDetail.kpiRightGap).toBeLessThanOrEqual(2);
      expect(chuNhaDetail.hasRawEn).toBe(false);

      // Group 11: /admin/so-lieu month input has no chevron bg image
      await page.goto('/admin/so-lieu', { waitUntil: 'networkidle' });
      const monthBg = await page.evaluate(() => {
        const el = document.querySelector('input[type="month"]')!;
        return getComputedStyle(el).backgroundImage;
      });
      expect(monthBg).toBe('none');

      // Group 11: /admin/cai-dat save button is in form footer outside card 3, non-monospace textarea
      await page.goto('/admin/cai-dat', { waitUntil: 'networkidle' });
      const settingsCheck = await page.evaluate(() => {
        const saveBtn = document.getElementById('settings-save-btn')!;
        const ta = document.getElementById('set-banned-phrases')!;
        return {
          insideCard: Boolean(saveBtn.closest('.ops-card')),
          insideFooter: Boolean(saveBtn.closest('.ops-form-footer')),
          taFont: getComputedStyle(ta).fontFamily,
        };
      });
      expect(settingsCheck.insideCard).toBe(false);
      expect(settingsCheck.insideFooter).toBe(true);
      expect(settingsCheck.taFont.toLowerCase()).not.toContain('monospace');

      // Group 11: /admin/crm "0/0" without stray space
      await page.goto('/admin/crm', { waitUntil: 'networkidle' });
      const ratioText = (
        await page.locator('[data-kpi="viewing-to-deposit-ratio"]').textContent()
      )?.trim();
      expect(ratioText).toMatch(/^\d+\/\d+$/);

      // Group 5: /admin/duyet?filter=managed works end-to-end
      await page.goto('/admin/duyet?filter=managed', { waitUntil: 'networkidle' });
      await expect(page.locator('.adm-page-title')).toHaveText('Phòng quản lý');
      await expect(page.locator('.adm-nav-item.is-active')).toContainText('Phòng quản lý');
      const managedCount = await page.locator('.adm-qcard').count();
      expect(managedCount).toBe(4);
      const managedTitles = await page.locator('.adm-qcard-title').allTextContents();
      expect(managedTitles.join(' ')).not.toContain('Hạnh Thông Tây');

      // Group 9: /admin/duyet vertical overflow = 0px & highlight matches checklist on DEMO05
      await page.goto('/admin/duyet', { waitUntil: 'networkidle' });
      const overflowY = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight
      );
      expect(overflowY, `/admin/duyet @${vp.width} vertical overflow`).toBeLessThanOrEqual(0);

      await page.click('[data-queue-tab="handled"]');
      const demo05Card = page.locator('.adm-qcard', { hasText: 'Hạnh Thông Tây' });
      if ((await demo05Card.count()) > 0) {
        await demo05Card.first().click();
        const hlSync = await page.evaluate(() => {
          const marks = Array.from(document.querySelectorAll('.adm-desc-text mark.adm-hl')).map(
            (m) => m.textContent?.trim()
          );
          const descRow = Array.from(document.querySelectorAll('.adm-check-row')).find(
            (r) => r.querySelector('.adm-check-title')?.textContent?.trim() === 'Mô tả'
          );
          const isWarn = Boolean(descRow?.querySelector('.adm-check-ico.is-warn'));
          const detail = descRow?.querySelector('.adm-check-detail')?.textContent?.trim() || '';
          return { marks, isWarn, detail };
        });
        expect(hlSync.marks).toEqual(['chính chủ']);
        expect(hlSync.isWarn).toBe(true);
        expect(hlSync.detail).toContain('chính chủ');
      }
    }

    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('mobile 390x844: topbar wrapping, zero horizontal overflow, table scroll, active nav scroll', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAsAdmin(page);

    // Group 3: topbar CTA buttons fully visible and unclipped on detail pages
    for (const path of ['/admin/doi-tac/prt_demo_royalhomesg', '/admin/chu-nha/usr_demo_landlord_hanh']) {
      await page.goto(path, { waitUntil: 'networkidle' });
      const check = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const buttons = Array.from(document.querySelectorAll('.adm-topbar-actions .adm-btn')).map(
          (b) => {
            const r = b.getBoundingClientRect();
            return { text: b.textContent?.trim(), left: r.left, right: r.right };
          }
        );
        return { overflow, buttons };
      });
      expect(check.buttons.length, `${path} has topbar buttons`).toBeGreaterThan(0);
      expect(check.overflow, `${path} horizontal overflow`).toBeLessThanOrEqual(0);
      for (const btn of check.buttons) {
        expect(btn.left, `${path} "${btn.text}" left`).toBeGreaterThanOrEqual(0);
        expect(btn.right, `${path} "${btn.text}" right`).toBeLessThanOrEqual(390);
      }
    }

    // Group 7: /admin/crm?view=viewings horizontal scroll wrapper works (no crushed columns)
    await page.goto('/admin/crm?view=viewings', { waitUntil: 'networkidle' });
    const viewingsScroll = await page.evaluate(() => {
      const wrap = document.querySelector('.crm-viewings-wrap')!;
      const table = wrap.querySelector('table')!;
      return {
        overflowX: getComputedStyle(wrap).overflowX,
        tableWidth: table.getBoundingClientRect().width,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    expect(viewingsScroll.overflowX).toBe('auto');
    expect(viewingsScroll.tableWidth).toBeGreaterThanOrEqual(700);
    expect(viewingsScroll.pageOverflow).toBeLessThanOrEqual(0);

    // Group 10: mobile nav strip scrolls active tab into view on later tabs
    await page.goto('/admin/cai-dat', { waitUntil: 'networkidle' });
    const navVisible = await page.evaluate(() => {
      const nav = document.querySelector('.adm-nav')!;
      const active = nav.querySelector('.adm-nav-item.is-active')!;
      const navRect = nav.getBoundingClientRect();
      const actRect = active.getBoundingClientRect();
      return {
        scrollLeft: nav.scrollLeft,
        inView: actRect.left >= navRect.left - 2 && actRect.right <= navRect.right + 2,
      };
    });
    expect(navVisible.scrollLeft).toBeGreaterThan(0);
    expect(navVisible.inView).toBe(true);
  });

  test('public pages @1920x1080: partner desktop header, active nav links, map attribution & srcset, full-width detail below', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });

    // Group 4: /nha-tro/[slug] renders desktop header on desktop
    await page.goto('/nha-tro/minh-trung-royalhomesg', { waitUntil: 'networkidle' });
    await expect(page.locator('header.d-header')).toBeVisible();
    await expect(page.locator('header.topbar')).toBeHidden();
    await expect(page.locator('header.d-header .d-nav a')).toHaveCount(5);
    await expect(page.locator('header.d-header')).toContainText('Đăng phòng miễn phí');

    // Group 12a: Active nav highlighting on /phong-tro, /gan-truong, /cach-xac-minh
    await page.goto('/phong-tro', { waitUntil: 'networkidle' });
    await expect(page.locator('header.d-header .d-nav a.on')).toHaveText('Theo quận');

    // Group 12b: Map attribution unclipped & wide card sizes pick 960w on 1920px
    const colCheck = await page.evaluate(() => {
      const img = document.querySelector<HTMLImageElement>('.col-cards .lcard .ph img');
      const mapPane = document.querySelector('.d-map-pane')?.getBoundingClientRect();
      const attr = document.querySelector('.leaflet-control-attribution')?.getBoundingClientRect();
      return {
        currentSrc: img?.currentSrc || '',
        sizes: img?.sizes || '',
        attrClipped: attr && mapPane ? attr.right > mapPane.right + 1 : false,
      };
    });
    expect(colCheck.sizes).toContain('calc((100vw - 648px) / 2)');
    expect(colCheck.currentSrc).toContain('-960.webp');
    expect(colCheck.attrClipped).toBe(false);

    await page.goto('/gan-truong', { waitUntil: 'networkidle' });
    await expect(page.locator('header.d-header .d-nav a.on')).toHaveText('Gần trường');

    await page.goto('/cach-xac-minh', { waitUntil: 'networkidle' });
    await expect(page.locator('header.d-header .d-nav a.on')).toHaveText('Cách xác minh');

    // Group 12c: /phong/[slug] full-width map & similar rooms below 2-col top
    await page.goto('/phong-tro', { waitUntil: 'networkidle' });
    const firstHref = await page.locator('.lcard .lcard-body-link').first().getAttribute('href');
    expect(firstHref).toBeTruthy();
    await page.goto(firstHref!, { waitUntil: 'networkidle' });

    const detailWidthCheck = await page.evaluate(() => {
      const topGrid = document.querySelector('.detail-grid')!.getBoundingClientRect();
      const locSec = document.getElementById('location-heading')!.closest('section')!.getBoundingClientRect();
      const simSec = document.querySelector('.detail-similar-sec')?.getBoundingClientRect() ?? null;
      return {
        topGridWidth: topGrid.width,
        locWidth: locSec.width,
        simWidth: simSec?.width ?? null,
      };
    });
    expect(Math.abs(detailWidthCheck.locWidth - detailWidthCheck.topGridWidth)).toBeLessThanOrEqual(4);
    if (detailWidthCheck.simWidth !== null) {
      expect(Math.abs(detailWidthCheck.simWidth - detailWidthCheck.topGridWidth)).toBeLessThanOrEqual(4);
    }
  });
});
