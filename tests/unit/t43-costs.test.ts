import { describe, expect, it } from 'vitest';
import {
  buildCostDisplayLines,
  COST_MODES,
  formatDepositText,
  type ListingCostsInput,
} from '@/lib/costs';
import { calculateMonthlyEstimate } from '@/lib/monthly-estimate';
import { step3StrictSchema } from '@/lib/post-form';

const baseCosts: ListingCostsInput = {
  elec_mode: 'per_kwh',
  elec_price: 3800,
  water_mode: 'per_person',
  water_price: 100_000,
  parking_mode: 'unknown',
  parking_price: 0,
  wifi_mode: 'unknown',
  wifi_price: 0,
  trash_mode: 'unknown',
  trash_price: 0,
  service_mode: 'unknown',
  service_price: null,
  other_fees_json: '[]',
};

describe('T43 costs helper', () => {
  it('exports COST_MODES with all 5 states', () => {
    expect(COST_MODES).toEqual(['unknown', 'free', 'included_rent', 'included_service', 'paid']);
  });

  it('never produces Miễn phí or a price when mode is unknown', () => {
    const lines = buildCostDisplayLines({
      ...baseCosts,
      elec_mode: 'unknown',
      elec_price: 3800,
      water_mode: 'unknown',
      water_price: 100_000,
      parking_mode: 'unknown',
      wifi_mode: 'unknown',
      trash_mode: 'unknown',
      service_mode: 'unknown',
    });
    for (const line of lines) {
      expect(line.state).toBe('unknown');
      expect(line.valueText).toBe('Hỏi chủ nhà');
      expect(line.valueText).not.toContain('Miễn phí');
    }
  });

  it('produces Miễn phí ONLY when mode is free', () => {
    const lines = buildCostDisplayLines({
      ...baseCosts,
      parking_mode: 'free',
      wifi_mode: 'free',
      trash_mode: 'free',
      service_mode: 'free',
    });
    const byKey = new Map(lines.map((l) => [l.key, l]));
    expect(byKey.get('parking')?.valueText).toBe('Miễn phí');
    expect(byKey.get('wifi')?.valueText).toBe('Miễn phí');
    expect(byKey.get('trash')?.valueText).toBe('Miễn phí');
    expect(byKey.get('service')?.valueText).toBe('Miễn phí');
  });

  it('formats included_rent and included_service correctly', () => {
    const lines = buildCostDisplayLines({
      ...baseCosts,
      elec_mode: 'included',
      water_mode: 'included',
      parking_mode: 'included_rent',
      wifi_mode: 'included_service',
      trash_mode: 'included_service',
      service_mode: 'paid',
      service_price: 150_000,
    });
    const byKey = new Map(lines.map((l) => [l.key, l]));
    expect(byKey.get('elec')?.valueText).toBe('Đã bao gồm trong tiền phòng');
    expect(byKey.get('water')?.valueText).toBe('Đã bao gồm trong tiền phòng');
    expect(byKey.get('parking')?.valueText).toBe('Đã gồm trong tiền phòng');
    expect(byKey.get('wifi')?.valueText).toBe('Đã gồm trong phí dịch vụ');
    expect(byKey.get('trash')?.valueText).toBe('Đã gồm trong phí dịch vụ');
    expect(byKey.get('service')?.valueText).toBe('150.000đ/phòng/tháng');
  });

  it('falls back included_service to unknown when service_mode is not paid', () => {
    const lines = buildCostDisplayLines({
      ...baseCosts,
      wifi_mode: 'included_service',
      service_mode: 'unknown',
      service_price: null,
    });
    const wifi = lines.find((l) => l.key === 'wifi');
    expect(wifi?.state).toBe('unknown');
    expect(wifi?.valueText).toBe('Hỏi chủ nhà');
  });

  it('formats paid costs with units and other_fees_json', () => {
    const lines = buildCostDisplayLines({
      ...baseCosts,
      parking_mode: 'paid',
      parking_price: 120_000,
      wifi_mode: 'paid',
      wifi_price: 100_000,
      trash_mode: 'paid',
      trash_price: 30_000,
      service_mode: 'paid',
      service_price: 180_000,
      other_fees_json: JSON.stringify([{ name: 'Phí quản lý', price: 50_000, unit: 'phòng/tháng' }]),
    });
    const byKey = new Map(lines.map((l) => [l.key, l]));
    expect(byKey.get('parking')?.valueText).toBe('120.000đ/xe');
    expect(byKey.get('wifi')?.valueText).toBe('100.000đ/tháng');
    expect(byKey.get('trash')?.valueText).toBe('30.000đ/tháng');
    expect(byKey.get('service')?.valueText).toBe('180.000đ/phòng/tháng');
    const other = lines.find((l) => l.key === 'other');
    expect(other?.label).toBe('Phí quản lý');
    expect(other?.valueText).toBe('50.000đ/phòng/tháng');
  });

  it('formats water unit_unknown with note', () => {
    const lines = buildCostDisplayLines({
      ...baseCosts,
      water_mode: 'unit_unknown',
      water_price: 25_000,
    });
    const water = lines.find((l) => l.key === 'water');
    expect(water?.state).toBe('unit_unknown');
    expect(water?.valueText).toBe('25.000đ (chưa rõ cách tính, hỏi chủ nhà)');
  });

  it('treats null/0 deposit as Hỏi chủ nhà', () => {
    expect(formatDepositText(null, null)).toBe('Hỏi chủ nhà');
    expect(formatDepositText(0, 0)).toBe('Hỏi chủ nhà');
    expect(formatDepositText(1, null)).toBe('1 tháng');
    expect(formatDepositText(null, 4_000_000)).toBe('4.000.000đ');
  });
});

describe('T43 monthly estimate', () => {
  it('excludes unknown and unit_unknown items and builds Chưa gồm note', () => {
    const res = calculateMonthlyEstimate(4_000_000, {
      ...baseCosts,
      water_mode: 'unit_unknown',
      water_price: 25_000,
      parking_mode: 'paid',
      parking_price: 100_000,
      wifi_mode: 'unknown',
      trash_mode: 'unknown',
      service_mode: 'free',
    });
    expect(res.water).toBe(0);
    expect(res.parking).toBe(100_000);
    expect(res.wifi).toBe(0);
    expect(res.trash).toBe(0);
    expect(res.unknownItems).toEqual(['Nước', 'Wifi', 'Rác']);
    expect(res.unknownNote).toBe('Chưa gồm: Nước, Wifi, Rác (chưa có thông tin)');
  });
});

describe('T43 post-form zod defaults & validation', () => {
  it('defaults parking_mode, wifi_mode, trash_mode, service_mode to unknown', () => {
    const parsed = step3StrictSchema.safeParse({
      price_month: 4_000_000,
      deposit_amount: 4_000_000,
      elec_mode: 'per_kwh',
      elec_price: 3800,
      water_mode: 'per_person',
      water_price: 100_000,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.parking_mode).toBe('unknown');
      expect(parsed.data.wifi_mode).toBe('unknown');
      expect(parsed.data.trash_mode).toBe('unknown');
      expect(parsed.data.service_mode).toBe('unknown');
    }
  });

  it('rejects included_service when service_mode is not paid', () => {
    const parsed = step3StrictSchema.safeParse({
      price_month: 4_000_000,
      deposit_amount: 4_000_000,
      elec_mode: 'per_kwh',
      elec_price: 3800,
      water_mode: 'per_person',
      water_price: 100_000,
      wifi_mode: 'included_service',
      service_mode: 'unknown',
    });
    expect(parsed.success).toBe(false);
  });
});
