import { z } from 'zod';
import { normalizeVnMobilePhone } from '@/lib/booking';

export const SESSION_COOKIE_NAME = 'ptc_s';
export const ZALO_OAUTH_COOKIE_NAME = 'ptc_zalo_oauth';
export const SESSION_TTL_SEC = 30 * 24 * 3600; // 30-day rolling
export const OTP_COOLDOWN_SEC = 60;
export const DEFAULT_HOTLINE_E164 = '+84976701703';

/**
 * Normalize a Vietnamese mobile phone number to E.164 (+84XXXXXXXXX).
 * Accepts 0912345678, 912345678, 84912345678, +84 912 345 678.
 */
export function normalizeVnPhoneToE164(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = normalizeVnMobilePhone(trimmed);
  if (!normalized) return null;
  return normalized.startsWith('+84') ? normalized : `+84${normalized.replace(/^0/, '')}`;
}

/**
 * Format an E.164 VN phone (+84912345678) as "+84 912 345 678".
 */
export function formatVnE164Display(phoneE164: string): string {
  const digits = phoneE164.replace(/[^\d]/g, '');
  const local9 = digits.startsWith('84')
    ? digits.slice(2)
    : digits.startsWith('0')
      ? digits.slice(1)
      : digits;
  if (local9.length !== 9) return phoneE164;
  return `+84 ${local9.slice(0, 3)} ${local9.slice(3, 6)} ${local9.slice(6)}`;
}

/**
 * Parse ADMIN_PHONES env var (comma-separated) into a Set of E.164 strings.
 * Falls back to the project hotline (+84976701703) when unset.
 */
export function parseAdminPhones(adminPhonesEnv?: string, hotlineEnv?: string): Set<string> {
  const result = new Set<string>();
  const raw = adminPhonesEnv?.trim();
  if (raw) {
    for (const part of raw.split(',')) {
      const e164 = normalizeVnPhoneToE164(part);
      if (e164) result.add(e164);
    }
  }
  if (result.size === 0) {
    const fallback = normalizeVnPhoneToE164(hotlineEnv ?? DEFAULT_HOTLINE_E164);
    if (fallback) result.add(fallback);
  }
  return result;
}

export function isAdminPhone(
  phoneE164: string | null | undefined,
  adminPhonesEnv?: string,
  hotlineEnv?: string
): boolean {
  if (!phoneE164) return false;
  const normalized = normalizeVnPhoneToE164(phoneE164);
  if (!normalized) return false;
  return parseAdminPhones(adminPhonesEnv, hotlineEnv).has(normalized);
}

export function isZaloLoginEnabled(flagEnv?: string): boolean {
  if (!flagEnv) return true; // ON by default in P1 (D16/D20)
  const v = flagEnv.trim().toLowerCase();
  return v !== 'false' && v !== '0' && v !== 'off';
}

export const otpPrecheckSchema = z.object({
  phone: z
    .string({ required_error: 'Vui lòng nhập số điện thoại.' })
    .trim()
    .min(9, 'Số điện thoại không hợp lệ.')
    .max(20, 'Số điện thoại không hợp lệ.'),
  turnstileToken: z
    .string({ required_error: 'Vui lòng xác minh bạn không phải robot.' })
    .trim()
    .min(1, 'Vui lòng xác minh bạn không phải robot.'),
});

export const authSessionSchema = z.object({
  idToken: z
    .string({ required_error: 'Thiếu mã xác thực.' })
    .trim()
    .min(10, 'Mã xác thực không hợp lệ.'),
  mode: z.enum(['login', 'verify_phone', 'merge']).optional().default('login'),
});

export const updateMeSchema = z.object({
  display_name: z
    .string()
    .trim()
    .min(2, 'Tên hiển thị cần ít nhất 2 ký tự.')
    .max(80, 'Tên hiển thị tối đa 80 ký tự.')
    .optional(),
});

export function resolveChuNhaIndexRedirect(
  user: { status: string; role: string } | null | undefined
): string | null {
  if (user && user.status === 'active') {
    return '/chu-nha/phong';
  }
  return null;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateRandomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function generatePkceChallengeS256(codeVerifier: string): Promise<string> {
  const data = new TextEncoder().encode(codeVerifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}
