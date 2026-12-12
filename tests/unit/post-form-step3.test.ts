import { describe, expect, it } from 'vitest';
import {
  computeMonthlyEstimateVnd,
  formatVndInput,
  parseVndInput,
  step3AutosaveSchema,
  step3StrictSchema,
} from '@/lib/post-form';

describe('T18 Step 3 cost helpers', () => {
  it('parses and formats VND inputs cleanly', () => {
    expect(parseVndInput('4.200.000')).toBe(4_200_000);
    expect(parseVndInput(' 3,800 ')).toBe(3800);
    expect(parseVndInput('0')).toBe(0);
    expect(parseVndInput(100_000)).toBe(100_000);
    expect(parseVndInput('')).toBeNull();
    expect(parseVndInput('abc')).toBeNull();
    expect(parseVndInput(-100)).toBeNull();

    expect(formatVndInput(4_200_000)).toBe('4.200.000');
    expect(formatVndInput(0)).toBe('0');
    expect(formatVndInput(null)).toBe('');
  });

  it('computes monthly estimate matching 06b3 design (4.700.000đ/tháng)', () => {
    const est = computeMonthlyEstimateVnd({
      price_month: 4_200_000,
      elec_mode: 'per_kwh',
      elec_price: 3800,
      water_mode: 'per_person',
      water_price: 100_000,
      parking_mode: 'paid',
      parking_price: 100_000,
      wifi_mode: 'free',
      wifi_price: 0,
      trash_mode: 'free',
      trash_price: 0,
      other_fees: [],
    });
    expect(est).toBe(4_700_000);
  });

  it('computes monthly estimate across all electricity and water modes', () => {
    // state elec (2500 * 80 = 200k) + per_m3 water (25k * 4 = 100k) + wifi 50k + trash 50k + other 100k
    const estStateM3 = computeMonthlyEstimateVnd({
      price_month: 3_000_000,
      elec_mode: 'state',
      elec_price: 0,
      water_mode: 'per_m3',
      water_price: 25_000,
      parking_mode: 'free',
      parking_price: 0,
      wifi_mode: 'paid',
      wifi_price: 50_000,
      trash_mode: 'paid',
      trash_price: 50_000,
      other_fees: [{ amount: 100_000 }],
    });
    expect(estStateM3).toBe(3_500_000);

    // fixed elec 200k + fixed water 100k
    const estFixed = computeMonthlyEstimateVnd({
      price_month: 4_000_000,
      elec_mode: 'fixed',
      elec_price: 200_000,
      water_mode: 'fixed',
      water_price: 100_000,
      parking_mode: 'free',
      parking_price: 0,
      wifi_mode: 'free',
      wifi_price: 0,
      trash_mode: 'free',
      trash_price: 0,
    });
    expect(estFixed).toBe(4_300_000);

    // included elec + included water
    const estIncluded = computeMonthlyEstimateVnd({
      price_month: 5_000_000,
      elec_mode: 'included',
      elec_price: 0,
      water_mode: 'included',
      water_price: 0,
      parking_mode: 'free',
      parking_price: 0,
      wifi_mode: 'free',
      wifi_price: 0,
      trash_mode: 'free',
      trash_price: 0,
    });
    expect(estIncluded).toBe(5_000_000);
  });
});

describe('T18 step3StrictSchema validation', () => {
  const validBase = {
    price_month: '4.200.000',
    deposit_amount: '4.200.000',
    elec_mode: 'per_kwh' as const,
    elec_price: '3.800',
    water_mode: 'per_person' as const,
    water_price: '100.000',
    parking_mode: 'paid',
    parking_price: '100.000',
    wifi_mode: 'free',
    wifi_price: null,
    trash_mode: 'paid',
    trash_price: '30.000',
    other_fees: [],
  };

  it('accepts complete valid costs across every mode', () => {
    expect(step3StrictSchema.safeParse(validBase).success).toBe(true);

    // elec_mode = state without elec_price
    expect(
      step3StrictSchema.safeParse({ ...validBase, elec_mode: 'state', elec_price: null }).success
    ).toBe(true);

    // elec_mode = fixed with 0 (free)
    expect(
      step3StrictSchema.safeParse({ ...validBase, elec_mode: 'fixed', elec_price: '0' }).success
    ).toBe(true);

    // water_mode = per_m3
    expect(
      step3StrictSchema.safeParse({ ...validBase, water_mode: 'per_m3', water_price: '20.000' })
        .success
    ).toBe(true);

    // water_mode = fixed with 0
    expect(
      step3StrictSchema.safeParse({ ...validBase, water_mode: 'fixed', water_price: '0' }).success
    ).toBe(true);

    // wifi paid + other fees
    expect(
      step3StrictSchema.safeParse({
        ...validBase,
        wifi_mode: 'paid',
        wifi_price: '100.000',
        trash_mode: 'free',
        trash_price: '0',
        other_fees: [{ name: 'Dịch vụ chung', amount: '150.000', unit: 'đ/tháng' }],
      }).success
    ).toBe(true);
  });

  it('blocks missing core costs with Vietnamese messages', () => {
    const missingTrash = step3StrictSchema.safeParse({ ...validBase, trash_mode: 'paid', trash_price: '' });
    expect(missingTrash.success).toBe(false);
    if (!missingTrash.success) {
      expect(missingTrash.error.issues[0]?.path).toEqual(['trash_price']);
      expect(missingTrash.error.issues[0]?.message).toBe('Vui lòng nhập phí rác.');
    }

    const missingElec = step3StrictSchema.safeParse({ ...validBase, elec_price: '' });
    expect(missingElec.success).toBe(false);

    const missingWater = step3StrictSchema.safeParse({ ...validBase, water_price: '' });
    expect(missingWater.success).toBe(false);

    const missingParking = step3StrictSchema.safeParse({ ...validBase, parking_mode: 'paid', parking_price: '' });
    expect(missingParking.success).toBe(false);

    const missingWifi = step3StrictSchema.safeParse({
      ...validBase,
      wifi_mode: 'paid',
      wifi_price: '',
    });
    expect(missingWifi.success).toBe(false);

    const missingRent = step3StrictSchema.safeParse({ ...validBase, price_month: '' });
    expect(missingRent.success).toBe(false);

    const missingDeposit = step3StrictSchema.safeParse({ ...validBase, deposit_amount: '' });
    expect(missingDeposit.success).toBe(false);
  });

  it('allows partial payloads in step3AutosaveSchema', () => {
    const partial = step3AutosaveSchema.safeParse({
      price_month: '4.200.000',
      elec_mode: 'per_kwh',
      trash_price: '',
    });
    expect(partial.success).toBe(true);
  });
});
