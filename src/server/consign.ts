import { z } from 'zod';
import type { Database } from '@/db';
import { leads } from '@/db/schema';
import { formatHotlineDisplay, normalizeVnMobilePhone } from '@/lib/booking';
import { newId } from '@/lib/id';
import {
  BookingError,
  checkAndIncrementRateLimit,
  verifyTurnstileToken,
} from '@/server/booking';

export const CONSIGN_RATE_LIMIT_MAX = 5;
export const CONSIGN_RATE_LIMIT_WINDOW_SEC = 3600;

export const consignRequestSchema = z.object({
  owner_name: z
    .string()
    .trim()
    .min(2, 'Vui lòng nhập họ tên (ít nhất 2 ký tự).')
    .max(80, 'Họ tên quá dài.'),
  owner_phone: z.string().trim().min(9, 'Vui lòng nhập số điện thoại hợp lệ.'),
  area_slug: z.string().trim().min(1, 'Vui lòng chọn khu vực.').max(64),
  room_count: z.coerce.number().int().min(1, 'Số phòng tối thiểu là 1.').max(500).optional(),
  expected_price: z.string().trim().max(80).optional(),
  note: z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự.').optional(),
  turnstile_token: z.string().trim().min(1, 'Vui lòng xác nhận bạn không phải robot.'),
  utm_source: z.string().trim().max(64).optional(),
  utm_medium: z.string().trim().max(64).optional(),
  utm_campaign: z.string().trim().max(64).optional(),
  referrer_path: z.string().trim().max(255).optional(),
});

export interface CreateConsignOptions {
  ip: string;
  appEnv?: string;
  hotline?: string;
  turnstileSecretKey?: string;
  nowSec?: number;
  fetchImpl?: typeof fetch;
}

export interface CreateConsignResult {
  ok: true;
  lead_id: string;
  hotline_display: string;
  hotline_tel: string;
}

export async function createConsignLead(
  db: Database,
  rawBody: unknown,
  opts: CreateConsignOptions
): Promise<CreateConsignResult> {
  const parsed = consignRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new BookingError(
      400,
      'VALIDATION_ERROR',
      firstIssue?.message ?? 'Thông tin gửi lên chưa hợp lệ.'
    );
  }

  const data = parsed.data;
  const phoneE164 = normalizeVnMobilePhone(data.owner_phone);
  if (!phoneE164) {
    throw new BookingError(
      400,
      'INVALID_PHONE',
      'Số điện thoại không hợp lệ. Vui lòng nhập số di động Việt Nam (ví dụ 09xx...).'
    );
  }

  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const rl = await checkAndIncrementRateLimit(
    db,
    `consign:ip:${opts.ip}`,
    CONSIGN_RATE_LIMIT_MAX,
    CONSIGN_RATE_LIMIT_WINDOW_SEC,
    nowSec
  );
  if (!rl.allowed) {
    throw new BookingError(
      429,
      'RATE_LIMITED',
      'Bạn đã gửi quá nhiều yêu cầu trong 1 giờ qua. Vui lòng thử lại sau hoặc gọi trực tiếp hotline.',
      rl.retryAfterSec
    );
  }

  const turnstileOk = await verifyTurnstileToken(data.turnstile_token, opts.ip, {
    appEnv: opts.appEnv,
    secretKey: opts.turnstileSecretKey,
    fetchImpl: opts.fetchImpl,
  });
  if (!turnstileOk) {
    throw new BookingError(
      400,
      'TURNSTILE_FAILED',
      'Xác minh chống spam không thành công. Vui lòng thử lại.'
    );
  }

  const messageParts: string[] = [`Khu vực: ${data.area_slug}`];
  if (data.room_count) messageParts.push(`Số phòng: ${data.room_count}`);
  if (data.expected_price) messageParts.push(`Giá dự kiến: ${data.expected_price}`);
  if (data.note) messageParts.push(`Ghi chú: ${data.note}`);

  const leadId = `lead_${newId()}`;
  await db.insert(leads).values({
    id: leadId,
    listing_id: null,
    partner_id: null,
    landlord_id: null,
    source: 'consign_form',
    tenant_name: data.owner_name,
    tenant_phone_e164: phoneE164,
    message: messageParts.join(' · '),
    utm_source: data.utm_source ?? null,
    utm_medium: data.utm_medium ?? null,
    utm_campaign: data.utm_campaign ?? null,
    referrer_path: data.referrer_path ?? '/ky-gui',
    stage: 'new',
    created_at: nowSec,
    updated_at: nowSec,
  });

  const hotlineRaw = (opts.hotline ?? '0976701703').replace(/\D/g, '');
  return {
    ok: true,
    lead_id: leadId,
    hotline_display: formatHotlineDisplay(hotlineRaw),
    hotline_tel: hotlineRaw,
  };
}
