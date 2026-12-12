import { hasKnownArea } from './area';
import { formatIctMonthYear } from './date-ict';
import { deriveOgMediaKey } from './media';
import { AMENITY_OPTIONS } from './post-form';

const AMENITY_LABEL_BY_CODE: Record<string, string> = Object.fromEntries(
  AMENITY_OPTIONS.map((item) => [item.code, item.label])
);

export const SITE_ORIGIN = 'https://phongtrohcm.com';
export const SITE_NAME = 'phongtrohcm.com';
export const SITE_HOTLINE_E164 = '+84976701703';
export const THEME_COLOR = '#0E4D5C';
export const DEFAULT_OG_IMAGE_PATH = '/brand/og-default.png';
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

export function buildAbsoluteUrl(pathOrUrl: string, origin: string = SITE_ORIGIN): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const normalized = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}${normalized}`;
}

export function buildOgImageUrl(
  r2KeyBase?: string | null,
  fallbackPath: string = DEFAULT_OG_IMAGE_PATH
): string {
  if (!r2KeyBase) {
    return buildAbsoluteUrl(fallbackPath);
  }
  const og = deriveOgMediaKey(r2KeyBase);
  if (!/\.(jpe?g|png)$/i.test(og)) {
    return buildAbsoluteUrl(fallbackPath);
  }
  return buildAbsoluteUrl(`/media/${og}`);
}

export function formatMonthYear(date: Date = new Date()): string {
  return formatIctMonthYear(date);
}

export function formatPriceTrieu(priceMonth: number): string {
  const millions = priceMonth / 1_000_000;
  const exact = Number(millions.toFixed(6));
  return String(exact).replace('.', ',');
}

export function buildHomeMeta(): { title: string; description: string } {
  return {
    title: 'Phòng trọ TPHCM đã kiểm duyệt, giá rõ ràng | phongtrohcm.com',
    description:
      'Tìm phòng trọ TPHCM đã kiểm duyệt trước khi hiện. Nêu rõ khoản nào đã có thông tin, khoản nào hỏi chủ nhà. Xem phòng rồi mới cọc.',
  };
}

export function buildAreaMeta(input: {
  areaName: string;
  count: number;
  minPriceVnd?: number | null;
  now?: Date;
}): { title: string; description: string } {
  const mmYyyy = formatMonthYear(input.now);
  const title = `Phòng trọ ${input.areaName} giá rẻ, đã kiểm duyệt ${mmYyyy} | ${SITE_NAME}`;
  if (input.count > 0 && input.minPriceVnd && input.minPriceVnd > 0) {
    const minStr = input.minPriceVnd.toLocaleString('vi-VN');
    return {
      title,
      description: `${input.count} phòng trọ ${input.areaName} còn trống, giá từ ${minStr}đ. Nêu rõ khoản nào đã có thông tin, khoản nào hỏi chủ nhà. Xem phòng rồi mới cọc.`,
    };
  }
  return {
    title,
    description: `Tìm phòng trọ ${input.areaName} đã kiểm duyệt, nêu rõ khoản nào đã có thông tin, khoản nào hỏi chủ nhà. Xem phòng rồi mới cọc.`,
  };
}

export function buildSchoolMeta(input: {
  schoolName: string;
  count: number;
  minPriceVnd?: number | null;
}): { title: string; description: string } {
  const title = `Phòng trọ gần ${input.schoolName} (bán kính 3 km) | ${SITE_NAME}`;
  if (input.count > 0 && input.minPriceVnd && input.minPriceVnd > 0) {
    const minStr = input.minPriceVnd.toLocaleString('vi-VN');
    return {
      title,
      description: `${input.count} phòng trọ gần ${input.schoolName} còn trống, giá từ ${minStr}đ. Nêu rõ khoản nào đã có thông tin, khoản nào hỏi chủ nhà. Xem phòng rồi mới cọc.`,
    };
  }
  return {
    title,
    description: `Tìm phòng trọ gần ${input.schoolName} trong bán kính 3 km, đã kiểm duyệt, giá rõ ràng. Xem phòng rồi mới cọc.`,
  };
}

const LISTING_TYPE_PREFIXES = [
  'Căn hộ dịch vụ',
  'Nhà nguyên căn',
  'Chung cư mini',
  'Phòng có gác',
  'Penthouse',
  'Mặt bằng',
  'Nhà trọ',
  'Căn hộ',
  'Studio',
  'Duplex',
  'Phòng',
  'CHDV',
  'Kiot',
] as const;

const ROOM_COUNT_RE = /^(\d+PN)\b/i;

const AREA_REGEX = /(\d+(?:[.,]\d+)?)\s*m\s*[2²](?=\s|,|$)/i;
const AREA_REGEX_GLOBAL = /\d+(?:[.,]\d+)?\s*m\s*[2²](?=\s|,|$)/gi;

function stripRoomAndFillerFromTitle(rawTitle: string): {
  typeAndArea: string;
  streetPart: string;
} {
  // Split by comma to separate main clause from trailing ward/district/price segments
  const segments = rawTitle
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let head = segments[0] ?? rawTitle.trim();

  // Extract loại phòng + optional nPN + optional m2 from head (or full rawTitle for m2)
  let typeLabel = '';
  for (const prefix of LISTING_TYPE_PREFIXES) {
    if (head.toLowerCase().startsWith(prefix.toLowerCase())) {
      typeLabel = prefix === 'Phòng có gác' ? 'Phòng' : prefix;
      head = head.slice(prefix.length).trim();
      break;
    }
  }

  const roomCountMatch = head.match(ROOM_COUNT_RE);
  if (roomCountMatch) {
    const pn = roomCountMatch[1]!.toUpperCase();
    typeLabel = typeLabel ? `${typeLabel} ${pn}` : pn;
    head = head.slice(roomCountMatch[0].length).trim();
  }

  const areaMatch = head.match(AREA_REGEX) ?? rawTitle.match(AREA_REGEX);
  const areaLabel = areaMatch ? `${areaMatch[1]}m2` : '';

  // Remove area, room numbers (P101, T2 P202, P.B01, tầng 3 P303), filler amenities
  const cleanedHead = head
    .replace(AREA_REGEX_GLOBAL, ' ')
    .replace(/\b(?:tầng|tang)\s*\d+\b/gi, ' ')
    .replace(/\bT\d+\b/g, ' ')
    .replace(/\bP\.?[A-Z]?\d{2,4}\b/gi, ' ')
    .replace(
      /\b(?:có gác|tách bếp|ban công(?:\s+rộng)?|cửa sổ(?:\s+lớn|\s+thoáng)?|máy lạnh|thang máy|góc 2 mặt tiền|2 mặt tiền|mặt tiền|vừa ở vừa kinh doanh|mới xây|sạch sẽ|giá)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  // If street/alley is in segment[1] (e.g. "19 đường số 21" or "204/131/8 An Dương Vương"), prefer that;
  // otherwise street is whatever remains in cleanedHead (e.g. "285/36B Lê Văn Quới").
  let streetRaw = '';
  if (segments.length > 1) {
    const seg1 = (segments[1] ?? '')
      .replace(AREA_REGEX_GLOBAL, ' ')
      .replace(/\b\d+(?:[.,]\d+)?\s*(?:tr|triệu|trieu)\b/gi, '')
      .replace(/\b(?:giá|vừa ở vừa kinh doanh|phòng|cửa sổ thoáng|máy lạnh)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    // Use segment[1] if it looks like a street (has letters and isn't just a ward/district/price)
    if (seg1 && !/^(?:Q\.?\s*\d+|Quận\s+\d+|Bình Tân|Gò Vấp|Phú Định|An Lạc|An Lạc A|Bình Trị Đông B)$/i.test(seg1)) {
      streetRaw = seg1;
    }
  }
  if (!streetRaw) {
    streetRaw = cleanedHead;
  }

  // Drop house/alley numbers like "204/131/8", "7/10", "285/36B", "19", "232", "238D", "631/6", "146"
  const streetPart = streetRaw
    .replace(/^(?:\d+[A-Za-z]?(?:\/\d+[A-Za-z]?)*)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  const typeAndArea = [typeLabel, areaLabel].filter(Boolean).join(' ').trim();
  return { typeAndArea, streetPart };
}

function dropTrailingWords(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const words = text.split(/\s+/);
  while (words.length > 1 && words.join(' ').length > maxLen) {
    words.pop();
  }
  return words.join(' ').replace(/[,\s]+$/, '');
}

export function buildListingMeta(input: {
  title: string;
  priceMonth: number;
  wardName: string;
  areaName: string;
  costsSummary?: string | null;
  isManaged?: boolean;
  isVerified?: boolean;
}): { title: string; description: string } {
  const priceTrieu = formatPriceTrieu(input.priceMonth);
  const priceToken = `${priceTrieu}tr`;
  const suffix = ` | ${SITE_NAME}`;
  const MAX_TITLE_LEN = 65;

  const { typeAndArea, streetPart } = stripRoomAndFillerFromTitle(input.title);
  const headWithStreet = [typeAndArea, streetPart].filter(Boolean).join(' ').trim();
  const fullCore = [headWithStreet || input.title.trim(), input.areaName, priceToken]
    .filter(Boolean)
    .join(', ');

  let title: string;
  if (fullCore.length + suffix.length <= MAX_TITLE_LEN) {
    title = `${fullCore}${suffix}`;
  } else if (fullCore.length <= MAX_TITLE_LEN) {
    // 1. Drop brand suffix
    title = fullCore;
  } else {
    // 2. Drop street/khu part, keep typeAndArea + district + price
    const noStreetCore = [typeAndArea || 'Phòng trọ', input.areaName, priceToken]
      .filter(Boolean)
      .join(', ');
    if (noStreetCore.length + suffix.length <= MAX_TITLE_LEN) {
      title = `${noStreetCore}${suffix}`;
    } else if (noStreetCore.length <= MAX_TITLE_LEN) {
      title = noStreetCore;
    } else {
      // 3. Last resort: drop whole trailing words from typeAndArea while always keeping district + price
      const tail = `, ${input.areaName}, ${priceToken}`;
      const budget = Math.max(0, MAX_TITLE_LEN - tail.length);
      const trimmedHead = dropTrailingWords(typeAndArea || 'Phòng', budget);
      title = trimmedHead ? `${trimmedHead}${tail}` : `${input.areaName}, ${priceToken}`;
    }
  }

  if (title.length > 0) {
    title = title.charAt(0).toUpperCase() + title.slice(1);
  }

  const parts: string[] = [
    `Phòng tại ${input.wardName}, ${input.areaName}, giá ${priceTrieu} triệu/tháng.`,
  ];
  if (input.costsSummary) {
    parts.push(input.costsSummary);
  }
  const badgeParts: string[] = [];
  if (input.isManaged) badgeParts.push('Do phongtrohcm.com quản lý');
  if (badgeParts.length > 0) {
    parts.push(`${badgeParts.join(', ')}.`);
  }
  parts.push('Xem phòng rồi mới cọc.');

  return {
    title,
    description: parts.join(' '),
  };
}

export interface ListingTitleCandidate {
  id: string;
  title: string;
  priceMonth: number;
  wardName: string;
  areaName: string;
  amenities?: string[];
  floor?: number | string | null;
  isManaged?: boolean;
  isVerified?: boolean;
}

const KEY_AMENITY_ORDER = [
  'balcony',
  'ban_cong',
  'elevator',
  'thang_may',
  'loft',
  'gac_lung',
  'window',
  'cua_so',
  'ac',
  'may_lanh',
  'private_wc',
  'wc_rieng',
  'kitchen',
  'ke_bep',
  'bep',
  'fridge',
  'tu_lanh',
  'washing_machine',
  'may_giat',
] as const;

const EXTRA_AMENITY_LABELS: Record<string, string> = {
  balcony: 'ban công',
  ban_cong: 'ban công',
  elevator: 'thang máy',
  thang_may: 'thang máy',
  loft: 'gác lửng',
  gac_lung: 'gác lửng',
  window: 'cửa sổ',
  cua_so: 'cửa sổ',
  ac: 'máy lạnh',
  may_lanh: 'máy lạnh',
  private_wc: 'WC riêng',
  wc_rieng: 'WC riêng',
  kitchen: 'kệ bếp',
  ke_bep: 'kệ bếp',
  bep: 'kệ bếp',
  fridge: 'tủ lạnh',
  tu_lanh: 'tủ lạnh',
  washing_machine: 'máy giặt',
  may_giat: 'máy giặt',
};

function getAmenityLabelLower(code: string): string {
  const mapped = EXTRA_AMENITY_LABELS[code] ?? AMENITY_LABEL_BY_CODE[code];
  if (!mapped) return code.replace(/_/g, ' ').toLowerCase();
  return mapped === 'WC riêng' ? 'WC riêng' : mapped.toLowerCase();
}

function buildTitleWithDifferentiator(
  item: ListingTitleCandidate,
  extra: string
): string {
  const priceTrieu = formatPriceTrieu(item.priceMonth);
  const priceToken = `${priceTrieu}tr`;
  const suffix = ` | ${SITE_NAME}`;
  const MAX_TITLE_LEN = 65;

  const { typeAndArea, streetPart } = stripRoomAndFillerFromTitle(item.title);
  const headWithStreet = [typeAndArea, streetPart].filter(Boolean).join(' ').trim();
  const headWithExtra = [headWithStreet || item.title.trim(), extra].filter(Boolean).join(' ').trim();
  const fullCore = [headWithExtra, item.areaName, priceToken].filter(Boolean).join(', ');

  let title: string;
  if (fullCore.length + suffix.length <= MAX_TITLE_LEN) {
    title = `${fullCore}${suffix}`;
  } else if (fullCore.length <= MAX_TITLE_LEN) {
    title = fullCore;
  } else {
    const noStreetHead = [typeAndArea || 'Phòng trọ', extra].filter(Boolean).join(' ').trim();
    const noStreetCore = [noStreetHead, item.areaName, priceToken].filter(Boolean).join(', ');
    if (noStreetCore.length + suffix.length <= MAX_TITLE_LEN) {
      title = `${noStreetCore}${suffix}`;
    } else if (noStreetCore.length <= MAX_TITLE_LEN) {
      title = noStreetCore;
    } else {
      const tail = `, ${item.areaName}, ${priceToken}`;
      const budget = Math.max(0, MAX_TITLE_LEN - tail.length);
      const trimmedHead = dropTrailingWords(noStreetHead, budget);
      title = trimmedHead ? `${trimmedHead}${tail}` : `${item.areaName}, ${priceToken}`;
    }
  }

  return title.length > 0 ? title.charAt(0).toUpperCase() + title.slice(1) : title;
}

/**
 * Parse an explicit floor from a listing's raw title.
 * Matches: "tầng trệt" / "trệt", "tầng N", "lầu N", or "T<N>" followed by a room token (e.g. "T2 P202").
 * Never infers a floor from room numbers (P102, P202) or house numbers.
 */
export function parseFloorFromTitle(rawTitle: string): string | null {
  const tretMatch = rawTitle.match(/\b(?:tầng\s+trệt|trệt)\b/i);
  if (tretMatch) return 'trệt';

  const tangLauMatch = rawTitle.match(/\b(?:tầng|lầu)\s*(\d+)\b/i);
  if (tangLauMatch?.[1]) return tangLauMatch[1];

  const tRoomMatch = rawTitle.match(/\bT(\d+)\s+P\.?[A-Z]?\d{2,4}\b/i);
  if (tRoomMatch?.[1]) return tRoomMatch[1];

  return null;
}

/**
 * Deduplicate listing titles among active listings using real attributes:
 * 1) key amenity present in one but not all,
 * 2) floor if available,
 * 3) ward name.
 * Leaves already-unique titles untouched.
 */
export function deduplicateListingTitles(
  items: ListingTitleCandidate[]
): Map<string, string> {
  const result = new Map<string, string>();
  const groups = new Map<string, ListingTitleCandidate[]>();

  for (const item of items) {
    const baseTitle = buildListingMeta(item).title;
    result.set(item.id, baseTitle);
    const list = groups.get(baseTitle) ?? [];
    list.push(item);
    groups.set(baseTitle, list);
  }

  for (const [, group] of groups) {
    if (group.length <= 1) continue;

    // 1. Try key amenity that is not shared by all items in the group
    const amenityCounts = new Map<string, number>();
    for (const item of group) {
      const uniqueCodes = new Set(item.amenities ?? []);
      for (const code of uniqueCodes) {
        amenityCounts.set(code, (amenityCounts.get(code) ?? 0) + 1);
      }
    }

    const candidatesAfterAmenity = new Map<string, string>();
    let amenityChanged = false;
    for (const item of group) {
      const itemCodes = new Set(item.amenities ?? []);
      const orderedCodes = [
        ...KEY_AMENITY_ORDER.filter((c) => itemCodes.has(c)),
        ...[...itemCodes].filter((c) => !KEY_AMENITY_ORDER.includes(c as (typeof KEY_AMENITY_ORDER)[number])),
      ];
      const diffCode = orderedCodes.find((c) => (amenityCounts.get(c) ?? 0) < group.length);
      if (diffCode) {
        candidatesAfterAmenity.set(
          item.id,
          buildTitleWithDifferentiator(item, getAmenityLabelLower(diffCode))
        );
        amenityChanged = true;
      } else {
        candidatesAfterAmenity.set(item.id, result.get(item.id)!);
      }
    }

    if (amenityChanged) {
      const uniqueTitles = new Set(candidatesAfterAmenity.values());
      if (uniqueTitles.size > 1) {
        for (const [id, t] of candidatesAfterAmenity) result.set(id, t);
        continue;
      }
    }

    // 2. Try floor if available (even when only some items have a floor)
    const floors = group.map((item) => {
      const raw = item.floor ?? parseFloorFromTitle(item.title);
      return raw !== null && raw !== undefined && String(raw).trim() !== ''
        ? String(raw).trim()
        : null;
    });
    if (new Set(floors).size > 1) {
      const candidatesAfterFloor = new Map<string, string>();
      for (let i = 0; i < group.length; i++) {
        const f = floors[i];
        if (f) {
          const floorLabel = /^tầng\b/i.test(f) ? f.toLowerCase() : `tầng ${f}`;
          candidatesAfterFloor.set(group[i]!.id, buildTitleWithDifferentiator(group[i]!, floorLabel));
        } else {
          candidatesAfterFloor.set(group[i]!.id, result.get(group[i]!.id)!);
        }
      }
      if (new Set(candidatesAfterFloor.values()).size > 1) {
        for (const [id, t] of candidatesAfterFloor) result.set(id, t);
        continue;
      }
    }

    // 3. Try ward name if it differs
    const wards = group.map((item) => item.wardName.trim()).filter(Boolean);
    if (new Set(wards).size > 1) {
      for (const item of group) {
        if (item.wardName.trim()) {
          result.set(item.id, buildTitleWithDifferentiator(item, item.wardName.trim()));
        }
      }
    }
  }

  return result;
}

export type JsonLdObject = Record<string, unknown>;

export function buildOrganizationJsonLd(): JsonLdObject {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: SITE_ORIGIN,
    logo: buildAbsoluteUrl('/brand/logo-horizontal.svg'),
    telephone: SITE_HOTLINE_E164,
  };
}

export function buildWebSiteJsonLd(): JsonLdObject {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: SITE_ORIGIN,
  };
}

export function buildBreadcrumbJsonLd(
  items: Array<{ name: string; url: string }>
): JsonLdObject {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: buildAbsoluteUrl(item.url),
    })),
  };
}

export function buildCollectionItemListJsonLd(
  items: Array<{ name: string; url: string }>
): JsonLdObject {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: items.length,
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      url: buildAbsoluteUrl(item.url),
    })),
  };
}

export interface ListingJsonLdInput {
  title: string;
  description: string;
  url: string;
  type: string;
  priceMonth: number;
  status: string;
  areaM2: number;
  wardName: string;
  areaName: string;
  publicLat: number;
  publicLng: number;
  images: string[];
  amenities: string[];
  numberOfRooms?: number;
}

export function buildListingJsonLd(input: ListingJsonLdInput): JsonLdObject {
  const accommodationType =
    input.type === 'chung-cu-mini' || input.type === 'nha-nguyen-can' ? 'Apartment' : 'Room';

  const availability =
    input.status === 'active'
      ? 'https://schema.org/InStock'
      : 'https://schema.org/OutOfStock';

  const schema: JsonLdObject = {
    '@context': 'https://schema.org',
    '@type': accommodationType,
    name: input.title,
    description: input.description,
    url: buildAbsoluteUrl(input.url),
    ...(hasKnownArea(input.areaM2)
      ? {
          floorSize: {
            '@type': 'QuantitativeValue',
            value: input.areaM2,
            unitCode: 'MTK',
          },
        }
      : {}),
    numberOfRooms: input.numberOfRooms ?? 1,
    address: {
      '@type': 'PostalAddress',
      addressLocality: input.wardName,
      addressRegion: `${input.areaName}, TP. Hồ Chí Minh`,
      addressCountry: 'VN',
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: input.publicLat,
      longitude: input.publicLng,
    },
    offers: {
      '@type': 'Offer',
      price: input.priceMonth,
      priceCurrency: 'VND',
      availability,
      url: buildAbsoluteUrl(input.url),
    },
  };

  schema.image =
    input.images.length > 0
      ? input.images.map((img) => buildAbsoluteUrl(img))
      : [buildAbsoluteUrl(DEFAULT_OG_IMAGE_PATH)];

  if (input.amenities.length > 0) {
    schema.amenityFeature = input.amenities.map((amenity) => ({
      '@type': 'LocationFeatureSpecification',
      name: AMENITY_LABEL_BY_CODE[amenity] ?? amenity.replace(/_/g, ' '),
      value: true,
    }));
  }

  return schema;
}

/**
 * Safely serialize JSON-LD for embedding inside a `<script type="application/ld+json">` tag.
 * Escapes `<` so `</script>` cannot break out of the script element.
 */
export function serializeJsonLd(data: JsonLdObject | JsonLdObject[]): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
