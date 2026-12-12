import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '@/db';
import { leads, listings, listingStatsDaily, rateLimits } from '@/db/schema';
import { getIctDateString } from '@/lib/booking';
import { newId } from '@/lib/id';

export const EVENT_TYPES = ['view', 'zalo_click', 'call_click'] as const;
export type TrackingEventType = (typeof EVENT_TYPES)[number];

const singleEventSchema = z
  .object({
    type: z.enum(EVENT_TYPES),
    listingId: z.string().trim().min(1).max(64).optional(),
    listing_id: z.string().trim().min(1).max(64).optional(),
    referrer_path: z.string().trim().max(300).optional(),
    utm_source: z.string().trim().max(120).optional(),
    utm_medium: z.string().trim().max(120).optional(),
    utm_campaign: z.string().trim().max(120).optional(),
  })
  .refine((v) => Boolean(v.listingId || v.listing_id), {
    message: 'Thiếu mã tin đăng.',
  });

const eventsPayloadSchema = z.union([
  z.object({
    events: z.array(singleEventSchema).min(1).max(20),
  }),
  singleEventSchema,
]);

export class EventError extends Error {
  status: number;
  code: string;
  message_vi: string;

  constructor(status: number, code: string, message_vi: string) {
    super(message_vi);
    this.status = status;
    this.code = code;
    this.message_vi = message_vi;
  }
}

export interface NormalizedEvent {
  type: TrackingEventType;
  listingId: string;
  referrerPath: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
}

export function parseEventsPayload(raw: unknown): NormalizedEvent[] {
  const parsed = eventsPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new EventError(400, 'INVALID_EVENT', 'Sự kiện không hợp lệ.');
  }

  const items = 'events' in parsed.data ? parsed.data.events : [parsed.data];
  return items.map((item) => ({
    type: item.type,
    listingId: (item.listingId ?? item.listing_id)!,
    referrerPath: item.referrer_path || null,
    utmSource: item.utm_source || null,
    utmMedium: item.utm_medium || null,
    utmCampaign: item.utm_campaign || null,
  }));
}

export interface RecordEventsOptions {
  visitorKey: string;
  nowSec?: number;
}

export interface RecordEventsResult {
  ok: true;
  recorded: number;
  deduped: number;
  ignored: number;
}

/**
 * Checks whether (type, listingId, dateIct, visitorKey) has already been recorded today.
 * Uses the existing rate_limits table with a 24h TTL so each visitor counts at most once/day.
 */
async function markEventOncePerDay(
  db: Database,
  key: string,
  nowSec: number
): Promise<boolean> {
  const existing = await db.select().from(rateLimits).where(eq(rateLimits.key, key)).get();
  if (existing && existing.reset_at > nowSec) {
    return false;
  }

  const resetAt = nowSec + 86400;
  await db
    .insert(rateLimits)
    .values({
      key,
      count: 1,
      reset_at: resetAt,
      created_at: nowSec,
      updated_at: nowSec,
    })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: 1,
        reset_at: resetAt,
        updated_at: nowSec,
      },
    });
  return true;
}

export async function recordTrackingEvents(
  db: Database,
  rawBody: unknown,
  opts: RecordEventsOptions
): Promise<RecordEventsResult> {
  const events = parseEventsPayload(rawBody);
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const dateIct = getIctDateString(nowSec * 1000);
  const visitor = opts.visitorKey.trim().slice(0, 64) || 'anon';

  let recorded = 0;
  let deduped = 0;
  let ignored = 0;

  for (const ev of events) {
    const listing = await db
      .select({
        id: listings.id,
        owner_kind: listings.owner_kind,
        partner_id: listings.partner_id,
        landlord_id: listings.landlord_id,
      })
      .from(listings)
      .where(and(eq(listings.id, ev.listingId), isNull(listings.deleted_at)))
      .get();

    if (!listing) {
      if (events.length === 1) {
        throw new EventError(404, 'LISTING_NOT_FOUND', 'Không tìm thấy tin đăng.');
      }
      ignored += 1;
      continue;
    }

    const dedupeKey = `ev:${ev.type}:${listing.id}:${dateIct}:${visitor}`;
    const isFresh = await markEventOncePerDay(db, dedupeKey, nowSec);
    if (!isFresh) {
      deduped += 1;
      continue;
    }

    const viewsInc = ev.type === 'view' ? 1 : 0;
    const zaloInc = ev.type === 'zalo_click' ? 1 : 0;
    const callInc = ev.type === 'call_click' ? 1 : 0;

    await db
      .insert(listingStatsDaily)
      .values({
        listing_id: listing.id,
        date: dateIct,
        views: viewsInc,
        zalo_clicks: zaloInc,
        call_clicks: callInc,
        bookings: 0,
        created_at: nowSec,
        updated_at: nowSec,
      })
      .onConflictDoUpdate({
        target: [listingStatsDaily.listing_id, listingStatsDaily.date],
        set: {
          views: sql`${listingStatsDaily.views} + ${viewsInc}`,
          zalo_clicks: sql`${listingStatsDaily.zalo_clicks} + ${zaloInc}`,
          call_clicks: sql`${listingStatsDaily.call_clicks} + ${callInc}`,
          updated_at: nowSec,
        },
      });

    if (ev.type === 'zalo_click' || ev.type === 'call_click') {
      await db.insert(leads).values({
        id: `lead_${newId()}`,
        listing_id: listing.id,
        source: ev.type,
        tenant_name: null,
        tenant_phone_e164: null,
        message: null,
        utm_source: ev.utmSource,
        utm_medium: ev.utmMedium,
        utm_campaign: ev.utmCampaign,
        referrer_path: ev.referrerPath,
        stage: 'new',
        partner_id: listing.partner_id ?? null,
        landlord_id: listing.landlord_id ?? null,
        created_at: nowSec,
        updated_at: nowSec,
      });
    }

    recorded += 1;
  }

  return { ok: true, recorded, deduped, ignored };
}
