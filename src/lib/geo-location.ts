export interface SchoolCoord {
  id: string;
  slug: string;
  name: string;
  short_name: string;
  lat: number;
  lng: number;
  area_id: string;
}

export interface NearbySchoolItem {
  id: string;
  slug: string;
  name: string;
  short_name: string;
  distance_km: number;
  distance_label: string;
}

export interface GeoMismatchResult {
  mismatch: boolean;
  distance_km: number;
  detail: string | null;
}

export const HCMC_BOUNDS = {
  minLat: 10.35,
  maxLat: 11.2,
  minLng: 106.3,
  maxLng: 107.05,
} as const;

export const GEO_MISMATCH_THRESHOLD_KM = 5;

const EARTH_RADIUS_KM = 6371;

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function formatDistanceKmVi(km: number): string {
  const rounded = Math.max(0.1, Math.round(km * 10) / 10);
  return `${rounded.toFixed(1).replace('.', ',')} km`;
}

export function findNearbySchools(
  lat: number,
  lng: number,
  schools: readonly SchoolCoord[],
  limit = 3
): NearbySchoolItem[] {
  return schools
    .map((school) => {
      const distance_km = haversineKm(lat, lng, school.lat, school.lng);
      return {
        id: school.id,
        slug: school.slug,
        name: school.name,
        short_name: school.short_name,
        distance_km: Math.round(distance_km * 100) / 100,
        distance_label: formatDistanceKmVi(distance_km),
      };
    })
    .sort((a, b) => a.distance_km - b.distance_km)
    .slice(0, limit);
}

/**
 * Deterministic public coordinate offset (~160m–240m) so exact lat/lng is never
 * exposed publicly while staying stable for the same listing seed.
 */
export function computePublicOffset(
  lat: number,
  lng: number,
  seed: string
): { public_lat: number; public_lng: number } {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const u1 = ((hash >>> 0) % 10000) / 10000;
  const u2 = (((hash * 2654435761) >>> 0) % 10000) / 10000;

  const angle = u1 * Math.PI * 2;
  const distanceMeters = 160 + u2 * 80; // 160m to 240m

  const dLat = (distanceMeters * Math.cos(angle)) / 111320;
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const dLng = (distanceMeters * Math.sin(angle)) / (111320 * cosLat);

  return {
    public_lat: Number((lat + dLat).toFixed(6)),
    public_lng: Number((lng + dLng).toFixed(6)),
  };
}

export function formatAreaOptionLabel(rawName: string): string {
  const trimmed = rawName.trim();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) {
    return `Quận ${trimmed}`;
  }
  if (/^(Quận|Huyện|Thành phố|TP\.?)\s+/i.test(trimmed)) {
    return trimmed;
  }
  return trimmed;
}

export function isWithinHcmcBounds(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= HCMC_BOUNDS.minLat &&
    lat <= HCMC_BOUNDS.maxLat &&
    lng >= HCMC_BOUNDS.minLng &&
    lng <= HCMC_BOUNDS.maxLng
  );
}

export function computeGeoMismatch(
  pinLat: number,
  pinLng: number,
  wardCentroidLat: number,
  wardCentroidLng: number,
  thresholdKm = GEO_MISMATCH_THRESHOLD_KM
): GeoMismatchResult {
  const distanceKm = haversineKm(pinLat, pinLng, wardCentroidLat, wardCentroidLng);
  const rounded = Math.round(distanceKm * 10) / 10;

  if (!isWithinHcmcBounds(pinLat, pinLng)) {
    return {
      mismatch: true,
      distance_km: rounded,
      detail: 'Tọa độ ghim nằm ngoài phạm vi TP.HCM.',
    };
  }

  if (distanceKm > thresholdKm) {
    return {
      mismatch: true,
      distance_km: rounded,
      detail: `Ghim vị trí cách tâm phường đã chọn ${rounded.toFixed(1).replace('.', ',')} km.`,
    };
  }

  return {
    mismatch: false,
    distance_km: rounded,
    detail: null,
  };
}

/**
 * Split a free-text Vietnamese street address into optional house_number + street.
 * Examples:
 *  - "51 Ung Văn Khiêm" -> { house_number: "51", street: "Ung Văn Khiêm" }
 *  - "Hẻm 51/12 Ung Văn Khiêm" -> { house_number: "Hẻm 51/12", street: "Ung Văn Khiêm" }
 *  - "Ung Văn Khiêm" -> { house_number: null, street: "Ung Văn Khiêm" }
 */
export function parseAddressInput(raw: string): { house_number: string | null; street: string } {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { house_number: null, street: '' };
  }

  const alleyMatch = /^(hẻm\s+\d+[a-z0-9/-]*)\s+(.+)$/i.exec(cleaned);
  if (alleyMatch) {
    return {
      house_number: alleyMatch[1]!.trim(),
      street: alleyMatch[2]!.trim(),
    };
  }

  const numberMatch = /^(\d+[a-z0-9/-]*)\s+(.+)$/i.exec(cleaned);
  if (numberMatch) {
    return {
      house_number: numberMatch[1]!.trim(),
      street: numberMatch[2]!.trim(),
    };
  }

  return { house_number: null, street: cleaned };
}

export function formatFullAddress(houseNumber: string | null | undefined, street: string): string {
  const h = houseNumber?.trim();
  const s = street.trim();
  if (h && s) return `${h} ${s}`;
  return s || h || '';
}
