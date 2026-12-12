import { expect, test, type APIRequestContext } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mintEmulatorIdToken } from '../../src/server/auth';

/**
 * Issue #57 / PR #58 — Cẩm nang public pages, SEO, thin-content, sitemap, XSS,
 * privacy, and the guaranteed 404 of the removed admin UI/API.
 *
 * Articles are no longer created through an admin HTTP API: the spec publishes
 * the repo's markdown fixtures via scripts/cam-nang-publish.ts (local mode,
 * flock-serialized across the 4 cam-nang Playwright projects). With BASE_URL
 * (staging) the fixture-dependent tests are skipped — staging only guarantees
 * the three committed `mau-*` fixture articles.
 */

test.describe.configure({ mode: 'serial' });

const RUN = Date.now().toString(36);
/** Must match the request origin or the API's same-origin CSRF check rejects. */
const API_ORIGIN = process.env.BASE_URL ?? 'http://127.0.0.1:4321';
const EXTERNAL = Boolean(process.env.BASE_URL);
const LOCK = '/tmp/pt-cam-nang-e2e.lock';

const MAU_KHU_VUC = 'mau-cam-nang-khu-vuc-binh-thanh';
const MAU_SCHOOL = 'mau-phong-tro-gan-hutech';
const THIN_SLUG = 'cn-e2e-thin';
const DRAFT_SLUG = 'cn-e2e-draft';
const XSS_SLUG = 'cn-e2e-xss';

const MAU_TITLE = '[MẪU] Cẩm nang giá phòng trọ Bình Thạnh 2026';
const MAU_SEO_TITLE = `${MAU_TITLE} | phongtrohcm.com`;
const SCHOOL_TITLE = '[MẪU] Kinh nghiệm tìm phòng trọ gần HUTECH';
const THIN_TITLE = 'E2E bài mỏng nội dung';
const DRAFT_TITLE = 'E2E bản nháp cẩm nang';

/** Local only: publish content/cam-nang (+ optional extra dir) into local D1. */
function runPublish(extraArgs = '', withFixtures = true): void {
  const fixtures = withFixtures ? '--dir tests/e2e/fixtures/cam-nang' : '';
  execSync(`flock -w 600 ${LOCK} npx tsx scripts/cam-nang-publish.ts ${fixtures} ${extraArgs}`.trim(), {
    stdio: 'inherit',
    timeout: 600_000,
  });
}

/**
 * True when Bình Thạnh has active real (non-demo) listings — drives whether
 * the "real data" block is expected on khu-vuc articles.
 */
async function probeAreaHasRealListings(request: APIRequestContext): Promise<boolean> {
  const res = await request.get(`/api/v1/listings?area=binh-thanh&limit=20`);
  expect(res.status()).toBe(200);
  const json = (await res.json()) as { items?: Array<{ is_demo?: boolean }> };
  const items = json.items ?? [];
  return items.some((item) => item.is_demo === false);
}

async function ensureAdmin(request: APIRequestContext) {
  const idToken = await mintEmulatorIdToken('+84976701703');
  const res = await request.post('/api/v1/auth/session', {
    data: { idToken, mode: 'login' },
  });
  expect(res.status()).toBe(200);
}

test.beforeAll(async () => {
  // Hook timeout (playwright ≥1.65 has no beforeAll options object).
  test.setTimeout(600_000);
  // External (staging) target: the committed mau-* fixtures are already there.
  if (EXTERNAL) return;
  runPublish();
});

test('/admin/cam-nang* is 404 for anonymous, landlord AND admin sessions (UI + API removed)', async ({
  request,
  page,
}) => {
  // Anonymous: pages and API are gone → plain 404s.
  expect((await request.get('/admin/cam-nang')).status()).toBe(404);
  expect((await request.get('/admin/cam-nang/moi')).status()).toBe(404);
  expect((await request.get('/admin/cam-nang/some-id')).status()).toBe(404);
  expect((await request.get('/api/v1/admin/cam-nang')).status()).toBe(404);
  expect((await request.get('/api/v1/admin/cam-nang/slug-check?slug=x')).status()).toBe(404);

  test.skip(EXTERNAL, 'staging admin session needs live Firebase; 404s verified manually in evidence');

  // Landlord (non-admin) session: pages 404, API 404 (no route exists at all).
  const mockId = `cn_e2e_landlord_${RUN}`;
  await page.goto(`/api/v1/auth/zalo/start?return_to=%2Ftai-khoan&mock=${mockId}`);
  await page.waitForURL(/\/tai-khoan/);
  expect((await page.request.get('/admin/cam-nang')).status()).toBe(404);
  expect((await page.request.get('/api/v1/admin/cam-nang')).status()).toBe(404);

  // Admin session: same 404s — the admin article UI/API was removed entirely.
  await ensureAdmin(request);
  expect((await request.get('/admin/cam-nang')).status()).toBe(404);
  expect((await request.get('/admin/cam-nang/moi')).status()).toBe(404);
  expect((await request.get('/api/v1/admin/cam-nang')).status()).toBe(404);
  expect(
    (await request.post('/api/v1/admin/cam-nang', { headers: { Origin: API_ORIGIN }, data: {} })).status()
  ).toBe(404);
});

test('/cam-nang index renders published articles, nav links, and indexable meta', async ({
  page,
  request,
}) => {
  const res = await request.get('/cam-nang');
  expect(res.status()).toBe(200);

  await page.goto('/cam-nang');
  // Page-level signal: with ≥1 eligible article the index has no noindex meta
  // (the env-level X-Robots-Tag noindex header is added by middleware on staging).
  expect(await page.locator('meta[name="robots"]').count()).toBe(0);
  await expect(page.locator('h1')).toContainText(/Cẩm nang thuê trọ|Kinh nghiệm thuê trọ/);
  await expect(page.getByTestId('cn-card').first()).toBeVisible();

  // Header + footer links (issue #57: menu both blocks). The TopBar menu-sheet
  // link is hidden until opened; the footer link is always visible.
  await expect(page.locator('.mobile-menu-links a[href="/cam-nang"]')).toBeAttached();
  await expect(page.locator('footer a[href="/cam-nang"]:visible').first()).toBeVisible();
  const html = await page.content();
  expect(html).toContain('Cẩm nang thuê trọ'); // footer entry

  // Committed mau-* fixture published; published thin article stays reachable; draft never listed.
  expect(html).toContain(MAU_TITLE);
  test.skip(EXTERNAL, 'thin/draft fixtures exist only locally');
  expect(html).toContain(THIN_TITLE);
  expect(html).not.toContain(DRAFT_TITLE);

  // JSON-LD CollectionPage + BreadcrumbList
  const ldScripts = await page.locator('script[type="application/ld+json"]').allTextContents();
  const parsed = ldScripts.map((s) => JSON.parse(s) as Record<string, unknown>);
  const types = parsed.map((p) => p['@type']);
  expect(types).toContain('CollectionPage');
  expect(types).toContain('BreadcrumbList');

  // Privacy: no landlord phone / exact coords in the index HTML.
  expect(html).not.toContain('0900000001');
  expect(html).not.toContain('+84900000001');
  expect(html).not.toContain('10.7998');
});

test('/cam-nang/[slug] khu-vuc article: canonical, OG, JSON-LD, real-data block, area link', async ({
  page,
  request,
}) => {
  const res = await request.get(`/cam-nang/${MAU_KHU_VUC}`);
  expect(res.status()).toBe(200);

  await page.goto(`/cam-nang/${MAU_KHU_VUC}`);
  expect(await page.locator('meta[name="robots"]').count()).toBe(0);
  await expect(page).toHaveTitle(MAU_SEO_TITLE);
  await expect(page.locator('h1')).toContainText(MAU_TITLE);

  const html = await page.content();
  expect(html).toContain('<link rel="canonical" href="https://phongtrohcm.com/cam-nang/');
  expect(html).toContain('property="og:type" content="article"');
  expect(html).toMatch(/property="og:image" content="https?:\/\/[^"]+\/media\/[^"]+"/);

  const ldScripts = await page.locator('script[type="application/ld+json"]').allTextContents();
  const parsed = ldScripts.map((s) => JSON.parse(s) as Record<string, unknown>);
  const article = parsed.find((p) => p['@type'] === 'Article') as Record<string, unknown>;
  expect(article).toBeTruthy();
  expect(article.headline).toContain(MAU_TITLE);
  expect(typeof article.datePublished).toBe('string');
  expect(typeof article.dateModified).toBe('string');
  expect((article.author as Record<string, unknown>).name).toBe('phongtrohcm.com');
  expect((article.publisher as Record<string, unknown>).name).toBe('phongtrohcm.com');
  expect((article.mainEntityOfPage as Record<string, unknown>)['@id']).toContain(
    `/cam-nang/${MAU_KHU_VUC}`
  );
  const crumb = parsed.find((p) => p['@type'] === 'BreadcrumbList') as Record<string, unknown>;
  expect(crumb).toBeTruthy();
  expect((crumb.itemListElement as unknown[]).length).toBe(4);

  // Real-data block: hidden entirely when the area has no real (non-demo)
  // listings — the acceptance rule "khối dữ liệu thật ẩn khi không có dữ liệu thật".
  const hasRealListings = await probeAreaHasRealListings(request);
  if (hasRealListings) {
    await expect(page.getByTestId('cn-real-data')).toBeVisible();
    await expect(page.getByTestId('cn-area-link')).toHaveAttribute(
      'href',
      /\/phong-tro\/quan-binh-thanh/
    );
  } else {
    await expect(page.getByTestId('cn-real-data')).toHaveCount(0);
  }

  // Privacy on the article page too.
  expect(html).not.toContain('0900000001');
  expect(html).not.toContain('10.7998');
});

test('/cam-nang/[slug] gan-truong (school) article renders indexable', async ({ page, request }) => {
  const res = await request.get(`/cam-nang/${MAU_SCHOOL}`);
  expect(res.status()).toBe(200);

  await page.goto(`/cam-nang/${MAU_SCHOOL}`);
  expect(await page.locator('meta[name="robots"]').count()).toBe(0);
  await expect(page.locator('h1')).toContainText(SCHOOL_TITLE);
  const html = await page.content();
  expect(html).toContain('property="og:type" content="article"');
  const ldScripts = await page.locator('script[type="application/ld+json"]').allTextContents();
  const parsed = ldScripts.map((s) => JSON.parse(s) as Record<string, unknown>);
  expect(parsed.some((p) => p['@type'] === 'Article')).toBe(true);
  // Category link is always rendered; the school collection link appears only
  // when the 3 km real-data block has data (see cn-school-link in [slug].astro).
  expect(page.locator('a[href="/gan-truong"]').first()).toBeAttached();
});

test('no horizontal overflow at 390; desktop nav hidden on mobile, visible at 1440', async ({
  page,
}) => {
  const width = page.viewportSize()?.width ?? 0;
  if (width > 1024) {
    await page.goto('/cam-nang');
    await expect(page.locator('nav.d-nav')).toBeVisible();
    return;
  }

  // Mobile (390): pages must not scroll sideways and the desktop header
  // (nav.d-nav) must be hidden — fix round 1 for PR review feedback.
  for (const path of ['/cam-nang', `/cam-nang/${MAU_KHU_VUC}`, `/cam-nang/${MAU_SCHOOL}`]) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0);
    await expect(page.locator('nav.d-nav')).not.toBeVisible();
  }
});

test('area collection page links back to the cẩm nang article', async ({ page }) => {
  await page.goto('/phong-tro/quan-binh-thanh');
  const backlink = page.getByTestId('cn-backlink');
  await expect(backlink).toBeVisible();
  // Latest published khu-vuc article for Bình Thạnh: the committed mau-* fixture
  // (stale local e2e articles may exist from earlier spec versions).
  await expect(backlink).toHaveAttribute(
    'href',
    new RegExp(`/cam-nang/(${MAU_KHU_VUC}|e2e-cn-full-)`)
  );
});

test('draft article 404s publicly', async ({ request }) => {
  test.skip(EXTERNAL, 'draft fixture exists only locally');
  expect((await request.get(`/cam-nang/${DRAFT_SLUG}`)).status()).toBe(404);
});

test('thin article renders but is noindex, follow and excluded from sitemap', async ({
  page,
  request,
}) => {
  test.skip(EXTERNAL, 'thin fixture exists only locally');
  const res = await request.get(`/cam-nang/${THIN_SLUG}`);
  expect(res.status()).toBe(200);
  // Page-level noindex: on staging the middleware X-Robots-Tag (noindex, nofollow)
  // overrides the page header, so the meta tag is the reliable assertion.
  await page.goto(`/cam-nang/${THIN_SLUG}`);
  const robotsMeta = await page
    .locator('meta[name="robots"]')
    .getAttribute('content');
  expect(robotsMeta).toBe('noindex, follow');

  const sitemap = await (await request.get('/sitemap-cam-nang.xml')).text();
  expect(sitemap).not.toContain(THIN_SLUG);
  expect(sitemap).not.toContain(DRAFT_SLUG);
});

test('sitemaps include eligible article and /cam-nang index, exclude draft/thin', async ({
  request,
}) => {
  const camNang = await (await request.get('/sitemap-cam-nang.xml')).text();
  expect(camNang).toContain('<urlset');
  expect(camNang).toContain(`/cam-nang/${MAU_KHU_VUC}</loc>`);
  expect(camNang).toContain('<lastmod>');

  const index = await (await request.get('/sitemap.xml')).text();
  expect(index).toContain('https://phongtrohcm.com/sitemap-cam-nang.xml');

  const pages = await (await request.get('/sitemap-pages.xml')).text();
  expect(pages).toContain('<loc>https://phongtrohcm.com/cam-nang</loc>');
});

test('markdown is sanitized on the public page (XSS fixtures removed)', async ({ page }) => {
  test.skip(EXTERNAL, 'xss fixture exists only locally');
  await page.goto(`/cam-nang/${XSS_SLUG}`);
  // DOM-level checks: no script/alert from the body, no onerror attribute,
  // no javascript: link, external image removed. (Escaped text like
  // "&lt;img onerror=…&gt;" is inert and must remain as plain text.)
  expect(await page.locator('script', { hasText: 'alert' }).count()).toBe(0);
  expect(await page.locator('[onerror]').count()).toBe(0);
  expect(
    await page.evaluate(() =>
      Array.from(document.querySelectorAll('a[href]')).some((a) =>
        (a.getAttribute('href') ?? '').toLowerCase().startsWith('javascript:')
      )
    )
  ).toBe(false);
  expect(await page.locator('img[src*="evil.example"]').count()).toBe(0);
  // External link keeps nofollow noopener; raw HTML stays escaped text.
  const html = await page.content();
  expect(html).toContain('rel="nofollow noopener"');
  expect(html).toContain('&lt;script&gt;');
});

test('unpublished (removed) article leaves the public page', async ({ request }) => {
  // Two wrangler invocations inside one test — raise the default 30s (≥1.65 API).
  test.setTimeout(240_000);
  test.skip(EXTERNAL, 'publish/unpublish runs against local D1 only');
  const slug = `cn-e2e-unpub-${RUN}`;
  const tmp = mkdtempSync(join(tmpdir(), 'cn-e2e-unpub-'));
  const body = Array.from(
    { length: 20 },
    (_, i) =>
      `Đoạn gỡ xuất bản số ${i}: bài này chỉ để kiểm thử việc gỡ bài khỏi trang công khai và khỏi sitemap sau khi chạy cam-nang:unpublish.`
  ).join('\n\n');
  writeFileSync(
    join(tmp, 'unpub.md'),
    [
      '---',
      "title: 'E2E gỡ xuất bản'",
      `slug: ${slug}`,
      "excerpt: 'Bài kiểm thử gỡ xuất bản.'",
      'category: kinh-nghiem',
      'cover: l/lst_demo_01/pho_demo_01',
      "seo_description: 'Mô tả bài gỡ xuất bản.'",
      'status: published',
      'fixture: true',
      '---',
      '',
      body,
      '',
    ].join('\n'),
    'utf8'
  );

  try {
    runPublish(`--dir ${tmp}`);
    expect((await request.get(`/cam-nang/${slug}`)).status()).toBe(200);

    runPublish(`--unpublish --slug ${slug}`, false);
    // Chosen behaviour (documented in PR): unpublish returns the article to draft → 404.
    expect((await request.get(`/cam-nang/${slug}`)).status()).toBe(404);
    const camNang = await (await request.get('/sitemap-cam-nang.xml')).text();
    expect(camNang).not.toContain(slug);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
