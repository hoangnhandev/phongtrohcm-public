import { describe, expect, it } from 'vitest';
import {
  createPartnerSchema,
  csvEscape,
  formatCommissionBp,
  formatPartnerStatusVi,
  getPartnerInitials,
  getPartnerPublicName,
  parseCommissionPercentToBp,
  parseCoverageAreaIds,
  partnerBulkActionSchema,
  updatePartnerSchema,
} from '@/lib/partners';
import { buildPartnerReportCsv } from '@/server/partners';

describe('partners domain helpers (T23b)', () => {
  it('resolves public name as display_name ?? name', () => {
    expect(getPartnerPublicName({ name: 'Minh Trung Royalhomesg', display_name: null })).toBe(
      'Minh Trung Royalhomesg'
    );
    expect(getPartnerPublicName({ name: 'Minh Trung Royalhomesg', display_name: '   ' })).toBe(
      'Minh Trung Royalhomesg'
    );
    expect(
      getPartnerPublicName({ name: 'Minh Trung Royalhomesg', display_name: 'RoyalHome SG' })
    ).toBe('RoyalHome SG');
  });

  it('computes 2-letter initials', () => {
    expect(getPartnerInitials('Minh Trung Royalhomesg')).toBe('MT');
    expect(getPartnerInitials('Phúc')).toBe('PH');
    expect(getPartnerInitials('')).toBe('DT');
  });

  it('formats and parses nullable commission rate in basis points', () => {
    expect(formatCommissionBp(null)).toBe('chưa chốt');
    expect(formatCommissionBp(undefined)).toBe('chưa chốt');
    expect(formatCommissionBp(500)).toBe('5%');
    expect(formatCommissionBp(750)).toBe('7,5%');

    expect(parseCommissionPercentToBp('')).toBeNull();
    expect(parseCommissionPercentToBp(null)).toBeNull();
    expect(parseCommissionPercentToBp('5')).toBe(500);
    expect(parseCommissionPercentToBp('7,5')).toBe(750);
    expect(parseCommissionPercentToBp('150')).toBeNull();
    expect(parseCommissionPercentToBp('-1')).toBeNull();
  });

  it('formats partner status in Vietnamese', () => {
    expect(formatPartnerStatusVi('active')).toBe('Đang hợp tác');
    expect(formatPartnerStatusVi('paused')).toBe('Tạm dừng');
    expect(formatPartnerStatusVi('ended')).toBe('Đã ngừng');
  });

  it('parses coverage_area_ids_json safely', () => {
    expect(parseCoverageAreaIds('["binh-thanh","go-vap"]')).toEqual(['binh-thanh', 'go-vap']);
    expect(parseCoverageAreaIds('invalid-json')).toEqual([]);
    expect(parseCoverageAreaIds(null)).toEqual([]);
  });

  it('validates create/update/bulk schemas', () => {
    expect(createPartnerSchema.safeParse({ name: 'A' }).success).toBe(false);
    expect(
      createPartnerSchema.safeParse({
        name: 'Nhà trọ Phúc Hưng',
        commission_rate_bp: null,
        private_phone_e164: '+84901234567',
      }).success
    ).toBe(true);

    expect(updatePartnerSchema.safeParse({}).success).toBe(false);
    expect(updatePartnerSchema.safeParse({ status: 'paused' }).success).toBe(true);

    expect(partnerBulkActionSchema.safeParse({ action: 'confirm_all' }).success).toBe(true);
    expect(
      partnerBulkActionSchema.safeParse({ action: 'mark_rented', listingIds: ['lst_1'] }).success
    ).toBe(true);
    expect(partnerBulkActionSchema.safeParse({ action: 'delete_all' }).success).toBe(false);
  });

  it('escapes CSV values and builds partner report CSV', () => {
    expect(csvEscape('Minh Trung, "HCM"')).toBe('"Minh Trung, ""HCM"""');
    const csv = buildPartnerReportCsv({
      partner_id: 'prt_1',
      partner_name: 'Minh Trung Royalhomesg',
      month: '2026-12',
      total_listings: 18,
      active_listings: 10,
      available_listings: 6,
      views_total: 420,
      leads_total: 23,
      leads_by_source: { booking: 10, zalo_click: 13 },
      viewings_total: 4,
      viewings_done: 2,
      closed_won: 1,
      commission_rate_bp: null,
      commission_total_vnd: 0,
    });
    expect(csv).toContain('Minh Trung Royalhomesg');
    expect(csv).toContain('chưa chốt');
    expect(csv).toContain('2026-12');
  });
});
