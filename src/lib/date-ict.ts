/**
 * Shared ICT (Asia/Ho_Chi_Minh, UTC+7) date/time formatting helpers.
 * Uses UTC getters on a +7h shifted timestamp so output is independent of runtime TZ.
 */

export const ICT_TIMEZONE = 'Asia/Ho_Chi_Minh';
const ICT_OFFSET_MS = 7 * 60 * 60 * 1000;

export function normalizeTimestampMs(ts: number): number {
  return ts < 1e11 ? ts * 1000 : ts;
}

function toIctShiftedDate(ts: number | Date): Date | null {
  const ms = ts instanceof Date ? ts.getTime() : normalizeTimestampMs(ts);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + ICT_OFFSET_MS);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Formats a timestamp (seconds or ms) or Date as `DD/MM` in ICT (UTC+7).
 */
export function formatIctDM(ts: number | Date | null | undefined): string | null {
  if (ts === null || ts === undefined) return null;
  const d = toIctShiftedDate(ts);
  if (!d) return null;
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

/**
 * Formats a timestamp (seconds or ms) or Date as `DD/MM/YYYY` in ICT (UTC+7).
 */
export function formatIctDMY(ts: number | Date | null | undefined): string | null {
  if (ts === null || ts === undefined) return null;
  const d = toIctShiftedDate(ts);
  if (!d) return null;
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Formats a timestamp (seconds or ms) or Date as `HH:mm DD/MM/YYYY` in ICT (UTC+7).
 */
export function formatIctDateTime(ts: number | Date | null | undefined): string | null {
  if (ts === null || ts === undefined) return null;
  const d = toIctShiftedDate(ts);
  if (!d) return null;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${hh}:${min} ${dd}/${mm}/${yyyy}`;
}

/**
 * Formats a timestamp (seconds or ms) or Date as `MM/YYYY` in ICT (UTC+7).
 */
export function formatIctMonthYear(ts: number | Date = new Date()): string {
  const d = toIctShiftedDate(ts) ?? new Date(Date.now() + ICT_OFFSET_MS);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${mm}/${yyyy}`;
}
