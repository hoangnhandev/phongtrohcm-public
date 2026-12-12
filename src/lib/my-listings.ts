import { z } from 'zod';

export const NEEDS_CONFIRM_DAYS = 14;
export const STALE_DAYS = 21;
export const STATS_WINDOW_DAYS = 30;
const DAY_SEC = 86_400;
const ICT_OFFSET_MS = 7 * 60 * 60 * 1000;

export const availabilityBodySchema = z.object({
  available: z.boolean(),
});

export interface NeedsConfirmInfo {
  needsConfirm: boolean;
  confirmBeforeSec: number | null;
  confirmBeforeLabel: string | null;
}

/**
 * Formats a unix timestamp (seconds) as DD/MM in ICT (UTC+7).
 */
export function formatIctDayMonth(unixSec: number): string {
  const d = new Date(unixSec * 1000 + ICT_OFFSET_MS);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

/**
 * Computes YYYY-MM-DD in ICT for `nowSec - (daysAgo * 86400)`.
 */
export function getIctDateDaysAgo(nowSec: number, daysAgo: number): string {
  const d = new Date((nowSec - daysAgo * DAY_SEC) * 1000 + ICT_OFFSET_MS);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Spec §11: After 14 days since available_confirmed_at while active, show the
 * "Còn trống không? Xác nhận trước DD/MM để tin không bị ẩn." banner.
 * Deadline is day 21 (stale_days).
 */
export function computeNeedsConfirm(
  status: string,
  availableConfirmedAt: number | null,
  fallbackSec: number,
  nowSec: number = Math.floor(Date.now() / 1000)
): NeedsConfirmInfo {
  if (status !== 'active') {
    return { needsConfirm: false, confirmBeforeSec: null, confirmBeforeLabel: null };
  }
  const baseSec = availableConfirmedAt ?? fallbackSec;
  const ageSec = nowSec - baseSec;
  if (ageSec < NEEDS_CONFIRM_DAYS * DAY_SEC) {
    return { needsConfirm: false, confirmBeforeSec: null, confirmBeforeLabel: null };
  }
  const confirmBeforeSec = baseSec + STALE_DAYS * DAY_SEC;
  return {
    needsConfirm: true,
    confirmBeforeSec,
    confirmBeforeLabel: formatIctDayMonth(confirmBeforeSec),
  };
}

/**
 * Formats a VN E.164 phone for display. Masks middle digits unless viewing is confirmed or done.
 */
export function formatTenantPhoneForLandlord(
  phoneE164: string | null | undefined,
  viewingStatus: string | null | undefined
): { display: string; is_masked: boolean } {
  if (!phoneE164) {
    return { display: 'Chưa có SĐT', is_masked: true };
  }
  const local = phoneE164.startsWith('+84') ? `0${phoneE164.slice(3)}` : phoneE164;
  const digits = local.replace(/\D/g, '');
  const unlocked = viewingStatus === 'confirmed' || viewingStatus === 'done';

  if (unlocked) {
    if (digits.length === 10) {
      return {
        display: `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`,
        is_masked: false,
      };
    }
    return { display: local, is_masked: false };
  }

  if (digits.length >= 7) {
    return {
      display: `${digits.slice(0, 4)} *** ${digits.slice(-3)}`,
      is_masked: true,
    };
  }
  return { display: '****', is_masked: true };
}

/**
 * Formats monthly price in VND to concise Vietnamese copy matching 06d design:
 * e.g. 4200000 -> "4,2 triệu/tháng", 950000 -> "950.000 đ/tháng".
 */
export function formatMyListingPrice(priceMonth: number): string {
  if (!Number.isFinite(priceMonth) || priceMonth <= 0) {
    return 'Chưa đặt giá';
  }
  if (priceMonth >= 1_000_000) {
    const millions = priceMonth / 1_000_000;
    const formatted = Number.isInteger(millions)
      ? String(millions)
      : millions.toFixed(2).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
    return `${formatted} triệu/tháng`;
  }
  return `${new Intl.NumberFormat('vi-VN').format(priceMonth)} đ/tháng`;
}

export function formatStatCount(n: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.max(0, Math.floor(n)));
}
