import { z } from 'zod';

export const PARTNER_STATUSES = ['active', 'paused', 'ended'] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

export const PARTNER_BULK_ACTIONS = [
  'confirm_all',
  'mark_rented',
  'mark_available',
  'pause',
  'resume',
] as const;
export type PartnerBulkAction = (typeof PARTNER_BULK_ACTIONS)[number];

export const createPartnerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Tên đối tác cần ít nhất 2 ký tự.')
    .max(120, 'Tên đối tác tối đa 120 ký tự.'),
  display_name: z
    .string()
    .trim()
    .max(120, 'Tên hiển thị tối đa 120 ký tự.')
    .nullable()
    .optional(),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, 'Slug chỉ gồm chữ thường, số và dấu gạch ngang.')
    .max(100)
    .optional(),
  intro: z
    .string()
    .trim()
    .max(300, 'Giới thiệu tối đa 300 ký tự.')
    .nullable()
    .optional(),
  coverage_area_ids: z.array(z.string().trim().min(1)).max(30).optional().default([]),
  private_phone_e164: z.string().trim().max(32).nullable().optional(),
  private_zalo: z.string().trim().max(64).nullable().optional(),
  private_address: z.string().trim().max(250).nullable().optional(),
  private_note: z.string().trim().max(1000).nullable().optional(),
  commission_rate_bp: z
    .number({
      invalid_type_error: 'Hoa hồng phải là số nguyên từ 0 đến 10000 (basis point).',
      required_error: 'Hoa hồng phải là số nguyên từ 0 đến 10000 (basis point).',
    })
    .int('Hoa hồng phải là số nguyên từ 0 đến 10000 (basis point).')
    .min(0, 'Hoa hồng phải là số nguyên từ 0 đến 10000 (basis point).')
    .max(10000, 'Hoa hồng phải là số nguyên từ 0 đến 10000 (basis point).')
    .nullable()
    .optional(),
  commission_note: z.string().trim().max(300).nullable().optional(),
  status: z.enum(PARTNER_STATUSES).optional().default('active'),
});

export const updatePartnerSchema = createPartnerSchema.partial().refine(
  (val) => Object.keys(val).length > 0,
  { message: 'Không có dữ liệu nào để cập nhật.' }
);

export const partnerBulkActionSchema = z.object({
  action: z.enum(PARTNER_BULK_ACTIONS),
  listingIds: z.array(z.string().trim().min(1)).max(200).optional(),
});

export function getPartnerPublicName(partner: {
  name: string;
  display_name?: string | null;
}): string {
  const custom = partner.display_name?.trim();
  return custom ? custom : partner.name;
}

export function getPartnerInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = parts[0];
  if (!first) return 'DT';
  const second = parts[1];
  if (!second) return first.slice(0, 2).toUpperCase();
  return `${first[0] ?? ''}${second[0] ?? ''}`.toUpperCase();
}

export function formatCommissionBp(bp: number | null | undefined): string {
  if (bp === null || bp === undefined) return 'chưa chốt';
  const pct = bp / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1).replace('.', ',')}%`;
}

export function parseCommissionPercentToBp(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim().replace(',', '.');
  if (!str) return null;
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0 || num > 100) return null;
  return Math.round(num * 100);
}

export function formatPartnerStatusVi(status: PartnerStatus): string {
  switch (status) {
    case 'active':
      return 'Đang hợp tác';
    case 'paused':
      return 'Tạm dừng';
    case 'ended':
      return 'Đã ngừng';
  }
}

export function parseCoverageAreaIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

export function csvEscape(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
