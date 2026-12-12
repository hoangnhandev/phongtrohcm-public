import { sanitizeListingText } from '@/lib/moderation-flags';

/**
 * Convert Vietnamese text into a lowercase ASCII URL slug.
 * Strips diacritics, maps đ/Đ -> d, replaces non-alphanumerics with hyphens.
 */
export function toSlug(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const SLUG_CONTACT_LEAK_RE =
  /\d{8,}|(?:^|-)0\d{2,3}-?\d{3}-?\d{3,4}(?:-|$)|(?:^|-)zalo-?\d+|(?:^|-)(?:https?|www)(?:-|$)/i;

/**
 * Build a sanitized listing slug from a raw or sanitized title and public_id.
 * Runs `sanitizeListingText` first, then `toSlug`, then applies defence-in-depth
 * stripping for leftover long digit runs (8+) and contact tokens (`zalo`+digits,
 * `http`/`https`, `www`).
 */
export function listingSlugFromTitle(title: string, publicId: string): string {
  const { sanitized } = sanitizeListingText(title);
  const rawSlug = toSlug(sanitized);
  const clean = rawSlug
    .replace(/\bzalo-?\d+\b/gi, '')
    .replace(/\b(?:https?|www)\b/gi, '')
    .replace(/\d{8,}/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');

  const idPart = publicId.trim().toLowerCase();
  return clean ? `${clean}-${idPart}` : `phong-${idPart}`;
}

/**
 * Detect whether an existing listing row's slug leaks contact info.
 * Returns the regenerated clean slug if dirty (and different), or `null` if clean.
 */
export function detectDirtyListingSlug(row: {
  title: string;
  slug: string;
  public_id: string;
}): string | null {
  if (!SLUG_CONTACT_LEAK_RE.test(row.slug)) {
    return null;
  }
  const clean = listingSlugFromTitle(row.title, row.public_id);
  return clean !== row.slug ? clean : null;
}

/**
 * Compare a public detail request pathname against the listing's canonical path
 * `/phong/${listing.slug}-${listing.public_id}`. Returns the 301 target (with
 * query string preserved) if they differ, or `null` if already canonical.
 */
export function resolveCanonicalListingRedirect(
  requestPathname: string,
  requestSearch: string,
  listing: { slug: string; public_id: string }
): string | null {
  const canonicalPath = `/phong/${listing.slug}-${listing.public_id}`;
  if (requestPathname === canonicalPath) {
    return null;
  }
  return `${canonicalPath}${requestSearch}`;
}
