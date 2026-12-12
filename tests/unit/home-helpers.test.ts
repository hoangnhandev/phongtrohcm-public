import { describe, expect, it } from 'vitest';
import {
  abbreviateWardName,
  areaCollectionHref,
  buildHomeSearchUrl,
  DESKTOP_DEFAULT_PRICE_RANGE,
  estimateMonthlyTrieu,
  formatCaptureDate,
  formatCardCosts,
  formatDistanceKm,
  formatPriceCard,
  MOBILE_AREA_CHIP_SLUGS,
  schoolCollectionHref,
} from '@/lib/home-helpers';

describe('home-helpers', () => {
  it('formats card prices in Vietnamese triệu notation', () => {
    expect(formatPriceCard(4_200_000)).toBe('4,2 triệu');
    expect(formatPriceCard(5_000_000)).toBe('5 triệu');
    expect(formatPriceCard(3_300_000)).toBe('3,3 triệu');
  });

  it('formats mandatory 5 costs for listing cards', () => {
    const formatted = formatCardCosts({
      elec_mode: 'per_kwh',
      elec_price: 3800,
      water_mode: 'per_person',
      water_price: 100_000,
      parking_mode: 'paid',
      parking_price: 100_000,
      wifi_mode: 'free',
      wifi_price: 0,
      trash_mode: 'paid',
      trash_price: 20_000,
    });
    expect(formatted).toEqual({
      elec: '3.800đ/kWh',
      water: '100.000đ/người/tháng',
      parking: '100.000đ/xe',
      wifi: 'Miễn phí',
      trash: '20.000đ/tháng',
    });
  });

  it('formats per_m3 water and estimates monthly total', () => {
    const costs = {
      elec_mode: 'per_kwh',
      elec_price: 3500,
      water_mode: 'per_m3',
      water_price: 25_000,
      parking_mode: 'paid',
      parking_price: 150_000,
      wifi_mode: 'paid',
      wifi_price: 100_000,
      trash_mode: 'paid',
      trash_price: 30_000,
    };
    expect(formatCardCosts(costs).water).toBe('25.000đ/m³');
    // 5.8M + 280k elec + 100k water + 150k parking + 100k wifi + 30k trash = 6.46M -> 6,5 triệu
    expect(estimateMonthlyTrieu(5_800_000, costs)).toBe('6,5 triệu');
  });

  it('formats capture dates as dd/mm/yyyy and distances with comma', () => {
    const ts = new Date(2026, 10, 27).getTime(); // 27/11/2026
    expect(formatCaptureDate(ts)).toBe('27/11/2026');
    expect(formatCaptureDate(null)).toBeNull();
    expect(formatDistanceKm(0.8)).toBe('0,8 km');
    expect(formatDistanceKm(1.4)).toBe('1,4 km');
  });

  it('builds collection URLs and home search URLs', () => {
    const areas = [
      { slug: 'binh-thanh', name: 'Bình Thạnh' },
      { slug: 'go-vap', name: 'Gò Vấp' },
    ];
    const schools = [
      { slug: 'dai-hoc-cong-nghe-tphcm-hutech', name: 'Đại học Công nghệ TP.HCM (HUTECH)', short_name: 'HUTECH' },
    ];

    expect(areaCollectionHref('binh-thanh')).toBe('/phong-tro/quan-binh-thanh');
    expect(areaCollectionHref('binh-thanh', { gia: 'duoi-4' })).toBe(
      '/phong-tro/quan-binh-thanh?gia=duoi-4'
    );
    expect(schoolCollectionHref('dai-hoc-cong-nghe-tphcm-hutech')).toBe(
      '/phong-tro/gan-dai-hoc-cong-nghe-tphcm-hutech'
    );

    expect(
      buildHomeSearchUrl({ mode: 'area', query: 'Bình Thạnh', priceRange: '3-5', areas, schools })
    ).toBe('/phong-tro/quan-binh-thanh?gia=3-5');

    expect(
      buildHomeSearchUrl({ mode: 'school', query: 'Hutech', priceRange: '', areas, schools })
    ).toBe('/phong-tro/gan-dai-hoc-cong-nghe-tphcm-hutech');

    expect(
      buildHomeSearchUrl({ mode: 'area', query: 'Điện Biên Phủ', priceRange: 'duoi-3', areas, schools })
    ).toBe('/phong-tro?gia=duoi-3&q=%C4%90i%E1%BB%87n+Bi%C3%AAn+Ph%E1%BB%A7');

    expect(
      buildHomeSearchUrl({ mode: 'area', query: '', priceRange: DESKTOP_DEFAULT_PRICE_RANGE, areas, schools })
    ).toBe('/phong-tro?gia=3-5');
  });

  it('abbreviates Vietnamese ward/commune/town prefixes for compact display', () => {
    expect(abbreviateWardName('Phường Thạnh Mỹ Tây')).toBe('P. Thạnh Mỹ Tây');
    expect(abbreviateWardName('Phường Gia Định')).toBe('P. Gia Định');
    expect(abbreviateWardName('Phường 12')).toBe('P. 12');
    expect(abbreviateWardName('Xã Bình Hưng')).toBe('X. Bình Hưng');
    expect(abbreviateWardName('Thị trấn Hóc Môn')).toBe('TT. Hóc Môn');
    expect(abbreviateWardName('P. Gia Định')).toBe('P. Gia Định');
  });

  it('defines mobile district chip order matching 01-home-mobile design', () => {
    expect(MOBILE_AREA_CHIP_SLUGS).toEqual([
      'binh-thanh',
      'go-vap',
      'quan-10',
      'phu-nhuan',
      'tan-binh',
      'thu-duc',
    ]);
  });
});
