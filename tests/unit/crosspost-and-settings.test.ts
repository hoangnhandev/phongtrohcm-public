import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ADMIN_SETTINGS,
  parseAdminSettingsFromRows,
  validateAdminSettingsPayload,
} from '@/lib/admin-settings';
import {
  buildCrosspostTemplates,
  buildStoreZip,
  crc32,
  slugifyGroupName,
} from '@/lib/crosspost';

describe('T26 cross-post templates', () => {
  it('renders Facebook and Zalo templates matching spec §14 snapshot', () => {
    const result = buildCrosspostTemplates({
      title: 'Phòng gác lửng 22 m² cửa sổ thoáng gần HUTECH',
      slug: 'phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01',
      wardName: 'Phường 25',
      areaName: 'Bình Thạnh',
      areaSlug: 'binh-thanh',
      nearestSchoolName: 'HUTECH',
      nearestSchoolKm: 0.6,
      priceVnd: 4_500_000,
      depositVnd: 4_500_000,
      costs: {
        elecMode: 'per_kwh',
        elecPrice: 3800,
        waterMode: 'per_person',
        waterPrice: 100_000,
        parkingMode: 'per_bike',
        parkingPrice: 120_000,
        wifiMode: 'included',
        wifiPrice: 0,
        trashMode: 'fixed',
        trashPrice: 30_000,
      },
      badgeLine: 'Do phongtrohcm.com quản lý',
      photoDateLabel: '30/11/2026',
      baseUrl: 'https://phongtrohcm.com',
      groupName: 'Phòng trọ Bình Thạnh HUTECH',
      hotline: '0976701703',
    });

    expect(result.groupSlug).toBe('phong-tro-binh-thanh-hutech');
    expect(result.facebookUrl).toBe(
      'https://phongtrohcm.com/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01?utm_source=facebook&utm_medium=group&utm_campaign=phong-tro-binh-thanh-hutech'
    );
    expect(result.zaloUrl).toBe(
      'https://phongtrohcm.com/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01?utm_source=zalo&utm_medium=group&utm_campaign=phong-tro-binh-thanh-hutech'
    );

    expect(result.facebookText).toBe(
      [
        '🏠 Phòng gác lửng 22 m² cửa sổ thoáng gần HUTECH',
        '📍 Phường 25 (quận cũ Bình Thạnh) · gần HUTECH 0,6 km',
        '💰 4,5 triệu/tháng · cọc 1 tháng',
        '⚡ Điện 3,8k/kWh · 💧 Nước 100k/người · 🛵 Xe 120k/xe · 📶 Wifi đã gồm trong tiền phòng · 🗑 Rác 30k/tháng',
        '✅ Do phongtrohcm.com quản lý',
        '📸 Ảnh chụp ngày 30/11/2026',
        '👉 Xem ảnh, chi phí và đặt lịch xem: https://phongtrohcm.com/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01?utm_source=facebook&utm_medium=group&utm_campaign=phong-tro-binh-thanh-hutech',
        '⚠️ Chưa xem phòng thì chưa cọc. Hotline 0976 701 703',
        '#phongtrobinhthanh #phongtrohcm',
      ].join('\n')
    );

    // Zalo is shorter and has no hashtags
    expect(result.zaloText).not.toContain('#phongtro');
    expect(result.zaloText).toContain('utm_source=zalo');
    expect(result.zaloText).toContain('Chưa xem phòng thì chưa cọc. Hotline 0976 701 703');
    expect(result.zaloText.length).toBeLessThan(result.facebookText.length);
  });

  it('slugifies Vietnamese group names safely', () => {
    expect(slugifyGroupName('Phòng Trọ Quận 10 - ĐH Bách Khoa')).toBe(
      'phong-tro-quan-10-dh-bach-khoa'
    );
    expect(slugifyGroupName('   ')).toBe('nhom-mac-dinh');
  });

  it('builds a valid store-mode ZIP archive', () => {
    const bytes = new TextEncoder().encode('hello-phongtrohcm');
    expect(crc32(bytes)).toBeGreaterThan(0);

    const zip = buildStoreZip([
      { name: 'photo-01.webp', data: bytes },
      { name: 'photo-02.webp', data: new Uint8Array([1, 2, 3, 4]) },
    ]);

    const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // Local file header signature PK\x03\x04
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    // EOCD signature PK\x05\x06 at end - 22
    expect(dv.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    // Entry count = 2
    expect(dv.getUint16(zip.length - 12, true)).toBe(2);
  });
});

describe('T26 admin settings validation', () => {
  it('returns defaults when rows are empty', () => {
    const parsed = parseAdminSettingsFromRows([]);
    expect(parsed).toEqual(DEFAULT_ADMIN_SETTINGS);
  });

  it('validates and normalizes settings payload', () => {
    const valid = validateAdminSettingsPayload({
      indexRule: { minListings: 6, enterStreakDays: 3, exitMinListings: 3, exitStreakDays: 7 },
      expiryDays: { confirmWarnDays: 14, hideAfterDays: 21, archiveAfterDays: 60 },
      bannedPhrases: 'cọc online\n  giá ảo \ncọc online',
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.indexRule.minListings).toBe(6);
      expect(valid.data.bannedPhrases).toEqual(['cọc online', 'giá ảo']);
    }

    const invalid = validateAdminSettingsPayload({
      indexRule: { minListings: 2, enterStreakDays: 3, exitMinListings: 5, exitStreakDays: 7 },
      expiryDays: { confirmWarnDays: 14, hideAfterDays: 21, archiveAfterDays: 60 },
      bannedPhrases: [],
    });
    expect(invalid.ok).toBe(false);
  });
});
