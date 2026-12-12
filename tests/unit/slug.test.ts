import { describe, expect, it } from 'vitest';
import {
  detectDirtyListingSlug,
  listingSlugFromTitle,
  resolveCanonicalListingRedirect,
  toSlug,
} from '@/lib/slug';

describe('toSlug', () => {
  it('strips Vietnamese diacritics and maps đ/Đ to d', () => {
    expect(toSlug('Phường Đa Kao')).toBe('phuong-da-kao');
    expect(toSlug('Đường Điện Biên Phủ')).toBe('duong-dien-bien-phu');
    expect(toSlug('TP. Thủ Đức')).toBe('tp-thu-duc');
    expect(toSlug('Bình Thạnh')).toBe('binh-thanh');
    expect(toSlug('Đại học Bách Khoa TP.HCM')).toBe('dai-hoc-bach-khoa-tp-hcm');
  });

  it('handles punctuation, extra spaces, and mixed case', () => {
    expect(toSlug('  Phòng trọ   Quận 10 — giá rẻ!  ')).toBe('phong-tro-quan-10-gia-re');
    expect(toSlug('---Hello---World---')).toBe('hello-world');
  });
});

describe('listingSlugFromTitle', () => {
  it('sanitizes phone numbers, Zalo IDs, and URLs out of listing slugs', () => {
    const phoneSlug = listingSlugFromTitle('Phòng đẹp gọi 0909123456 ngay', '9Y5DPF');
    expect(phoneSlug).not.toMatch(/\d{8,}/);
    expect(phoneSlug).toContain('da-an-sdt');
    expect(phoneSlug.endsWith('-9y5dpf')).toBe(true);

    const zaloSlug = listingSlugFromTitle('Phòng trọ zalo 0912345678 hoặc zalo: abcd12', 'AB12CD');
    expect(zaloSlug).not.toMatch(/\d{8,}/);
    expect(zaloSlug).not.toMatch(/zalo-?\d+/);
    expect(zaloSlug.endsWith('-ab12cd')).toBe(true);

    const urlSlug = listingSlugFromTitle('Xem thêm https://example.com và www.abc.vn', 'XY98ZW');
    expect(urlSlug).not.toMatch(/\b(?:https?|www)\b/);
    expect(urlSlug).toContain('da-an-lien-ket');
    expect(urlSlug.endsWith('-xy98zw')).toBe(true);
  });

  it('falls back to phong-<publicId> when nothing remains', () => {
    expect(listingSlugFromTitle('   ---   ', 'AB12CD')).toBe('phong-ab12cd');
  });
});

describe('detectDirtyListingSlug', () => {
  it('returns regenerated clean slug for dirty slugs and null for clean slugs', () => {
    const dirty = detectDirtyListingSlug({
      title: 'QA test sửa gọi [đã ẩn SĐT] ngay',
      slug: 'qa-test-sua-goi-0909123456-zalo-ngay-9y5dpf',
      public_id: '9Y5DPF',
    });
    expect(dirty).toBe('qa-test-sua-goi-da-an-sdt-ngay-9y5dpf');

    const clean = detectDirtyListingSlug({
      title: 'Phòng trọ mới xây Bình Thạnh',
      slug: 'phong-tro-moi-xay-binh-thanh-ab12cd',
      public_id: 'AB12CD',
    });
    expect(clean).toBeNull();
  });
});

describe('resolveCanonicalListingRedirect', () => {
  const listing = { slug: 'phong-dep-da-an-sdt-9y5dpf', public_id: '9Y5DPF' };

  it('redirects dirty path to canonical path while preserving query string', () => {
    expect(
      resolveCanonicalListingRedirect(
        '/phong/qa-test-sua-goi-0909123456-9y5dpf-9Y5DPF',
        '?utm_source=zalo',
        listing
      )
    ).toBe('/phong/phong-dep-da-an-sdt-9y5dpf-9Y5DPF?utm_source=zalo');
  });

  it('returns null when pathname is already canonical', () => {
    expect(
      resolveCanonicalListingRedirect('/phong/phong-dep-da-an-sdt-9y5dpf-9Y5DPF', '', listing)
    ).toBeNull();
  });
});
