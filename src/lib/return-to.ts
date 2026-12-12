/**
 * Validates a `return_to` redirect target coming from a query param.
 * Must be a same-origin relative path: starts with "/", never "//" or "/\"
 * (protocol-relative URLs would leave the site).
 */
export const DEFAULT_RETURN_TO = '/tai-khoan';

export function sanitizeReturnTo(raw: string | null | undefined, fallback = DEFAULT_RETURN_TO): string {
  const value = (raw ?? '').trim();
  if (!value) return fallback;
  if (!value.startsWith('/')) return fallback;
  if (value.startsWith('//') || value.startsWith('/\\')) return fallback;
  // Control characters could split the redirect header
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(value)) return fallback;
  return value;
}
