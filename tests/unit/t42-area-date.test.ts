import { describe, expect, it } from 'vitest';
import { hasKnownArea } from '@/lib/area';
import { formatIctDM, formatIctDMY, formatIctDateTime } from '@/lib/date-ict';
import { formatCaptureDate } from '@/lib/home-helpers';
import { buildListingJsonLd } from '@/lib/seo';

describe('T42: hasKnownArea', () => {
  it('returns false for 0, negative, null, undefined, and NaN', () => {
    expect(hasKnownArea(0)).toBe(false);
    expect(hasKnownArea(-1)).toBe(false);
    expect(hasKnownArea(-12.5)).toBe(false);
    expect(hasKnownArea(null)).toBe(false);
    expect(hasKnownArea(undefined)).toBe(false);
    expect(hasKnownArea(Number.NaN)).toBe(false);
  });

  it('returns true for positive finite numbers', () => {
    expect(hasKnownArea(0.5)).toBe(true);
    expect(hasKnownArea(15)).toBe(true);
    expect(hasKnownArea(22.5)).toBe(true);
  });
});

describe('T42: buildListingJsonLd floorSize', () => {
  const baseInput = {
    title: 'Phòng trọ test',
    description: 'Mô tả phòng trọ test',
    url: '/phong/phong-tro-test-T42001',
    type: 'phong-tro' as const,
    areaM2: 0,
    wardName: 'Phường 25',
    areaName: 'Bình Thạnh',
    publicLat: 10.8,
    publicLng: 106.7,
    priceMonth: 3_500_000,
    status: 'active' as const,
    ownerKind: 'partner' as const,
    images: [],
    amenities: [],
  };

  it('omits floorSize when areaM2 is 0', () => {
    const schema = buildListingJsonLd({ ...baseInput, areaM2: 0 });
    expect(schema).not.toHaveProperty('floorSize');
  });

  it('includes floorSize when areaM2 > 0', () => {
    const schema = buildListingJsonLd({ ...baseInput, areaM2: 22 });
    expect(schema.floorSize).toEqual({
      '@type': 'QuantitativeValue',
      value: 22,
      unitCode: 'MTK',
    });
  });
});

describe('T42: ICT date formatting', () => {
  // 2026-12-09T18:29:00Z === 2026-12-10T01:29:00+07:00
  const utcEveningMs = Date.parse('2026-12-09T18:29:00Z');
  const utcEveningSec = Math.floor(utcEveningMs / 1000);

  // 2026-12-09T16:30:00Z === 2026-12-09T23:30:00+07:00
  const ictLateNightSec = Math.floor(Date.parse('2026-12-09T16:30:00Z') / 1000);

  it('formats 2026-12-09T18:29:00Z as 10/12 in ICT regardless of runtime TZ', () => {
    expect(formatIctDM(utcEveningSec)).toBe('10/12');
    expect(formatIctDM(utcEveningMs)).toBe('10/12');
    expect(formatIctDMY(utcEveningSec)).toBe('10/12/2026');
    expect(formatCaptureDate(utcEveningSec)).toBe('10/12/2026');
    expect(formatIctDateTime(utcEveningSec)).toBe('01:29 10/12/2026');
  });

  it('keeps 23:30 ICT on the same day (09/12)', () => {
    expect(formatIctDM(ictLateNightSec)).toBe('09/12');
    expect(formatIctDMY(ictLateNightSec)).toBe('09/12/2026');
  });
});
