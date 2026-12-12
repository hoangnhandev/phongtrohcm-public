import { z } from 'zod';

export const BOOKING_TIME_SLOTS = [
  '08:00',
  '09:00',
  '10:00',
  '11:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
  '18:30',
] as const;

export type BookingTimeSlot = (typeof BOOKING_TIME_SLOTS)[number];

export const DEFAULT_HOTLINE_RAW = '0976701703';
export const DEFAULT_HOTLINE_DISPLAY = '0976 701 703';
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';
export const TURNSTILE_TEST_SECRET_KEY = '1x0000000000000000000000000000000AA';

const VN_MOBILE_REGEX = /^0(3|5|7|8|9)\d{8}$/;

/**
 * Normalize a Vietnamese mobile number to E.164 (+84xxxxxxxxx).
 * Accepts: "0901234567", "90 123 4567", "+84 90 123 4567", "84901234567", "090-123-4567".
 * Returns null if not a valid 10-digit VN mobile number.
 */
export function normalizeVnMobilePhone(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s.\-()]/g, '');
  if (!cleaned) return null;

  let local = cleaned;
  if (local.startsWith('+84')) {
    local = `0${local.slice(3)}`;
  } else if (local.startsWith('84') && local.length === 11) {
    local = `0${local.slice(2)}`;
  } else if (/^[35789]\d{8}$/.test(local)) {
    // User typed without leading 0 because the input already shows "+84" prefix
    local = `0${local}`;
  }

  if (!VN_MOBILE_REGEX.test(local)) return null;
  return `+84${local.slice(1)}`;
}

/**
 * Mask a normalized E.164 VN phone for display in the success sheet:
 * "+84901234567" -> "+84 90 123 45xx"
 */
export function maskVnPhoneForDisplay(e164: string): string {
  const digits = e164.replace(/\D/g, '');
  const local9 = digits.startsWith('84') ? digits.slice(2) : digits.replace(/^0/, '');
  if (local9.length !== 9) return e164;
  return `+84 ${local9.slice(0, 2)} ${local9.slice(2, 5)} ${local9.slice(5, 7)}xx`;
}

export function formatHotlineDisplay(raw?: string): string {
  const digits = (raw ?? DEFAULT_HOTLINE_RAW).replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  return DEFAULT_HOTLINE_DISPLAY;
}

const ICT_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface BookingDateOption {
  ymd: string;
  dmy: string;
  dmyFull: string;
  shortLabel: string;
  fullDay: string;
  isToday: boolean;
}

const SHORT_DAYS_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const FULL_DAYS_VI = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/**
 * Generate upcoming booking date options in Asia/Ho_Chi_Minh (UTC+7).
 */
export function getVietnamBookingDateOptions(
  nowMs = Date.now(),
  count = 5
): BookingDateOption[] {
  const nowIct = new Date(nowMs + ICT_OFFSET_MS);
  return Array.from({ length: count }, (_, idx) => {
    const d = new Date(
      Date.UTC(nowIct.getUTCFullYear(), nowIct.getUTCMonth(), nowIct.getUTCDate() + idx)
    );
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const dow = d.getUTCDay();
    return {
      ymd: `${yyyy}-${mm}-${dd}`,
      dmy: `${dd}/${mm}`,
      dmyFull: `${dd}/${mm}/${yyyy}`,
      shortLabel: idx === 0 ? 'Hôm nay' : SHORT_DAYS_VI[dow]!,
      fullDay: FULL_DAYS_VI[dow]!,
      isToday: idx === 0,
    };
  });
}

/**
 * Format a timestamp as YYYY-MM-DD in Asia/Ho_Chi_Minh (UTC+7).
 */
export function getIctDateString(nowMs = Date.now()): string {
  const d = new Date(nowMs + ICT_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Parse a YYYY-MM-DD date and HH:MM time in ICT (+07:00) into unix epoch seconds.
 * Viewing duration is 20 minutes (1200 seconds).
 */
export function parseSlotToUnixIct(
  dateYmd: string,
  timeHm: string
): { slotStart: number; slotEnd: number } | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateYmd);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeHm);
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return null;
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - ICT_OFFSET_MS;
  const verify = new Date(utcMs + ICT_OFFSET_MS);
  if (
    verify.getUTCFullYear() !== year ||
    verify.getUTCMonth() + 1 !== month ||
    verify.getUTCDate() !== day
  ) {
    return null;
  }

  const slotStart = Math.floor(utcMs / 1000);
  return { slotStart, slotEnd: slotStart + 20 * 60 };
}

export const BOOKING_MIN_LEAD_SEC = 60 * 60;

/**
 * Check whether a (dateYmd, timeHm) viewing slot in Asia/Ho_Chi_Minh (UTC+7)
 * is still bookable (at least BOOKING_MIN_LEAD_SEC in the future).
 */
export function isBookingSlotAvailable(
  dateYmd: string,
  timeHm: string,
  nowMs = Date.now()
): boolean {
  const parsed = parseSlotToUnixIct(dateYmd, timeHm);
  if (!parsed) return false;
  const minStartSec = Math.floor(nowMs / 1000) + BOOKING_MIN_LEAD_SEC;
  return parsed.slotStart >= minStartSec;
}

export const bookingRequestSchema = z.object({
  listing_id: z.string().trim().min(1, 'Thiếu mã tin đăng.'),
  tenant_name: z
    .string()
    .trim()
    .min(2, 'Vui lòng nhập tên của bạn (ít nhất 2 ký tự).')
    .max(80, 'Tên không được quá 80 ký tự.'),
  phone: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập số điện thoại.')
    .refine((v) => normalizeVnMobilePhone(v) !== null, {
      message: 'Số điện thoại di động Việt Nam không hợp lệ.',
    }),
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Vui lòng chọn ngày xem phòng hợp lệ.'),
  time: z.enum(BOOKING_TIME_SLOTS, {
    errorMap: () => ({ message: 'Vui lòng chọn khung giờ xem phòng hợp lệ.' }),
  }),
  note: z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự.').optional(),
  turnstile_token: z.string().trim().min(1, 'Vui lòng hoàn thành xác minh bảo mật.'),
  utm_source: z.string().trim().max(100).optional(),
  utm_medium: z.string().trim().max(100).optional(),
  utm_campaign: z.string().trim().max(100).optional(),
  referrer_path: z.string().trim().max(300).optional(),
});

export type BookingRequestInput = z.infer<typeof bookingRequestSchema>;

/**
 * Build an RFC 5545 .ics calendar file string for a viewing appointment.
 */
export function buildViewingIcs(params: {
  title: string;
  location: string;
  slotStartUnix: number;
  slotEndUnix: number;
  hotlineDisplay?: string;
}): string {
  const fmtUtc = (unixSec: number) => {
    const d = new Date(unixSec * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return (
      `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
      `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
    );
  };
  const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');
  const hotline = params.hotlineDisplay ?? DEFAULT_HOTLINE_DISPLAY;

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//phongtrohcm.com//Booking//VI',
    'BEGIN:VEVENT',
    `DTSTART:${fmtUtc(params.slotStartUnix)}`,
    `DTEND:${fmtUtc(params.slotEndUnix)}`,
    `SUMMARY:${escape(`Xem phòng: ${params.title}`)}`,
    `LOCATION:${escape(params.location)}`,
    `DESCRIPTION:${escape(`Lịch xem phòng qua phongtrohcm.com. Hotline hỗ trợ: ${hotline}. Đừng chuyển cọc trước buổi xem.`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}
