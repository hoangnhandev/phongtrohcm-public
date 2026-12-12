import { describe, expect, it, vi } from 'vitest';
import type { Database } from '@/db';
import {
  computeGeoMismatch,
  computePublicOffset,
  findNearbySchools,
  haversineKm,
  parseAddressInput,
} from '@/lib/geo-location';
import { step2StrictSchema } from '@/lib/post-form';
import { type NominatimController, searchAddresses } from '@/server/geo-address';

describe('T17 geo-location helpers', () => {
  it('computes a deterministic public offset ~160m-240m away from exact coords', () => {
    const lat = 10.8037;
    const lng = 106.7163;
    const a = computePublicOffset(lat, lng, 'draft-abc');
    const b = computePublicOffset(lat, lng, 'draft-abc');
    const c = computePublicOffset(lat, lng, 'draft-xyz');

    expect(a).toEqual(b);
    expect(a.public_lat).not.toBe(lat);
    expect(a.public_lng).not.toBe(lng);
    expect(a).not.toEqual(c);

    const distM = haversineKm(lat, lng, a.public_lat, a.public_lng) * 1000;
    expect(distM).toBeGreaterThanOrEqual(150);
    expect(distM).toBeLessThanOrEqual(250);
  });

  it('finds nearest schools and formats distances in Vietnamese', () => {
    const schools = [
      { id: 's1', slug: 'hutech', name: 'ĐH Hutech', short_name: 'ĐH Hutech', lat: 10.8017, lng: 106.7145, area_id: 'a1' },
      { id: 's2', slug: 'ftu', name: 'ĐH Ngoại thương CS2', short_name: 'ĐH Ngoại thương CS2', lat: 10.8065, lng: 106.7128, area_id: 'a1' },
      { id: 's3', slug: 'bk', name: 'ĐH Bách Khoa', short_name: 'ĐH Bách Khoa', lat: 10.7721, lng: 106.6579, area_id: 'a2' },
    ];
    const nearby = findNearbySchools(10.8037, 106.7163, schools, 2);
    expect(nearby).toHaveLength(2);
    expect(nearby[0]?.slug).toBe('hutech');
    expect(nearby[0]?.distance_label).toMatch(/^\d+,\d km$/);
  });

  it('flags GEO_MISMATCH when pin is > 5 km from ward centroid or outside HCMC', () => {
    const ok = computeGeoMismatch(10.8037, 106.7163, 10.8012, 106.7145);
    expect(ok.mismatch).toBe(false);
    expect(ok.detail).toBeNull();

    const far = computeGeoMismatch(10.7379, 106.7018, 10.8504, 106.7652);
    expect(far.mismatch).toBe(true);
    expect(far.distance_km).toBeGreaterThan(5);
    expect(far.detail).toContain('km');

    const outside = computeGeoMismatch(21.0285, 105.8542, 10.8012, 106.7145);
    expect(outside.mismatch).toBe(true);
  });

  it('parses Vietnamese street addresses into house_number + street', () => {
    expect(parseAddressInput('51 Ung Văn Khiêm')).toEqual({
      house_number: '51',
      street: 'Ung Văn Khiêm',
    });
    expect(parseAddressInput('Hẻm 51/12 Ung Văn Khiêm')).toEqual({
      house_number: 'Hẻm 51/12',
      street: 'Ung Văn Khiêm',
    });
    expect(parseAddressInput('Ung Văn Khiêm')).toEqual({
      house_number: null,
      street: 'Ung Văn Khiêm',
    });
  });

  it('validates step 2 strict schema with Vietnamese messages', () => {
    const bad = step2StrictSchema.safeParse({
      street: '',
      ward_id: '',
      area_id: '',
      lat: 21.0,
      lng: 105.8,
      hide_house_number: true,
    });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      expect(bad.error.issues.some((i) => i.message.includes('Vui lòng'))).toBe(true);
    }
  });
});

describe('T17 searchAddresses Nominatim throttle + cache', () => {
  function createMockDb(): Database {
    const wardRows = [
      {
        id: 'ward-tmt',
        slug: 'phuong-thanh-my-tay',
        name: 'Thạnh Mỹ Tây',
        centroid_lat: 10.802,
        centroid_lng: 106.716,
        source_url: 'https://example.com',
        created_at: 0,
        updated_at: 0,
      },
    ];
    const areaRows = [
      {
        id: 'area-bt',
        slug: 'quan-binh-thanh',
        name: 'Quận Bình Thạnh',
        kind: 'quan',
        centroid_lat: 10.803,
        centroid_lng: 106.71,
        seo_intro: null,
        created_at: 0,
        updated_at: 0,
      },
    ];
    const wardAreaRows = [{ ward_id: 'ward-tmt', area_id: 'area-bt', created_at: 0, updated_at: 0 }];
    const schoolRows: unknown[] = [];

    let callCount = 0;
    const responses = [wardRows, areaRows, wardAreaRows, schoolRows];
    return {
      select: () => ({
        from: () => Promise.resolve(responses[callCount++ % 4]),
      }),
    } as unknown as Database;
  }

  it('enforces <= 1 req/s throttle on Nominatim and serves repeated queries from cache', async () => {
    const state: NominatimController = { lastRequestAt: 0, cache: new Map() };
    let clock = 10_000;
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => [
        {
          display_name: 'Đường Số 99, TP.HCM',
          lat: '10.8031',
          lon: '106.7155',
          address: { road: 'Đường Số 99' },
        },
      ],
    })) as unknown as typeof fetch;

    const db = createMockDb();

    // 1st call hits Nominatim
    const r1 = await searchAddresses(db, 'Đường Số 99', {
      nowMs: () => clock,
      fetchFn: fetchMock,
      nominatimState: state,
    });
    expect(r1.source).toBe('nominatim');
    expect(r1.throttled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 2nd call with same query hits cache (no extra fetch)
    clock += 200;
    const r2 = await searchAddresses(db, 'Đường Số 99', {
      nowMs: () => clock,
      fetchFn: fetchMock,
      nominatimState: state,
    });
    expect(r2.source).toBe('cache');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 3rd call with different query within 1000ms is throttled
    clock += 200;
    const r3 = await searchAddresses(db, 'Đường Số 100', {
      nowMs: () => clock,
      fetchFn: fetchMock,
      nominatimState: state,
    });
    expect(r3.source).toBe('throttled');
    expect(r3.throttled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 4th call after >= 1000ms is allowed
    clock += 1000;
    const r4 = await searchAddresses(db, 'Đường Số 100', {
      nowMs: () => clock,
      fetchFn: fetchMock,
      nominatimState: state,
    });
    expect(r4.source).toBe('nominatim');
    expect(r4.throttled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
