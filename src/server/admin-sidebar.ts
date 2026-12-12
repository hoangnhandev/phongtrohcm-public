import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Database } from '@/db';
import { leads, listings, partners, reports, users, viewings } from '@/db/schema';
import { isBoardVisibleLeadSource } from '@/lib/crm';

export interface AdminSidebarCounts {
  queue: number;
  leads: number;
  viewings: number;
  managed: number;
  partners: number;
  self: number;
  reports: number;
}

/**
 * Single source of truth for admin sidebar badge counts across all `/admin/*` pages.
 */
export async function getAdminSidebarCounts(db: Database): Promise<AdminSidebarCounts> {
  const [queueRow, leadRows, viewingsRow, managedRow, partnersRow, selfRow, reportsRow] =
    await Promise.all([
      db
        .select({ count: sql<number>`count(*)` })
        .from(listings)
        .where(and(eq(listings.status, 'pending'), isNull(listings.deleted_at))),
      db
        .select({ source: leads.source })
        .from(leads)
        .where(isNull(leads.deleted_at)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(viewings)
        .where(inArray(viewings.status, ['requested', 'confirmed'])),
      db
        .select({ count: sql<number>`count(*)` })
        .from(listings)
        .where(
          and(
            or(eq(listings.is_managed, true), eq(listings.owner_kind, 'partner')),
            isNull(listings.deleted_at),
            inArray(listings.status, ['active', 'pending'])
          )
        ),
      db
        .select({ count: sql<number>`count(*)` })
        .from(partners)
        .where(and(eq(partners.status, 'active'), isNull(partners.deleted_at))),
      db
        .select({ count: sql<number>`count(*)` })
        .from(users)
        .where(eq(users.role, 'landlord')),
      db
        .select({ count: sql<number>`count(*)` })
        .from(reports)
        .where(eq(reports.status, 'open')),
    ]);

  return {
    queue: Number(queueRow[0]?.count ?? 0),
    leads: leadRows.filter((l) => isBoardVisibleLeadSource(l.source)).length,
    viewings: Number(viewingsRow[0]?.count ?? 0),
    managed: Number(managedRow[0]?.count ?? 0),
    partners: Number(partnersRow[0]?.count ?? 0),
    self: Number(selfRow[0]?.count ?? 0),
    reports: Number(reportsRow[0]?.count ?? 0),
  };
}
