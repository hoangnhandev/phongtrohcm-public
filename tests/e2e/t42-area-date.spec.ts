import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

const ZERO_AREA_ID = 't42-zero-area-01';
const ZERO_AREA_PUBLIC_ID = 'T42Z01';
const ZERO_AREA_SLUG = 'phong-t42-area-zero';
// 2026-12-09T18:29:00Z === 2026-12-10T01:29:00+07:00 (ICT)
const CONFIRMED_AT_SEC = Math.floor(Date.parse('2026-12-09T18:29:00Z') / 1000);

function seedZeroAreaListing() {
  const sql = `
    INSERT INTO listings (
      id, public_id, slug, owner_kind, partner_id, landlord_id, created_by,
      status, type, title, description, area_m2, max_occupants, furniture,
      price_month, deposit_months, ward_id, area_id, street, house_number,
      hide_house_number, lat, lng, public_lat, public_lng, is_managed, is_demo,
      published_at, available_confirmed_at, created_at, updated_at
    ) VALUES (
      '${ZERO_AREA_ID}', '${ZERO_AREA_PUBLIC_ID}', '${ZERO_AREA_SLUG}', 'partner', NULL, NULL,
      COALESCE((SELECT created_by FROM listings LIMIT 1), 'admin-nhan'),
      'active', 'phong-tro', 'Phòng test diện tích ẩn T42', 'Mô tả phòng test diện tích ẩn T42.',
      0, 2, 'full', 3500000, 1,
      COALESCE((SELECT ward_id FROM listings LIMIT 1), 'ward-binh-thanh-p25'),
      COALESCE((SELECT area_id FROM listings LIMIT 1), 'binh-thanh'),
      'Nguyễn Gia Trí', NULL,
      1, 10.802, 106.715, 10.8025, 106.7155, 1, 1,
      ${CONFIRMED_AT_SEC}, ${CONFIRMED_AT_SEC}, ${CONFIRMED_AT_SEC}, ${CONFIRMED_AT_SEC}
    )
    ON CONFLICT(id) DO UPDATE SET
      area_m2=excluded.area_m2,
      max_occupants=excluded.max_occupants,
      available_confirmed_at=excluded.available_confirmed_at,
      status='active',
      updated_at=excluded.updated_at;
  `.replace(/\s+/g, ' ').trim();

  execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'phongtrohcm-db', '--local', '--command', sql],
    { stdio: 'pipe' }
  );
}

test.describe('T42: hide 0 m² and format dates in ICT', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(() => {
    seedZeroAreaListing();
  });

  test.afterAll(() => {
    execFileSync(
      'npx',
      [
        'wrangler',
        'd1',
        'execute',
        'phongtrohcm-db',
        '--local',
        '--command',
        `DELETE FROM listings WHERE id = '${ZERO_AREA_ID}';`,
      ],
      { stdio: 'pipe' }
    );
  });

  test('hides 0 m², omits JSON-LD floorSize, and shows ICT date 10/12', async ({ page }) => {
    await page.goto(`/phong/${ZERO_AREA_SLUG}-${ZERO_AREA_PUBLIC_ID}`);

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('0 m²');

    const badgesText = await page.locator('.detail-meta-badges').innerText();
    expect(badgesText).toContain('tối đa 2 người');
    expect(badgesText).not.toMatch(/·\s*tối đa 2 người/);
    expect(badgesText).toContain('Cập nhật 10/12');

    const ldJsonScripts = await page.locator('script[type="application/ld+json"]').allTextContents();
    const parsedSchemas = ldJsonScripts.map((raw) => JSON.parse(raw));
    const listingSchema = parsedSchemas.find(
      (s) => s['@type'] === 'Room' || s['@type'] === 'Apartment'
    );
    expect(listingSchema).toBeTruthy();
    expect(listingSchema.floorSize).toBeUndefined();
  });

  test('still shows X m² for a listing with known area', async ({ page }) => {
    await page.goto('/phong-tro');
    const hrefs = await page.locator('a[href^="/phong/"]').evaluateAll((els) =>
      els.map((el) => el.getAttribute('href')).filter((h): h is string => Boolean(h))
    );
    const knownHref = hrefs.find((h) => !h.includes(ZERO_AREA_PUBLIC_ID));
    expect(knownHref).toBeTruthy();

    await page.goto(knownHref!);
    const badgesText = await page.locator('.detail-meta-badges').innerText();
    expect(badgesText).toMatch(/\d+(?:\.\d+)? m² · tối đa \d+ người/);

    const ldJsonScripts = await page.locator('script[type="application/ld+json"]').allTextContents();
    const parsedSchemas = ldJsonScripts.map((raw) => JSON.parse(raw));
    const listingSchema = parsedSchemas.find(
      (s) => s['@type'] === 'Room' || s['@type'] === 'Apartment'
    );
    expect(listingSchema).toBeTruthy();
    expect(listingSchema.floorSize?.value).toBeGreaterThan(0);
  });
});
