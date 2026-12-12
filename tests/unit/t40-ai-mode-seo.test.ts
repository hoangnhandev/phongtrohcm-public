import { describe, expect, it, vi } from 'vitest';
import {
  computeDistrictPriceInsights,
  computeHcmDistrictSummary,
  median,
  mode,
  type PriceInsightListingRow,
} from '@/lib/price-insights';
import {
  buildDatasetJsonLd,
  buildDistrictAnswerCopy,
  buildDistrictFaqs,
  buildFaqPageJsonLd,
  buildSchoolAnswerCopy,
  buildSchoolFaqs,
} from '@/lib/ai-seo-copy';
import { buildCanonicalAreaUrl, buildCanonicalListingUrl, submitUrls } from '@/lib/indexnow';
import { resolveAreaUrlSlug } from '@/lib/collections';
import { formatPriceCard, formatPriceShort } from '@/lib/home-helpers';

const AREA_BINH_TAN = { id: 'area-bt', slug: 'binh-tan', name: 'Bình Tân' };

function makeRow(overrides: Partial<PriceInsightListingRow> = {}): PriceInsightListingRow {
  return {
    id: 'l-1',
    area_id: 'area-bt',
    price_month: 3_000_000,
    deposit_months: 1,
    furniture: 'basic',
    updated_at: 1765267200, // 2025-12-09
    status: 'active',
    deleted_at: null,
    is_demo: false,
    elec_mode: 'per_kwh',
    elec_price: 3800,
    water_mode: 'per_person',
    water_price: 100_000,
    parking_price: 100_000,
    parking_mode: 'paid',
    wifi_price: 0,
    wifi_mode: 'free',
    ...overrides,
  };
}

describe('price-insights math', () => {
  it('computes median for odd and even arrays', () => {
    expect(median([])).toBeNull();
    expect(median([10])).toBe(10);
    expect(median([30, 10, 20])).toBe(20);
    expect(median([40, 10, 20, 30])).toBe(25);
  });

  it('computes mode ignoring nulls and breaking ties by smaller value', () => {
    expect(mode([])).toBeNull();
    expect(mode([1, 2, 2, 3])).toBe(2);
    expect(mode([2, 1, 2, 1])).toBe(1);
  });

  it('excludes is_demo, inactive, and deleted listings, and enforces < 3 rule', () => {
    const rows: PriceInsightListingRow[] = [
      makeRow({ id: '1', price_month: 2_500_000 }),
      makeRow({ id: '2', price_month: 3_500_000 }),
      makeRow({ id: 'demo', is_demo: true, price_month: 9_000_000 }),
      makeRow({ id: 'inactive', status: 'rented', price_month: 9_000_000 }),
      makeRow({ id: 'deleted', deleted_at: 1700000000, price_month: 9_000_000 }),
    ];

    const insights = computeDistrictPriceInsights(rows, AREA_BINH_TAN);
    expect(insights.count).toBe(2);
    expect(insights.hasEnoughData).toBe(false);
    expect(insights.minPrice).toBeNull();
    expect(buildDatasetJsonLd(insights, 'https://phongtrohcm.com/phong-tro/binh-tan')).toBeNull();
  });

  it('separates water units (per_person vs per_m3) and treats included parking/wifi as 0', () => {
    const rows: PriceInsightListingRow[] = [
      makeRow({
        id: '1',
        price_month: 2_500_000,
        water_mode: 'per_person',
        water_price: 100_000,
        parking_mode: 'free',
        parking_price: 150_000,
        deposit_months: null,
      }),
      makeRow({
        id: '2',
        price_month: 3_200_000,
        water_mode: 'per_person',
        water_price: 120_000,
        parking_mode: 'paid',
        parking_price: 100_000,
        deposit_months: 1,
      }),
      makeRow({
        id: '3',
        price_month: 4_800_000,
        water_mode: 'per_m3',
        water_price: 20_000,
        parking_mode: 'free',
        parking_price: 0,
        deposit_months: 1,
      }),
    ];

    const insights = computeDistrictPriceInsights(rows, AREA_BINH_TAN);
    expect(insights.hasEnoughData).toBe(true);
    expect(insights.minPrice).toBe(2_500_000);
    expect(insights.medianPrice).toBe(3_200_000);
    expect(insights.maxPrice).toBe(4_800_000);
    expect(insights.waterMedianPerPerson).toBe(110_000);
    expect(insights.waterMedianPerM3).toBe(20_000);
    expect(insights.parkingMedian).toBe(0);
    expect(insights.parkingFreeCount).toBe(2);
    expect(insights.typicalDepositMonths).toBeNull();
  });

  it('computes HCM district summary with <3 marked as not enough data', () => {
    const rows: PriceInsightListingRow[] = [
      makeRow({ id: '1', area_id: 'area-bt' }),
      makeRow({ id: '2', area_id: 'area-bt' }),
      makeRow({ id: '3', area_id: 'area-bt' }),
      makeRow({ id: '4', area_id: 'area-q1' }),
    ];
    const summary = computeHcmDistrictSummary(rows, [
      AREA_BINH_TAN,
      { id: 'area-q1', slug: 'quan-1', name: 'Quận 1' },
    ]);
    expect(summary).toHaveLength(2);
    expect(summary[0]?.hasEnoughData).toBe(true);
    expect(summary[1]?.hasEnoughData).toBe(false);
  });
});

describe('ai-seo-copy & JSON-LD', () => {
  it('generates normal district answer copy, FAQs, and valid Dataset/FAQPage JSON-LD', () => {
    const rows = [
      makeRow({ id: '1', price_month: 2_500_000 }),
      makeRow({ id: '2', price_month: 3_200_000 }),
      makeRow({ id: '3', price_month: 4_800_000 }),
    ];
    const insights = computeDistrictPriceInsights(rows, AREA_BINH_TAN);
    const copy = buildDistrictAnswerCopy(insights);
    expect(copy).toContain('Bình Tân');
    expect(copy).toContain('2,5 triệu');
    expect(copy).toContain('4,8 triệu');
    expect(copy).toContain('3.800đ/kWh');

    const faqs = buildDistrictFaqs(insights);
    expect(faqs.length).toBeGreaterThanOrEqual(4);

    const dataset = buildDatasetJsonLd(insights, 'https://phongtrohcm.com/phong-tro/binh-tan');
    expect(dataset).not.toBeNull();
    const parsedDataset = JSON.parse(JSON.stringify(dataset));
    expect(parsedDataset['@type']).toBe('Dataset');
    expect(parsedDataset.isAccessibleForFree).toBe(true);

    const faqLd = buildFaqPageJsonLd(faqs);
    const parsedFaq = JSON.parse(JSON.stringify(faqLd));
    expect(parsedFaq['@type']).toBe('FAQPage');
    expect(parsedFaq.mainEntity).toHaveLength(faqs.length);
  });

  it('handles <3 listings, missing elec data, and school copy', () => {
    const insights = computeDistrictPriceInsights([makeRow({ id: '1' })], AREA_BINH_TAN);
    expect(buildDistrictAnswerCopy(insights)).toContain('dưới 3 tin');

    const noElecRows = [
      makeRow({ id: '1', elec_mode: 'state', elec_price: 0 }),
      makeRow({ id: '2', elec_mode: 'included', elec_price: 0 }),
      makeRow({ id: '3', elec_mode: 'state', elec_price: 0 }),
    ];
    const noElecInsights = computeDistrictPriceInsights(noElecRows, AREA_BINH_TAN);
    expect(buildDistrictAnswerCopy(noElecInsights)).toContain('giá nhà nước');

    const schoolCopy = buildSchoolAnswerCopy({
      schoolName: 'ĐH Bách Khoa',
      items: [
        { price_month: 3_000_000, ward_name: 'Phường 14', updated_at: 1765267200 },
        { price_month: 3_500_000, ward_name: 'Phường 14', updated_at: 1765267200 },
        { price_month: 4_000_000, ward_name: 'Phường 15', updated_at: 1765267200 },
      ],
    });
    expect(schoolCopy).toContain('ĐH Bách Khoa');
    expect(schoolCopy).toContain('Phường 14');
    expect(buildSchoolFaqs({ schoolName: 'ĐH Bách Khoa', items: [] }).length).toBeGreaterThanOrEqual(4);
    expect(buildDistrictFaqs(insights).length).toBeGreaterThanOrEqual(4);
  });

  it('formats prices without rounding (up to 2 decimals or exact đ)', () => {
    expect(formatPriceCard(4_950_000)).toBe('4,95 triệu');
    expect(formatPriceCard(4_700_000)).toBe('4,7 triệu');
    expect(formatPriceCard(5_000_000)).toBe('5 triệu');
    expect(formatPriceCard(3_450_000)).toBe('3,45 triệu');
    expect(formatPriceCard(7_450_000)).toBe('7,45 triệu');
    expect(formatPriceCard(4_955_000)).toBe('4.955.000đ');
    expect(formatPriceShort(4_950_000)).toBe('4,95tr');
    expect(formatPriceShort(4_700_000)).toBe('4,7tr');
    expect(formatPriceShort(5_000_000)).toBe('5tr');
    expect(formatPriceShort(7_450_000)).toBe('7,45tr');
    expect(formatPriceShort(4_955_000)).toBe('4.955.000đ');
  });

  it('omits (0 tin miễn phí) from parking/wifi FAQ when free count is 0', () => {
    const rows = [
      makeRow({ id: '1', parking_mode: 'paid', parking_price: 100_000, wifi_mode: 'paid', wifi_price: 100_000 }),
      makeRow({ id: '2', parking_mode: 'paid', parking_price: 100_000, wifi_mode: 'paid', wifi_price: 100_000 }),
      makeRow({ id: '3', parking_mode: 'paid', parking_price: 100_000, wifi_mode: 'paid', wifi_price: 100_000 }),
    ];
    const insights = computeDistrictPriceInsights(rows, AREA_BINH_TAN);
    const faqs = buildDistrictFaqs(insights);
    const amenityFaq = faqs.find((f) => f.question.includes('Gửi xe và wifi'));
    expect(amenityFaq?.answer).toContain('100.000đ/tháng');
    expect(amenityFaq?.answer).not.toContain('0 tin miễn phí');
  });
});

describe('IndexNow', () => {
  it('is disabled when key is unset or APP_ENV is not production', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(submitUrls(['https://phongtrohcm.com/phong-tro/binh-tan'], { APP_ENV: 'production' })).toBeUndefined();
    expect(
      submitUrls(['https://phongtrohcm.com/phong-tro/binh-tan'], {
        APP_ENV: 'staging',
        INDEXNOW_KEY: 'abcdef1234567890abcdef1234567890',
      })
    ).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('submits deduped payload via waitUntil in production and never throws on failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const waitUntil = vi.fn();

    const promise = submitUrls(
      ['https://phongtrohcm.com/phong-tro/binh-tan', 'https://phongtrohcm.com/phong-tro/binh-tan'],
      { APP_ENV: 'production', INDEXNOW_KEY: 'abcdef1234567890abcdef1234567890' },
      { waitUntil }
    );

    expect(waitUntil).toHaveBeenCalledTimes(1);
    await promise;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0]!;
    const body = JSON.parse(String(init?.body));
    expect(body.host).toBe('phongtrohcm.com');
    expect(body.urlList).toEqual(['https://phongtrohcm.com/phong-tro/binh-tan']);

    vi.unstubAllGlobals();
  });

  it('builds canonical listing and area URLs matching sitemap/collections helpers', () => {
    expect(buildCanonicalListingUrl('phong-dep-q10', 'xyz789')).toBe(
      'https://phongtrohcm.com/phong/phong-dep-q10-xyz789'
    );
    const { canonicalUrlSlug } = resolveAreaUrlSlug('binh-tan');
    expect(buildCanonicalAreaUrl('binh-tan')).toBe(
      `https://phongtrohcm.com/phong-tro/${canonicalUrlSlug}`
    );
  });

  it('treats null/0 deposit_months as missing data and falls back to renter guide in FAQ', () => {
    const rows = [
      makeRow({ id: '1', deposit_months: null }),
      makeRow({ id: '2', deposit_months: 0 }),
      makeRow({ id: '3', deposit_months: null }),
    ];
    const insights = computeDistrictPriceInsights(rows, AREA_BINH_TAN);
    expect(insights.typicalDepositMonths).toBeNull();
    const copy = buildDistrictAnswerCopy(insights);
    expect(copy).not.toContain('cọc');
    const faqs = buildDistrictFaqs(insights);
    const depositFaq = faqs.find((f) => f.question.includes('Cọc mấy tháng'));
    expect(depositFaq?.answer).toContain('/huong-dan/tranh-lua-coc');
    expect(depositFaq?.answer).not.toContain('không cần cọc');
  });
});
