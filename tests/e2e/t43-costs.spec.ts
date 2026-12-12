import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

const NOW_SEC = Math.floor(Date.now() / 1000);

const LISTING_A = { id: 't43-cost-a', publicId: 'T43A01', slug: 'phong-t43-cost-a' };
const LISTING_B = { id: 't43-cost-b', publicId: 'T43B01', slug: 'phong-t43-cost-b' };
const LISTING_C = { id: 't43-cost-c', publicId: 'T43C01', slug: 'phong-t43-cost-c' };

function execD1(sql: string) {
  const cleanSql = sql.replace(/\s+/g, ' ').trim();
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      execFileSync(
        'npx',
        ['wrangler', 'd1', 'execute', 'phongtrohcm-db', '--local', '--command', cleanSql],
        { stdio: 'pipe' }
      );
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000 * (attempt + 1));
    }
  }
}

function seedListing(
  l: { id: string; publicId: string; slug: string },
  title: string,
  costsSql: string
) {
  execD1(`
    INSERT INTO listings (
      id, public_id, slug, owner_kind, partner_id, landlord_id, created_by,
      status, type, title, description, area_m2, max_occupants, furniture,
      price_month, deposit_months, ward_id, area_id, street, house_number,
      hide_house_number, lat, lng, public_lat, public_lng, is_managed, is_demo,
      published_at, available_confirmed_at, created_at, updated_at
    ) VALUES (
      '${l.id}', '${l.publicId}', '${l.slug}', 'partner', NULL, NULL,
      COALESCE((SELECT created_by FROM listings LIMIT 1), 'admin-nhan'),
      'active', 'phong-tro', '${title}', 'Mô tả phòng test T43.',
      20, 2, 'full', 4000000, 1,
      COALESCE((SELECT ward_id FROM listings LIMIT 1), 'ward-binh-thanh-p25'),
      COALESCE((SELECT area_id FROM listings LIMIT 1), 'binh-thanh'),
      'Nguyễn Gia Trí', NULL,
      1, 10.802, 106.715, 10.8025, 106.7155, 1, 1,
      ${NOW_SEC}, ${NOW_SEC}, ${NOW_SEC}, ${NOW_SEC}
    )
    ON CONFLICT(id) DO UPDATE SET status='active', updated_at=excluded.updated_at;
  `);
  execD1(costsSql);
}

test.describe('T43 truthful costs', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(() => {
    // (a) wifi/trash/parking all unknown + service_mode paid 150000 + other_fees_json
    seedListing(
      LISTING_A,
      'Phòng test T43A chi phí chưa rõ',
      `INSERT INTO listing_costs (
        listing_id, elec_mode, elec_price, water_mode, water_price,
        parking_mode, parking_price, parking_included,
        wifi_mode, wifi_price, wifi_included,
        trash_mode, trash_price, trash_included,
        service_mode, service_price, other_fees_json, created_at, updated_at
      ) VALUES (
        '${LISTING_A.id}', 'per_kwh', 3800, 'per_person', 100000,
        'unknown', 0, 0,
        'unknown', 0, 0,
        'unknown', 0, 0,
        'paid', 150000, '[{"name":"Phí quản lý","amount":180000,"unit":"phòng/tháng"}]', ${NOW_SEC}, ${NOW_SEC}
      ) ON CONFLICT(listing_id) DO UPDATE SET
        elec_mode=excluded.elec_mode, elec_price=excluded.elec_price,
        water_mode=excluded.water_mode, water_price=excluded.water_price,
        parking_mode=excluded.parking_mode, parking_price=0, parking_included=0,
        wifi_mode=excluded.wifi_mode, wifi_price=0, wifi_included=0,
        trash_mode=excluded.trash_mode, trash_price=0, trash_included=0,
        service_mode=excluded.service_mode, service_price=excluded.service_price,
        other_fees_json=excluded.other_fees_json, updated_at=excluded.updated_at;`
    );

    // (b) wifi included_rent, trash included_service (with service paid), parking free
    seedListing(
      LISTING_B,
      'Phòng test T43B đã gồm và miễn phí',
      `INSERT INTO listing_costs (
        listing_id, elec_mode, elec_price, water_mode, water_price,
        parking_mode, parking_price, parking_included,
        wifi_mode, wifi_price, wifi_included,
        trash_mode, trash_price, trash_included,
        service_mode, service_price, other_fees_json, created_at, updated_at
      ) VALUES (
        '${LISTING_B.id}', 'per_kwh', 3800, 'per_person', 100000,
        'free', 0, 0,
        'included_rent', 0, 0,
        'included_service', 0, 0,
        'paid', 150000, '[]', ${NOW_SEC}, ${NOW_SEC}
      ) ON CONFLICT(listing_id) DO UPDATE SET
        parking_mode=excluded.parking_mode, wifi_mode=excluded.wifi_mode,
        trash_mode=excluded.trash_mode, service_mode=excluded.service_mode,
        service_price=excluded.service_price, updated_at=excluded.updated_at;`
    );

    // (c) wifi paid 100000, trash paid 30000, parking paid 100000, elec/water unknown
    seedListing(
      LISTING_C,
      'Phòng test T43C có giá và điện nước chưa rõ',
      `INSERT INTO listing_costs (
        listing_id, elec_mode, elec_price, water_mode, water_price,
        parking_mode, parking_price, parking_included,
        wifi_mode, wifi_price, wifi_included,
        trash_mode, trash_price, trash_included,
        service_mode, service_price, other_fees_json, created_at, updated_at
      ) VALUES (
        '${LISTING_C.id}', 'unknown', 0, 'unknown', 0,
        'paid', 100000, 0,
        'paid', 100000, 0,
        'paid', 30000, 0,
        'unknown', NULL, '[]', ${NOW_SEC}, ${NOW_SEC}
      ) ON CONFLICT(listing_id) DO UPDATE SET
        elec_mode=excluded.elec_mode, elec_price=0,
        water_mode=excluded.water_mode, water_price=0,
        parking_mode=excluded.parking_mode, parking_price=100000,
        wifi_mode=excluded.wifi_mode, wifi_price=100000,
        trash_mode=excluded.trash_mode, trash_price=30000,
        service_mode=excluded.service_mode, service_price=NULL, updated_at=excluded.updated_at;`
    );
  });

  // Note: do not delete in afterAll because chromium, t43-webkit-390, and t43-webkit-1440
  // run in parallel against the same local D1; ON CONFLICT(id) DO UPDATE keeps them idempotent.

  for (const vp of [
    { name: '390', width: 390, height: 844 },
    { name: '1280', width: 1280, height: 800 },
  ]) {
    test(`listing A, B, C truthful costs at ${vp.name}px`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // (a) unknown wifi/trash/parking + service 150k + other_fees 180k
      await page.goto(`/phong/${LISTING_A.slug}-${LISTING_A.publicId}`, { waitUntil: 'domcontentloaded' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      const bodyA = await page.locator('body').innerText();
      expect(bodyA.match(/Hỏi chủ nhà/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
      expect(bodyA).toContain('150.000');
      expect(bodyA).toContain('Phí quản lý');
      expect(bodyA).toContain('180.000');
      expect(bodyA).toContain('Chưa gồm:');

      const costRowsA = await page.locator('[data-cost-row]').allInnerTexts();
      expect(costRowsA.join('\n')).not.toContain('Miễn phí');

      // JSON-LD of (a) contains no free/zero-price offer for wifi/trash
      const ldTexts = await page.locator('script[type="application/ld+json"]').allInnerTexts();
      const ldJoined = ldTexts.join('\n');
      expect(ldJoined).not.toMatch(/wifi.*(free|miễn phí)/i);

      // (b) included_rent, included_service, parking free (exactly one Miễn phí in costs block)
      await page.goto(`/phong/${LISTING_B.slug}-${LISTING_B.publicId}`, { waitUntil: 'domcontentloaded' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      const costTextB = (await page.locator('[data-cost-row]').allInnerTexts()).join('\n');
      expect(costTextB).toContain('Đã gồm trong tiền phòng');
      expect(costTextB).toContain('Đã gồm trong phí dịch vụ');
      expect(costTextB.match(/Miễn phí/g)?.length ?? 0).toBe(1);

      // (c) paid 100.000 / 30.000 + elec/water unknown
      await page.goto(`/phong/${LISTING_C.slug}-${LISTING_C.publicId}`, { waitUntil: 'domcontentloaded' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      const costTextC = (await page.locator('[data-cost-row]').allInnerTexts()).join('\n');
      expect(costTextC).toContain('100.000');
      expect(costTextC).toContain('30.000');
      expect(costTextC.match(/Hỏi chủ nhà/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    });
  }

  test('landlord form step 3 defaults wifi/trash/parking to Chưa rõ', async ({ page }) => {
    await page.goto('/dev/login?phone=0900000001&next=/chu-nha/dang-tin');
    await page.waitForLoadState('domcontentloaded');
    const url = page.url();
    const match = url.match(/\/chu-nha\/dang-tin\/([^/]+)\//);
    if (match) {
      await page.goto(`/chu-nha/dang-tin/${match[1]}/3`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#post-parking-mode')).toHaveValue('unknown');
      await expect(page.locator('#post-wifi-mode')).toHaveValue('unknown');
      await expect(page.locator('#post-trash-mode')).toHaveValue('unknown');
    }
  });
});
