import { z } from 'zod';
import { normalizeVnPhoneToE164 } from './auth';

export const profileUpdateSchema = z.object({
  display_name: z
    .string({ required_error: 'Vui lòng nhập tên hiển thị.' })
    .trim()
    .min(2, 'Tên hiển thị cần ít nhất 2 ký tự.')
    .max(80, 'Tên hiển thị tối đa 80 ký tự.'),
  zalo_phone: z
    .string()
    .trim()
    .max(20, 'Số Zalo không hợp lệ.')
    .optional()
    .or(z.literal('')),
  bio: z
    .string()
    .trim()
    .max(300, 'Giới thiệu tối đa 300 ký tự.')
    .optional()
    .or(z.literal('')),
});

export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

export interface NormalizedProfileUpdate {
  display_name: string;
  zalo_phone: string | null;
  bio: string | null;
}

export function validateProfileUpdateInput(
  raw: unknown
): { ok: true; data: NormalizedProfileUpdate } | { ok: false; error: string } {
  const parsed = profileUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, error: first?.message ?? 'Thông tin không hợp lệ.' };
  }

  let zaloPhone: string | null = null;
  const rawZalo = parsed.data.zalo_phone?.trim() ?? '';
  if (rawZalo.length > 0) {
    const normalized = normalizeVnPhoneToE164(rawZalo);
    if (!normalized) {
      return {
        ok: false,
        error: 'Số Zalo không hợp lệ. Vui lòng nhập số di động Việt Nam (VD: 0976 701 703).',
      };
    }
    zaloPhone = normalized;
  }

  const bio = parsed.data.bio?.trim() ?? '';
  return {
    ok: true,
    data: {
      display_name: parsed.data.display_name,
      zalo_phone: zaloPhone,
      bio: bio.length > 0 ? bio : null,
    },
  };
}

/**
 * Derive 2-character uppercase initials for the account avatar circle.
 * Example: "Minh Trung Royalhomesg" -> "MT", "Nhân" -> "NH".
 */
export function getInitials(name: string | null | undefined): string {
  const cleaned = (name ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'CN';
  const parts = cleaned.split(' ').filter(Boolean);
  if (parts.length >= 2) {
    const first = parts[0]![0] ?? '';
    const second = parts[1]![0] ?? '';
    return `${first}${second}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}
