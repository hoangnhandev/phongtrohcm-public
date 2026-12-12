/**
 * Shared area helpers.
 * `listings.area_m2` is NOT NULL in D1, so 0 (or <= 0) means "unknown / not provided".
 */

export function hasKnownArea(areaM2: number | null | undefined): areaM2 is number {
  return typeof areaM2 === 'number' && Number.isFinite(areaM2) && areaM2 > 0;
}
