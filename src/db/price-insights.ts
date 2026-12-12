import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from './index';
import { areas, listingCosts, listings } from './schema';
import {
  computeDistrictPriceInsights,
  computeHcmDistrictSummary,
  type DistrictPriceInsights,
  type HcmDistrictSummaryRow,
  type PriceInsightListingRow,
} from '@/lib/price-insights';

const INSIGHT_SELECT = {
  id: listings.id,
  area_id: listings.area_id,
  price_month: listings.price_month,
  deposit_months: listings.deposit_months,
  furniture: listings.furniture,
  updated_at: listings.updated_at,
  status: listings.status,
  deleted_at: listings.deleted_at,
  is_demo: listings.is_demo,
  elec_mode: listingCosts.elec_mode,
  elec_price: listingCosts.elec_price,
  water_mode: listingCosts.water_mode,
  water_price: listingCosts.water_price,
  parking_mode: listingCosts.parking_mode,
  parking_price: listingCosts.parking_price,
  wifi_mode: listingCosts.wifi_mode,
  wifi_price: listingCosts.wifi_price,
};

export async function getDistrictPriceInsights(
  db: Database,
  area: { id: string; slug: string; name: string }
): Promise<DistrictPriceInsights> {
  const rows = await db
    .select(INSIGHT_SELECT)
    .from(listings)
    .leftJoin(listingCosts, eq(listingCosts.listing_id, listings.id))
    .where(
      and(
        eq(listings.area_id, area.id),
        eq(listings.status, 'active'),
        isNull(listings.deleted_at),
        eq(listings.is_demo, false)
      )
    );

  return computeDistrictPriceInsights(rows as PriceInsightListingRow[], area);
}

export async function getHcmDistrictSummary(db: Database): Promise<HcmDistrictSummaryRow[]> {
  const [allAreas, rows] = await Promise.all([
    db
      .select({
        id: areas.id,
        slug: areas.slug,
        name: areas.name,
      })
      .from(areas),
    db
      .select(INSIGHT_SELECT)
      .from(listings)
      .leftJoin(listingCosts, eq(listingCosts.listing_id, listings.id))
      .where(
        and(
          eq(listings.status, 'active'),
          isNull(listings.deleted_at),
          eq(listings.is_demo, false)
        )
      ),
  ]);

  return computeHcmDistrictSummary(rows as PriceInsightListingRow[], allAreas);
}
