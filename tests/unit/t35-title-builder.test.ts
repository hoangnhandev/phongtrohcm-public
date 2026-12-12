import { describe, expect, it } from 'vitest';
import {
  buildListingMeta,
  deduplicateListingTitles,
  formatPriceTrieu,
  parseFloorFromTitle,
  type ListingTitleCandidate,
} from '@/lib/seo';

describe('T35 title builder (#73)', () => {
  it('never rounds prices in formatPriceTrieu, title, or meta description', () => {
    expect(formatPriceTrieu(7_450_000)).toBe('7,45');
    expect(formatPriceTrieu(6_990_000)).toBe('6,99');
    expect(formatPriceTrieu(4_950_000)).toBe('4,95');
    expect(formatPriceTrieu(3_900_000)).toBe('3,9');
    expect(formatPriceTrieu(7_000_000)).toBe('7');

    const meta745 = buildListingMeta({
      title: 'Căn hộ 2PN 55m2 ban công rộng P201, Lê Đức Thọ, 7,45tr',
      priceMonth: 7_450_000,
      wardName: 'Phường 13',
      areaName: 'Gò Vấp',
    });
    expect(meta745.title).toBe('Căn hộ 2PN 55m2 Lê Đức Thọ, Gò Vấp, 7,45tr | phongtrohcm.com');
    expect(meta745.description).toContain('7,45 triệu/tháng');
    expect(meta745.title.length).toBeLessThanOrEqual(65);
  });

  it('supports Căn hộ, nPN, Penthouse, Nhà nguyên căn, Chung cư mini, CHDV', () => {
    const cases = [
      {
        title: 'Căn hộ 3PN 80m2 P501, Nguyễn Văn Linh, 12tr',
        priceMonth: 12_000_000,
        wardName: 'Phường Tân Phong',
        areaName: 'Quận 7',
        prefix: 'Căn hộ 3PN 80m2',
      },
      {
        title: 'Penthouse 90m2 sân vườn, Võ Văn Kiệt, 15,5tr',
        priceMonth: 15_500_000,
        wardName: 'Phường Cô Giang',
        areaName: 'Quận 1',
        prefix: 'Penthouse 90m2',
      },
      {
        title: 'Nhà nguyên căn 60m2, Quang Trung, 9,25tr',
        priceMonth: 9_250_000,
        wardName: 'Phường 10',
        areaName: 'Gò Vấp',
        prefix: 'Nhà nguyên căn 60m2',
      },
      {
        title: 'Chung cư mini 28m2, Trường Chinh, 4,75tr',
        priceMonth: 4_750_000,
        wardName: 'Phường 12',
        areaName: 'Tân Bình',
        prefix: 'Chung cư mini 28m2',
      },
      {
        title: 'CHDV 32m2, Phan Xích Long, 5,8tr',
        priceMonth: 5_800_000,
        wardName: 'Phường 2',
        areaName: 'Phú Nhuận',
        prefix: 'CHDV 32m2',
      },
    ];

    for (const c of cases) {
      const { title } = buildListingMeta(c);
      expect(title.startsWith(c.prefix)).toBe(true);
      expect(title.length).toBeLessThanOrEqual(65);
    }
  });

  it('formats all 18 production fixtures (14 original + 4 new) within 65 chars', () => {
    const fixtures18: ListingTitleCandidate[] = [
      { id: '1', title: '1PN tách bếp ban công P101, 19 đường số 21, An Lạc, Bình Tân, 6,9tr', priceMonth: 6_900_000, wardName: 'Phường An Lạc', areaName: 'Bình Tân' },
      { id: '2', title: 'Duplex 30m2 máy lạnh P.B01, 232 Chiến Lược, Bình Trị Đông B, 3,5tr', priceMonth: 3_500_000, wardName: 'Phường Bình Trị Đông B', areaName: 'Bình Tân' },
      { id: '3', title: 'Kiot 2 mặt tiền 285/36B Lê Văn Quới, Bình Tân, vừa ở vừa kinh doanh', priceMonth: 5_200_000, wardName: 'Phường Bình Trị Đông A', areaName: 'Bình Tân' },
      { id: '4', title: 'Kiot 25m2 mặt tiền 7/10 đường số 7, An Lạc A, Bình Tân, giá 6,8tr', priceMonth: 6_800_000, wardName: 'Phường An Lạc A', areaName: 'Bình Tân' },
      { id: '5', title: 'Mặt bằng góc 2 mặt tiền 238D Lưu Hữu Phước, Phú Định, Q8, 7tr', priceMonth: 7_000_000, wardName: 'Phường Phú Định', areaName: 'Quận 8' },
      { id: '6', title: 'Phòng có gác 18m2 máy lạnh 285/36B Lê Văn Quới, Bình Tân, giá 3,4tr', priceMonth: 3_400_000, wardName: 'Phường Bình Trị Đông A', areaName: 'Bình Tân' },
      { id: '7', title: 'Studio 20m2 cửa sổ P102, 204/131/8 An Dương Vương, 3,9tr', priceMonth: 3_900_000, wardName: 'Phường Phú Thọ', areaName: 'Quận 6', amenities: ['window'] },
      { id: '8', title: 'Studio 20m2 cửa sổ T2 P202, 204/131/8 An Dương Vương, 3,9tr', priceMonth: 3_900_000, wardName: 'Phường Phú Thọ', areaName: 'Quận 6', amenities: ['window', 'balcony'] },
      { id: '9', title: 'Studio 20m2 cửa sổ tầng 3 P303, 7/10 đường số 7, Bình Tân, 4,5tr', priceMonth: 4_500_000, wardName: 'Phường An Lạc A', areaName: 'Bình Tân', amenities: ['window'] },
      { id: '10', title: 'Studio 20m2 cửa sổ thang máy P202, 7/10 đường số 7, Bình Tân, 4,5tr', priceMonth: 4_500_000, wardName: 'Phường An Lạc A', areaName: 'Bình Tân', amenities: ['window', 'elevator'] },
      { id: '11', title: 'Studio 25m2 cửa sổ P102, 19 đường số 21, An Lạc, Bình Tân, 4,9tr', priceMonth: 4_900_000, wardName: 'Phường An Lạc', areaName: 'Bình Tân' },
      { id: '12', title: 'Studio 25m2 cửa sổ P103, 631/6 Lê Đức Thọ, Gò Vấp, giá 4,8tr', priceMonth: 4_800_000, wardName: 'Phường An Nhơn', areaName: 'Gò Vấp' },
      { id: '13', title: 'Studio 28m2 tầng 1 P101, 204/131/8 An Dương Vương, 4,5tr', priceMonth: 4_500_000, wardName: 'Phường Phú Thọ', areaName: 'Quận 6' },
      { id: '14', title: 'Studio 30m2 ban công cửa sổ P301, 146 đường số 18, Bình Tân, 4,9tr', priceMonth: 4_900_000, wardName: 'Phường Bình Hưng Hòa', areaName: 'Bình Tân' },
      // 4 new production listings
      { id: '15', title: 'Căn hộ 2PN 55m2 ban công rộng P201, Lê Đức Thọ, 7,45tr', priceMonth: 7_450_000, wardName: 'Phường 13', areaName: 'Gò Vấp' },
      { id: '16', title: 'Studio 20m2 P402, 146 đường số 18, Bình Tân, 3,9tr', priceMonth: 3_900_000, wardName: 'Phường Bình Hưng Hòa', areaName: 'Bình Tân' },
      { id: '17', title: 'Studio 24m2 T01, 204/131/8 An Dương Vương, Quận 6, 4,95tr', priceMonth: 4_950_000, wardName: 'Phường Phú Thọ', areaName: 'Quận 6' },
      { id: '18', title: 'Căn hộ 1PN 35m2 P302, Nguyễn Thị Minh Khai, Quận 1, 6,99tr', priceMonth: 6_990_000, wardName: 'Phường Đa Kao', areaName: 'Quận 1' },
    ];

    const deduped = deduplicateListingTitles(fixtures18);
    expect(deduped.size).toBe(18);
    for (const item of fixtures18) {
      const t = deduped.get(item.id)!;
      expect(t.length).toBeLessThanOrEqual(65);
      expect(t).not.toContain('…');
    }
    expect(deduped.get('15')).toBe('Căn hộ 2PN 55m2 Lê Đức Thọ, Gò Vấp, 7,45tr | phongtrohcm.com');
    expect(deduped.get('16')).toContain('3,9tr');
    expect(deduped.get('17')).toContain('4,95tr');
    expect(deduped.get('18')).toContain('6,99tr');
    // Duplicate pairs distinguished by differing amenity
    expect(deduped.get('7')).not.toBe(deduped.get('8'));
    expect(deduped.get('9')).not.toBe(deduped.get('10'));
  });

  it('deduplicates by amenity -> floor -> ward, or leaves equal if nothing differs', () => {
    // 1. Differing floor
    const floorPair: ListingTitleCandidate[] = [
      { id: 'a', title: 'Studio 20m2 An Dương Vương, 3,9tr', priceMonth: 3_900_000, wardName: 'Phường 1', areaName: 'Quận 6', floor: 2 },
      { id: 'b', title: 'Studio 20m2 An Dương Vương, 3,9tr', priceMonth: 3_900_000, wardName: 'Phường 1', areaName: 'Quận 6', floor: 3 },
    ];
    const floorRes = deduplicateListingTitles(floorPair);
    expect(floorRes.get('a')).toContain('tầng 2');
    expect(floorRes.get('b')).toContain('tầng 3');

    // 2. Differing ward
    const wardPair: ListingTitleCandidate[] = [
      { id: 'c', title: 'Studio 20m2 đường số 7, 4,5tr', priceMonth: 4_500_000, wardName: 'Phường An Lạc A', areaName: 'Bình Tân' },
      { id: 'd', title: 'Studio 20m2 đường số 7, 4,5tr', priceMonth: 4_500_000, wardName: 'Phường Bình Trị Đông B', areaName: 'Bình Tân' },
    ];
    const wardRes = deduplicateListingTitles(wardPair);
    expect(wardRes.get('c')).toContain('Phường An Lạc A');
    expect(wardRes.get('d')).toContain('Phường Bình Trị Đông B');

    // 3. Cannot be distinguished -> stays equal
    const samePair: ListingTitleCandidate[] = [
      { id: 'e', title: 'Studio 20m2 An Dương Vương, 3,9tr', priceMonth: 3_900_000, wardName: 'Phường 1', areaName: 'Quận 6' },
      { id: 'f', title: 'Studio 20m2 An Dương Vương, 3,9tr', priceMonth: 3_900_000, wardName: 'Phường 1', areaName: 'Quận 6' },
    ];
    const sameRes = deduplicateListingTitles(samePair);
    expect(sameRes.get('e')).toBe(sameRes.get('f'));
  });

  it('parseFloorFromTitle extracts explicit floor only, never room or house numbers', () => {
    expect(parseFloorFromTitle('Studio 20m2 cửa sổ tầng 3 P303, 7/10 đường số 7')).toBe('3');
    expect(parseFloorFromTitle('Phòng lầu 2, Lê Lợi')).toBe('2');
    expect(parseFloorFromTitle('Kiot tầng trệt, Quang Trung')).toBe('trệt');
    expect(parseFloorFromTitle('Mặt bằng trệt, Võ Văn Kiệt')).toBe('trệt');
    expect(parseFloorFromTitle('Studio 20m2 cửa sổ T2 P202, 204/131/8 An Dương Vương')).toBe('2');
    expect(parseFloorFromTitle('Studio 20m2 cửa sổ P102, 204/131/8 An Dương Vương')).toBeNull();
    expect(parseFloorFromTitle('Studio 20m2 cửa sổ thang máy P202, 7/10 đường số 7')).toBeNull();
  });

  it('deduplicates the 4 production duplicate listings using parsed floor when amenities & ward match', () => {
    const prod4: ListingTitleCandidate[] = [
      {
        id: 'H211YB',
        title: 'Studio 20m2 cửa sổ P102, 204/131/8 An Dương Vương, 3,9tr',
        priceMonth: 3_900_000,
        wardName: 'Phường Bình Phú',
        areaName: 'Quận 6',
        amenities: ['cho_de_xe', 'cua_so'],
      },
      {
        id: '02C2W9',
        title: 'Studio 20m2 cửa sổ T2 P202, 204/131/8 An Dương Vương, 3,9tr',
        priceMonth: 3_900_000,
        wardName: 'Phường Bình Phú',
        areaName: 'Quận 6',
        amenities: ['cho_de_xe', 'cua_so'],
      },
      {
        id: '1VXXFY',
        title: 'Studio 20m2 cửa sổ tầng 3 P303, 7/10 đường số 7, Bình Tân, 4,5tr',
        priceMonth: 4_500_000,
        wardName: 'Phường An Lạc',
        areaName: 'Bình Tân',
        amenities: ['cho_de_xe', 'cua_so', 'thang_may'],
      },
      {
        id: 'JEGMAT',
        title: 'Studio 20m2 cửa sổ thang máy P202, 7/10 đường số 7, Bình Tân, 4,5tr',
        priceMonth: 4_500_000,
        wardName: 'Phường An Lạc',
        areaName: 'Bình Tân',
        amenities: ['cho_de_xe', 'cua_so', 'thang_may'],
      },
    ];

    const res = deduplicateListingTitles(prod4);
    const titles = prod4.map((p) => res.get(p.id)!);
    expect(new Set(titles).size).toBe(4);
    expect(res.get('02C2W9')).toContain('tầng 2');
    expect(res.get('1VXXFY')).toContain('tầng 3');
    expect(res.get('H211YB')).not.toContain('tầng');
    expect(res.get('JEGMAT')).not.toContain('tầng');
    for (const t of titles) {
      expect(t).not.toMatch(/\bP\d{3}\b/);
      expect(t).not.toContain('204/131/8');
      expect(t).not.toContain('7/10');
    }
  });
});
