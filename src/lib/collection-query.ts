import { resolveGiaParamToBand, type PriceBandConfig } from '@/lib/collections';
import type { FurnitureValue, SortValue } from '@/server/listings-search';

export interface ActiveCollectionFilters {
  verified: boolean;
  gia: string | null;
  priceBand: PriceBandConfig | null;
  wardSlug: string | null;
  wardName: string | null;
  areaM2: 'duoi-15' | '15-25' | 'tren-25' | null;
  furniture: FurnitureValue | null;
  sort: SortValue;
}

export interface ParsedCollectionQuery {
  filters: ActiveCollectionFilters;
  priceMin?: number;
  priceMax?: number;
  areaM2Min?: number;
  areaM2Max?: number;
  wardSlug?: string;
  furniture?: FurnitureValue;
  verified: boolean;
  sort: SortValue;
}

export function parseCollectionUrlQuery(
  searchParams: URLSearchParams,
  options: {
    defaultSort?: SortValue;
    lockedPriceBand?: PriceBandConfig | null;
    wardLookup?: (slug: string) => { slug: string; name: string } | undefined;
  } = {}
): ParsedCollectionQuery {
  // T37: xac-minh / verified filter removed; legacy ?xac-minh=1 is ignored.
  const verified = false;

  const giaRaw = searchParams.get('gia');
  const priceBand = options.lockedPriceBand ?? resolveGiaParamToBand(giaRaw);

  const wardRaw = searchParams.get('ward')?.trim() || null;
  const matchedWard = wardRaw && options.wardLookup ? options.wardLookup(wardRaw) : undefined;

  const areaM2Raw = (searchParams.get('dien-tich') ?? searchParams.get('dt'))?.trim();
  const areaM2: ActiveCollectionFilters['areaM2'] =
    areaM2Raw === 'duoi-15' || areaM2Raw === '15-25' || areaM2Raw === 'tren-25' ? areaM2Raw : null;

  let areaM2Min: number | undefined;
  let areaM2Max: number | undefined;
  if (areaM2 === 'duoi-15') {
    areaM2Max = 15;
  } else if (areaM2 === '15-25') {
    areaM2Min = 15;
    areaM2Max = 25;
  } else if (areaM2 === 'tren-25') {
    areaM2Min = 25;
  }

  const furnRaw = (searchParams.get('furniture') ?? searchParams.get('noi-that'))?.trim().toLowerCase();
  let furniture: FurnitureValue | null = null;
  if (furnRaw === 'none' || furnRaw === 'trong') {
    furniture = 'none';
  } else if (furnRaw === 'basic' || furnRaw === 'co-ban') {
    furniture = 'basic';
  } else if (furnRaw === 'full' || furnRaw === 'day-du') {
    furniture = 'full';
  }

  const sortRaw = (
    searchParams.get('sap_xep') ??
    searchParams.get('sap-xep') ??
    searchParams.get('sort')
  )?.trim();
  const defaultSort = options.defaultSort ?? 'moi';
  const sort: SortValue =
    sortRaw === 'moi' ||
    sortRaw === 'gia-tang' ||
    sortRaw === 'gia-giam' ||
    sortRaw === 'gan-truong'
      ? sortRaw
      : defaultSort;

  return {
    filters: {
      verified,
      gia: priceBand?.giaParam ?? null,
      priceBand,
      wardSlug: matchedWard?.slug ?? null,
      wardName: matchedWard?.name.replace(/^Phường\s+/i, '') ?? null,
      areaM2,
      furniture,
      sort,
    },
    priceMin: priceBand?.price_min,
    priceMax: priceBand?.price_max,
    areaM2Min,
    areaM2Max,
    wardSlug: matchedWard?.slug,
    furniture: furniture ?? undefined,
    verified,
    sort,
  };
}

export function buildCollectionQueryUrl(
  cleanPath: string,
  currentSearch: string,
  overrides: Record<string, string | null | undefined>
): string {
  const sp = new URLSearchParams(currentSearch);
  for (const [k, v] of Object.entries(overrides)) {
    if (!v) {
      sp.delete(k);
    } else {
      sp.set(k, v);
    }
  }
  const qs = sp.toString();
  return qs ? `${cleanPath}?${qs}` : cleanPath;
}
