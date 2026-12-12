import { describe, expect, it } from 'vitest';
import {
  calculateMonthlyEstimate,
  DEFAULT_KWH_PER_PERSON,
  DEFAULT_M3_PER_PERSON,
  parseOtherFees,
  type MonthlyEstimateCosts,
} from '@/lib/monthly-estimate';

const BASE_COSTS: MonthlyEstimateCosts = {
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
};

describe('calculateMonthlyEstimate (SPEC §4)', () => {
  it('computes default 1 occupant with 80 kWh/person', () => {
    const res = calculateMonthlyEstimate(4_200_000, BASE_COSTS);
    expect(res.kwhPerPerson).toBe(DEFAULT_KWH_PER_PERSON);
    expect(res.totalKwh).toBe(80);
    expect(res.elec).toBe(3800 * 80); // 304,000
    expect(res.water).toBe(100_000);
    expect(res.parking).toBe(100_000);
    expect(res.wifi).toBe(0);
    expect(res.trash).toBe(20_000);
    expect(res.total).toBe(4_200_000 + 304_000 + 100_000 + 100_000 + 20_000);
  });

  it('scales per_kwh elec, per_person water, and default vehicles by occupants n', () => {
    const res = calculateMonthlyEstimate(4_200_000, BASE_COSTS, { occupants: 2 });
    expect(res.occupants).toBe(2);
    expect(res.vehicles).toBe(2);
    expect(res.totalKwh).toBe(160);
    expect(res.elec).toBe(3800 * 80 * 2); // 608,000
    expect(res.water).toBe(200_000);
    expect(res.parking).toBe(200_000);
    expect(res.trash).toBe(20_000);
    expect(res.total).toBe(4_200_000 + 608_000 + 200_000 + 200_000 + 20_000);
  });

  it('supports settings override for KWH_PER_PERSON', () => {
    const res = calculateMonthlyEstimate(4_200_000, BASE_COSTS, {
      occupants: 1,
      kwhPerPerson: 100,
    });
    expect(res.kwhPerPerson).toBe(100);
    expect(res.totalKwh).toBe(100);
    expect(res.elec).toBe(380_000);
    expect(res.total).toBe(4_800_000);
  });

  it('handles included=0 for elec, water, parking, wifi, trash', () => {
    const res = calculateMonthlyEstimate(5_000_000, {
      elec_mode: 'included',
      elec_price: 4000,
      water_mode: 'included',
      water_price: 100_000,
      parking_mode: 'included_rent',
      parking_price: 150_000,
      wifi_mode: 'included_rent',
      wifi_price: 100_000,
      trash_mode: 'included_rent',
      trash_price: 30_000,
    });
    expect(res.elec).toBe(0);
    expect(res.water).toBe(0);
    expect(res.parking).toBe(0);
    expect(res.wifi).toBe(0);
    expect(res.trash).toBe(0);
    expect(res.total).toBe(5_000_000);
  });

  it('handles fixed elec and fixed water', () => {
    const res = calculateMonthlyEstimate(
      3_500_000,
      {
        elec_mode: 'fixed',
        elec_price: 250_000,
        water_mode: 'fixed',
        water_price: 80_000,
        parking_mode: 'paid',
        parking_price: 100_000,
        wifi_mode: 'paid',
        wifi_price: 50_000,
        trash_mode: 'paid',
        trash_price: 20_000,
      },
      { occupants: 2, vehicles: 1 }
    );
    expect(res.elec).toBe(250_000);
    expect(res.water).toBe(80_000);
    expect(res.parking).toBe(100_000);
    expect(res.wifi).toBe(50_000);
    expect(res.trash).toBe(20_000);
    expect(res.total).toBe(4_000_000);
  });

  it('handles water per_m3 with M3_PER_PERSON (4)', () => {
    const res = calculateMonthlyEstimate(
      5_800_000,
      {
        ...BASE_COSTS,
        water_mode: 'per_m3',
        water_price: 25_000,
      },
      { occupants: 2 }
    );
    expect(res.water).toBe(25_000 * DEFAULT_M3_PER_PERSON * 2); // 200,000
  });

  it('includes service_price and other_fees_json', () => {
    const res = calculateMonthlyEstimate(4_000_000, {
      ...BASE_COSTS,
      service_price: 150_000,
      other_fees_json: JSON.stringify([
        { label: 'Thang máy', amount: 50_000 },
        { name: 'Vệ sinh chung', price: 30_000 },
      ]),
    });
    expect(res.service).toBe(150_000);
    expect(res.other).toBe(80_000);
    expect(res.total).toBe(4_000_000 + 304_000 + 100_000 + 100_000 + 20_000 + 150_000 + 80_000);
  });

  it('returns 0 for malformed other_fees_json', () => {
    expect(parseOtherFees('not-json')).toBe(0);
    expect(parseOtherFees(null)).toBe(0);
  });
});
