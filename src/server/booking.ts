import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '@/db';
import { leads, listings, listingStatsDaily, rateLimits, viewings } from '@/db/schema';
import {
  bookingRequestSchema,
  formatHotlineDisplay,
  getIctDateString,
  isBookingSlotAvailable,
  maskVnPhoneForDisplay,
  normalizeVnMobilePhone,
  parseSlotToUnixIct,
  TURNSTILE_TEST_SECRET_KEY,
} from '@/lib/booking';
import { newId } from '@/lib/id';

export const BOOKING_RATE_LIMIT_MAX = 5;
export const BOOKING_RATE_LIMIT_WINDOW_SEC = 3600;

export class BookingError extends Error {
  status: number;
  code: string;
  message_vi: string;
  retryAfterSec?: number;

  constructor(status: number, code: string, message_vi: string, retryAfterSec?: number) {
    super(message_vi);
    this.status = status;
    this.code = code;
    this.message_vi = message_vi;
    this.retryAfterSec = retryAfterSec;
  }
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  resetAt: number;
  retryAfterSec: number;
}

export async function incrementRateLimit(
  db: Database,
  key: string,
  windowSec: number,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<void> {
  const resetAt = nowSec + windowSec;
  await db
    .insert(rateLimits)
    .values({
      key,
      count: 1,
      reset_at: resetAt,
      created_at: nowSec,
      updated_at: nowSec,
    })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.reset_at} <= ${nowSec} THEN 1 ELSE ${rateLimits.count} + 1 END`,
        reset_at: sql`CASE WHEN ${rateLimits.reset_at} <= ${nowSec} THEN ${resetAt} ELSE ${rateLimits.reset_at} END`,
        updated_at: nowSec,
      },
    });
}

/**
 * Read-only check (peek) — does NOT increment. Used for the two-phase OTP
 * rate limiting: check ALL limits first, only then increment every counter,
 * so a request rejected by a later limit does not burn earlier quotas.
 */
export async function peekRateLimit(
  db: Database,
  key: string,
  limit: number,
  windowSec: number,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<RateLimitResult> {
  const existing = await db.select().from(rateLimits).where(eq(rateLimits.key, key)).get();
  if (!existing || existing.reset_at <= nowSec) {
    return {
      allowed: true,
      count: 0,
      resetAt: nowSec + windowSec,
      retryAfterSec: 0,
    };
  }
  if (existing.count >= limit) {
    return {
      allowed: false,
      count: existing.count,
      resetAt: existing.reset_at,
      retryAfterSec: Math.max(1, existing.reset_at - nowSec),
    };
  }
  return {
    allowed: true,
    count: existing.count,
    resetAt: existing.reset_at,
    retryAfterSec: 0,
  };
}

export async function checkAndIncrementRateLimit(
  db: Database,
  key: string,
  limit: number,
  windowSec: number,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<RateLimitResult> {
  const existing = await db.select().from(rateLimits).where(eq(rateLimits.key, key)).get();

  if (!existing || existing.reset_at <= nowSec) {
    const resetAt = nowSec + windowSec;
    await db
      .insert(rateLimits)
      .values({
        key,
        count: 1,
        reset_at: resetAt,
        created_at: nowSec,
        updated_at: nowSec,
      })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: 1,
          reset_at: resetAt,
          updated_at: nowSec,
        },
      });
    return { allowed: true, count: 1, resetAt, retryAfterSec: 0 };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      count: existing.count,
      resetAt: existing.reset_at,
      retryAfterSec: Math.max(1, existing.reset_at - nowSec),
    };
  }

  const nextCount = existing.count + 1;
  await db
    .update(rateLimits)
    .set({
      count: nextCount,
      updated_at: nowSec,
    })
    .where(eq(rateLimits.key, key));

  return { allowed: true, count: nextCount, resetAt: existing.reset_at, retryAfterSec: 0 };
}

export interface TurnstileVerifyOptions {
  appEnv?: string;
  secretKey?: string;
  fetchImpl?: typeof fetch;
}

export async function verifyTurnstileToken(
  token: string,
  remoteIp: string,
  opts: TurnstileVerifyOptions = {}
): Promise<boolean> {
  const trimmed = token.trim();
  if (!trimmed || trimmed === 'invalid-token') return false;

  const env = opts.appEnv ?? 'local';
  const secret = opts.secretKey?.trim();

  // In local/staging without a real production secret, accept Cloudflare's test token
  // or our deterministic local test token so offline/Playwright e2e works reliably.
  if (env !== 'production' && (!secret || secret === TURNSTILE_TEST_SECRET_KEY)) {
    return trimmed.length >= 4;
  }

  if (!secret) {
    return false;
  }

  const fetcher = opts.fetchImpl ?? fetch;
  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', trimmed);
    if (remoteIp && remoteIp !== 'local') {
      form.set('remoteip', remoteIp);
    }
    const res = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

export interface CreateBookingOptions {
  ip: string;
  appEnv?: string;
  hotline?: string;
  turnstileSecretKey?: string;
  nowSec?: number;
  fetchImpl?: typeof fetch;
}

export interface CreateBookingResult {
  ok: true;
  lead_id: string;
  viewing_id: string;
  slot_start: number;
  slot_end: number;
  masked_phone: string;
  hotline: string;
}

export async function createBookingLead(
  db: Database,
  rawBody: unknown,
  opts: CreateBookingOptions
): Promise<CreateBookingResult> {
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const hotlineDisplay = formatHotlineDisplay(opts.hotline);

  // 1. Validate input
  const parsed = bookingRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new BookingError(
      400,
      'VALIDATION_ERROR',
      firstIssue?.message ?? 'Thông tin đặt lịch chưa hợp lệ.'
    );
  }
  const input = parsed.data;

  const phoneE164 = normalizeVnMobilePhone(input.phone);
  if (!phoneE164) {
    throw new BookingError(
      400,
      'INVALID_PHONE',
      'Số điện thoại di động Việt Nam không hợp lệ.'
    );
  }

  const slot = parseSlotToUnixIct(input.date, input.time);
  if (!slot) {
    throw new BookingError(400, 'INVALID_SLOT', 'Ngày hoặc giờ xem phòng không hợp lệ.');
  }

  if (!isBookingSlotAvailable(input.date, input.time, nowSec * 1000)) {
    throw new BookingError(
      400,
      'PAST_SLOT',
      'Khung giờ này đã qua hoặc quá sát giờ hiện tại. Vui lòng chọn khung giờ khác (trước ít nhất 1 giờ).'
    );
  }

  // 2. Rate limit: 5 bookings / hour / IP
  const ipKey = `booking:ip:${opts.ip.slice(0, 64)}`;
  const rl = await checkAndIncrementRateLimit(
    db,
    ipKey,
    BOOKING_RATE_LIMIT_MAX,
    BOOKING_RATE_LIMIT_WINDOW_SEC,
    nowSec
  );
  if (!rl.allowed) {
    throw new BookingError(
      429,
      'RATE_LIMITED',
      `Bạn đã đặt lịch quá nhiều lần. Vui lòng thử lại sau hoặc gọi ${hotlineDisplay}.`,
      rl.retryAfterSec
    );
  }

  // 3. Turnstile verification
  const turnstileOk = await verifyTurnstileToken(input.turnstile_token, opts.ip, {
    appEnv: opts.appEnv,
    secretKey: opts.turnstileSecretKey,
    fetchImpl: opts.fetchImpl,
  });
  if (!turnstileOk) {
    throw new BookingError(
      400,
      'TURNSTILE_FAILED',
      'Xác minh bảo mật thất bại. Vui lòng thử lại.'
    );
  }

  // 4. Verify listing exists and is active (and not demo in production)
  const listingConditions = [eq(listings.id, input.listing_id), eq(listings.status, 'active')];
  if (opts.appEnv === 'production') {
    listingConditions.push(eq(listings.is_demo, false));
  }

  const listing = await db
    .select({
      id: listings.id,
      partner_id: listings.partner_id,
      landlord_id: listings.landlord_id,
    })
    .from(listings)
    .where(and(...listingConditions))
    .get();

  if (!listing) {
    throw new BookingError(
      404,
      'LISTING_NOT_FOUND',
      'Tin đăng không tồn tại hoặc đã ngừng cho thuê.'
    );
  }

  // 5. Persist lead + viewing + daily stats
  const leadId = `lead_${newId()}`;
  const viewingId = `vw_${newId()}`;

  await db.insert(leads).values({
    id: leadId,
    listing_id: listing.id,
    source: 'booking',
    tenant_name: input.tenant_name,
    tenant_phone_e164: phoneE164,
    message: input.note ?? null,
    utm_source: input.utm_source ?? null,
    utm_medium: input.utm_medium ?? null,
    utm_campaign: input.utm_campaign ?? null,
    referrer_path: input.referrer_path ?? null,
    stage: 'new',
    partner_id: listing.partner_id ?? null,
    landlord_id: listing.landlord_id ?? null,
    created_at: nowSec,
    updated_at: nowSec,
  });

  await db.insert(viewings).values({
    id: viewingId,
    lead_id: leadId,
    listing_id: listing.id,
    slot_start: slot.slotStart,
    slot_end: slot.slotEnd,
    status: 'requested',
    created_at: nowSec,
    updated_at: nowSec,
  });

  const todayIct = getIctDateString(nowSec * 1000);
  await db
    .insert(listingStatsDaily)
    .values({
      listing_id: listing.id,
      date: todayIct,
      views: 0,
      zalo_clicks: 0,
      call_clicks: 0,
      bookings: 1,
      created_at: nowSec,
      updated_at: nowSec,
    })
    .onConflictDoUpdate({
      target: [listingStatsDaily.listing_id, listingStatsDaily.date],
      set: {
        bookings: sql`${listingStatsDaily.bookings} + 1`,
        updated_at: nowSec,
      },
    });

  return {
    ok: true,
    lead_id: leadId,
    viewing_id: viewingId,
    slot_start: slot.slotStart,
    slot_end: slot.slotEnd,
    masked_phone: maskVnPhoneForDisplay(phoneE164),
    hotline: hotlineDisplay,
  };
}
