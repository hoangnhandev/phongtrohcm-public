import type { ListingType } from '@/server/listings-search';

export const SITE_ORIGIN = 'https://phongtrohcm.com';

export const DEFAULT_INDEX_MIN = 5;
export const INDEX_MIN_BOUNDS = { min: 5, max: 10 } as const;

/**
 * Named quận DB slugs that use the canonical `quan-` URL prefix (SPEC §3.1).
 * DB slugs remain `binh-thanh`, etc.; short URLs 301 to `/phong-tro/quan-{slug}`.
 */
export const NAMED_QUAN_DB_SLUGS = [
  'binh-thanh',
  'go-vap',
  'phu-nhuan',
  'tan-binh',
  'tan-phu',
  'binh-tan',
] as const;

const NAMED_QUAN_SET = new Set<string>(NAMED_QUAN_DB_SLUGS);

export function toCanonicalAreaSlug(dbSlug: string): string {
  const clean = dbSlug.trim().toLowerCase();
  if (NAMED_QUAN_SET.has(clean)) {
    return `quan-${clean}`;
  }
  return clean;
}

export interface ResolvedAreaSlug {
  dbSlug: string;
  canonicalUrlSlug: string;
  needsRedirect: boolean;
}

export function resolveAreaUrlSlug(urlSlug: string): ResolvedAreaSlug {
  const clean = urlSlug.trim().toLowerCase();
  if (NAMED_QUAN_SET.has(clean)) {
    return {
      dbSlug: clean,
      canonicalUrlSlug: `quan-${clean}`,
      needsRedirect: true,
    };
  }
  if (clean.startsWith('quan-')) {
    const stripped = clean.slice('quan-'.length);
    if (NAMED_QUAN_SET.has(stripped)) {
      return {
        dbSlug: stripped,
        canonicalUrlSlug: clean,
        needsRedirect: false,
      };
    }
  }
  return {
    dbSlug: clean,
    canonicalUrlSlug: clean,
    needsRedirect: false,
  };
}

/**
 * Collection type routes (`/{type}/{area}`) mapped to existing `listings.type` enum.
 * Note: `phong-co-gac` has no dedicated loft column in the current schema (no migration added);
 * `dbType: null` causes the query to return 0 rows and render the standard Vietnamese empty state.
 */
export interface CollectionTypeConfig {
  slug: 'phong-co-gac' | 'can-ho-dich-vu' | 'o-ghep' | 'nha-nguyen-can';
  label: string;
  shortLabel: string;
  dbType: ListingType | null;
}

export const COLLECTION_TYPES: Record<CollectionTypeConfig['slug'], CollectionTypeConfig> = {
  'phong-co-gac': {
    slug: 'phong-co-gac',
    label: 'Phòng trọ có gác',
    shortLabel: 'Phòng có gác',
    dbType: null,
  },
  'can-ho-dich-vu': {
    slug: 'can-ho-dich-vu',
    label: 'Căn hộ dịch vụ',
    shortLabel: 'Căn hộ dịch vụ',
    dbType: 'chung-cu-mini',
  },
  'o-ghep': {
    slug: 'o-ghep',
    label: 'Phòng ở ghép',
    shortLabel: 'Ở ghép',
    dbType: 'o-ghep',
  },
  'nha-nguyen-can': {
    slug: 'nha-nguyen-can',
    label: 'Nhà nguyên căn',
    shortLabel: 'Nhà nguyên căn',
    dbType: 'nha-nguyen-can',
  },
};

export function resolveCollectionType(typeSlug: string): CollectionTypeConfig | null {
  const clean = typeSlug.trim().toLowerCase();
  if (clean in COLLECTION_TYPES) {
    return COLLECTION_TYPES[clean as CollectionTypeConfig['slug']];
  }
  return null;
}

export interface PriceBandConfig {
  slug: 'duoi-3-trieu' | '3-5-trieu' | '5-7-trieu' | 'tren-7-trieu';
  label: string;
  chipLabel: string;
  giaParam: 'duoi-3' | '3-5' | '5-7' | 'tren-7';
  price_min?: number;
  price_max?: number;
}

export const PRICE_BANDS: Record<PriceBandConfig['slug'], PriceBandConfig> = {
  'duoi-3-trieu': {
    slug: 'duoi-3-trieu',
    label: 'dưới 3 triệu',
    chipLabel: 'Dưới 3 triệu',
    giaParam: 'duoi-3',
    price_max: 2_999_999,
  },
  '3-5-trieu': {
    slug: '3-5-trieu',
    label: '3–5 triệu',
    chipLabel: '3–5 triệu',
    giaParam: '3-5',
    price_min: 3_000_000,
    price_max: 5_000_000,
  },
  '5-7-trieu': {
    slug: '5-7-trieu',
    label: '5–7 triệu',
    chipLabel: '5–7 triệu',
    giaParam: '5-7',
    price_min: 5_000_000,
    price_max: 7_000_000,
  },
  'tren-7-trieu': {
    slug: 'tren-7-trieu',
    label: 'trên 7 triệu',
    chipLabel: 'Trên 7 triệu',
    giaParam: 'tren-7',
    price_min: 7_000_001,
  },
};

export function resolvePriceBand(priceSlug: string): PriceBandConfig | null {
  const clean = priceSlug.trim().toLowerCase();
  if (clean in PRICE_BANDS) {
    return PRICE_BANDS[clean as PriceBandConfig['slug']];
  }
  return null;
}

export function resolveGiaParamToBand(gia: string | null | undefined): PriceBandConfig | null {
  if (!gia) return null;
  const clean = gia.trim().toLowerCase();
  for (const band of Object.values(PRICE_BANDS)) {
    if (band.giaParam === clean || band.slug === clean) {
      return band;
    }
  }
  return null;
}

export interface PageIndexRowLike {
  state: 'index' | 'noindex';
  override: 'index' | 'noindex' | null;
  real_count?: number;
}

export interface CollectionSeoMeta {
  indexable: boolean;
  robots: 'index,follow' | 'noindex,follow';
  canonicalUrl: string;
}

export function clampIndexMin(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_INDEX_MIN;
  }
  return Math.min(INDEX_MIN_BOUNDS.max, Math.max(INDEX_MIN_BOUNDS.min, Math.round(value)));
}

/**
 * Pure helper for SPEC §3.3 real-listing count threshold (active + is_demo = 0 only).
 */
export function meetsIndexThreshold(
  listings: readonly { status?: string; is_demo?: boolean | number }[],
  indexMin: number = DEFAULT_INDEX_MIN
): boolean {
  const threshold = clampIndexMin(indexMin);
  const realActiveCount = listings.filter(
    (item) => (item.status === undefined || item.status === 'active') && !item.is_demo
  ).length;
  return realActiveCount >= threshold;
}

/**
 * Pure helper for SPEC §3.3 robots & canonical resolution on collection pages.
 */
export function resolveCollectionRobots(input: {
  cleanPath: string;
  hasQueryParams: boolean;
  pageIndexRow: PageIndexRowLike | null;
  allowIndex?: boolean;
  itemCount?: number;
}): CollectionSeoMeta {
  const normalizedPath =
    input.cleanPath.length > 1 ? input.cleanPath.replace(/\/+$/, '') : input.cleanPath;
  const canonicalUrl = new URL(normalizedPath, SITE_ORIGIN).toString();

  if (input.allowIndex === false) {
    return { indexable: false, robots: 'noindex,follow', canonicalUrl };
  }

  if (typeof input.itemCount === 'number' && input.itemCount <= 0) {
    return { indexable: false, robots: 'noindex,follow', canonicalUrl };
  }

  if (input.hasQueryParams) {
    return { indexable: false, robots: 'noindex,follow', canonicalUrl };
  }

  if (!input.pageIndexRow) {
    return { indexable: false, robots: 'noindex,follow', canonicalUrl };
  }

  if (input.pageIndexRow.override === 'index') {
    return { indexable: true, robots: 'index,follow', canonicalUrl };
  }

  if (input.pageIndexRow.override === 'noindex') {
    return { indexable: false, robots: 'noindex,follow', canonicalUrl };
  }

  if (input.pageIndexRow.state === 'index') {
    return { indexable: true, robots: 'index,follow', canonicalUrl };
  }

  return { indexable: false, robots: 'noindex,follow', canonicalUrl };
}

export function getTrailingSlashRedirectPath(pathname: string, search: string): string | null {
  if (pathname.length <= 1 || !pathname.endsWith('/')) {
    return null;
  }
  if (pathname.startsWith('/api/') || pathname.startsWith('/media/')) {
    return null;
  }
  const stripped = pathname.replace(/\/+$/, '') || '/';
  return `${stripped}${search}`;
}

const AREA_SEO_INTROS: Record<string, string> = {
  'binh-thanh':
    'Bình Thạnh nằm giữa Quận 1 và Thủ Đức, gần nhiều trường như Hutech, Văn Lang, Ngoại thương CS2 và GTVT. Phòng 18–25 m² có gác thường từ 3,5 đến 5,5 triệu, chưa gồm điện nước. Mọi tin ở đây đều ghi rõ điện, nước, xe, wifi và rác.',
  'go-vap':
    'Gò Vấp tập trung nhiều dãy phòng trọ sinh viên quanh ĐH Công nghiệp TP.HCM, Nguyễn Kiệm và Phan Văn Trị. Mức giá phổ biến từ 2,8 đến 4,8 triệu/tháng cho phòng có gác hoặc máy lạnh, thuận tiện di chuyển sang Phú Nhuận và Tân Bình.',
  'quan-10':
    'Quận 10 nằm ngay trung tâm, gần ĐH Bách Khoa, HUFLIT và các bệnh viện lớn. Phòng trọ và căn hộ mini thường có diện tích gọn 16–24 m², giá thuê phổ biến 3,8–6 triệu/tháng với đầy đủ tiện ích xung quanh.',
  'phu-nhuan':
    'Phú Nhuận kết nối nhanh Quận 1, Quận 3 và sân bay Tân Sơn Nhất qua trục Phan Xích Long, Hoàng Văn Thụ. Khu vực yên tĩnh, nhiều nhà trọ sạch và căn hộ dịch vụ mini, giá phổ biến từ 4 đến 6,5 triệu/tháng.',
  'tan-binh':
    'Tân Bình thuận tiện cho người đi làm khu sân bay, Cộng Hòa và sinh viên Học viện Hàng không. Nguồn phòng đa dạng từ phòng trọ 3–4,5 triệu đến studio có ban công, mọi tin đều công khai rõ 5 khoản chi phí hàng tháng.',
  'thu-duc':
    'TP. Thủ Đức là khu vực sôi động với Làng Đại học, ĐH Sư phạm Kỹ thuật, ĐH Ngân hàng và Khu Công nghệ cao. Phòng trọ có gác và căn hộ mini rộng rãi, mức giá dễ tiếp cận từ 2,5 đến 5 triệu/tháng.',
  'quan-7':
    'Quận 7 nổi bật quanh ĐH Tôn Đức Thắng, RMIT và khu Phú Mỹ Hưng, đường rộng và ít ngập. Phòng trọ mới xây và studio có ban công phổ biến từ 3,5 đến 6 triệu/tháng, phù hợp cả sinh viên lẫn người đi làm.',
  'quan-1':
    'Quận 1 là khu trung tâm hành chính và thương mại của TP.HCM, thuận tiện đi bộ hoặc đi xe vài phút tới nơi làm việc. Tin đăng tại đây ưu tiên phòng thật, công khai rõ phí điện nước, gửi xe và điều kiện cọc.',
  'quan-3':
    'Quận 3 rợp bóng cây, gần ĐH Kinh tế UEH và ĐH Mở TP.HCM. Các tuyến hẻm an ninh quanh Võ Văn Tần, Lê Văn Sỹ có nhiều phòng trọ và căn hộ mini sạch sẽ, giá minh bạch trước khi đi xem.',
  'tan-phu':
    'Tân Phú gần ĐH Công Thương TP.HCM và Aeon Mall, chi phí sinh hoạt dễ chịu. Phòng trọ 18–25 m² thường từ 2,8 đến 4,5 triệu/tháng, phù hợp sinh viên và gia đình trẻ.',
};

export function getAreaSeoIntro(areaDbSlug: string, areaName: string): string {
  return (
    AREA_SEO_INTROS[areaDbSlug] ??
    `Danh sách phòng trọ tại ${areaName}, TP.HCM được kiểm duyệt thủ công và công khai rõ 5 khoản phí: điện, nước, gửi xe, wifi và rác. Xem phòng trực tiếp, kiểm tra đúng hiện trạng rồi mới đặt cọc.`
  );
}

export function getWardSeoIntro(wardName: string, areaName: string): string {
  return `Phòng trọ tại ${wardName}, ${areaName} (tên phường mới từ 01/07/2025). Mọi tin đăng đều hiển thị giá thuê mỗi tháng cùng chi phí điện, nước, xe, wifi và rác để bạn so sánh minh bạch trước khi hẹn xem phòng.`;
}

export function getSchoolSeoIntro(schoolName: string, areaName: string): string {
  return `Tổng hợp phòng trọ trong bán kính 3 km quanh ${schoolName} (${areaName}), sắp xếp mặc định theo khoảng cách gần trường nhất. Tất cả tin đều ghi rõ điện, nước, xe, wifi và rác để sinh viên dễ tính tổng chi phí hàng tháng.`;
}
