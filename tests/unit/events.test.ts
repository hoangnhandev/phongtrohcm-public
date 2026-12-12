import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import {
  getPublicListingByPublicId,
  getPublicPartnerBySlug,
  listActivePublicListings,
} from '@/db/public-listings';
import * as schema from '@/db/schema';
import { buildDemoSeedSql } from '@/db/seed-demo';
import {
  phoneToTelHref,
  phoneToZaloHref,
  resolveListingContact,
} from '@/lib/contact-routing';
import { recordTrackingEvents } from '@/server/events';
import { searchListings } from '@/server/listings-search';

function createTestDb() {
  const sqlite = new BetterSqlite3(':memory:');
  const dir = resolve('drizzle');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sqlText = readFileSync(resolve(dir, file), 'utf8');
    const statements = sqlText
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      sqlite.exec(stmt);
    }
  }
  sqlite.exec(buildDemoSeedSql());
  const db = drizzle(sqlite, { schema }) as unknown as Database;
  return { sqlite, db };
}

describe('T13 contact routing', () => {
  it('routes partner listings to phongtrohcm.com hotline regardless of any landlord input', () => {
    const contact = resolveListingContact({
      owner_kind: 'partner',
      landlord: {
        public_name: 'Private Partner',
        call_phone: '0919888777',
        zalo_phone: '0919888777',
      },
    });
    expect(contact).toEqual({
      label: 'Nhân — phongtrohcm.com',
      phone_display: '0976 701 703',
      phone_href: 'tel:+84976701703',
      zalo_href: 'https://zalo.me/0976701703',
      is_managed: true,
    });
  });

  it('routes self-posted listings to the landlord phone and Zalo', () => {
    const contact = resolveListingContact({
      owner_kind: 'self',
      landlord: {
        public_name: 'Cô Lan',
        call_phone: '0901234567',
        zalo_phone: '+84908765432',
      },
    });
    expect(contact).toEqual({
      label: 'Cô Lan',
      phone_display: '0901 234 567',
      phone_href: 'tel:+84901234567',
      zalo_href: 'https://zalo.me/0908765432',
      is_managed: false,
    });
  });

  it('normalizes phone numbers to Zalo and tel: hrefs', () => {
    expect(phoneToZaloHref('+84 976 701 703')).toBe('https://zalo.me/0976701703');
    expect(phoneToZaloHref('0901 234 567')).toBe('https://zalo.me/0901234567');
    expect(phoneToTelHref('0976 701 703')).toBe('tel:+84976701703');
    expect(phoneToTelHref('+84901234567')).toBe('tel:+84901234567');
  });
});

describe('T13 partner phone leak grep guard', () => {
  it('never exposes partner private phone in any public listing, search, or partner response', async () => {
    const { sqlite, db } = createTestDb();
    const secretPartnerPhone = '+84919888777';
    sqlite
      .prepare(
        `UPDATE partners SET private_phone_e164 = ?, private_zalo = ? WHERE slug = 'minh-trung-royalhomesg'`
      )
      .run(secretPartnerPhone, '0919888777');

    const [detail, list, searchRes, partner] = await Promise.all([
      getPublicListingByPublicId(db, 'DEMO01'),
      listActivePublicListings(db, { includeDemo: true }),
      searchListings(db, { limit: 20, sort: 'moi' }, { appEnv: 'staging' }),
      getPublicPartnerBySlug(db, 'minh-trung-royalhomesg'),
    ]);

    expect(detail).not.toBeNull();
    expect(detail!.contact.phone_href).toBe('tel:+84976701703');
    expect(detail!.contact.zalo_href).toBe('https://zalo.me/0976701703');

    const serialized = JSON.stringify({ detail, list, searchRes, partner });
    expect(serialized).not.toContain('0919888777');
    expect(serialized).not.toContain('919888777');
    expect(serialized).not.toContain(secretPartnerPhone);
  });
});

describe('T13 events API and listing_stats_daily dedupe', () => {
  it('counts view, zalo_click, and call_click once per day per visitor and logs click-only leads', async () => {
    const { db } = createTestDb();
    const listing = await db
      .select({ id: schema.listings.id, partner_id: schema.listings.partner_id })
      .from(schema.listings)
      .where(eq(schema.listings.public_id, 'DEMO01'))
      .get();
    expect(listing).toBeTruthy();

    // 2026-12-01 10:00 ICT
    const day1 = Math.floor(Date.UTC(2026, 11, 1, 3, 0, 0) / 1000);

    // 1st view by visitor A -> recorded
    const r1 = await recordTrackingEvents(
      db,
      { type: 'view', listingId: listing!.id },
      { visitorKey: 'vid:visitorA', nowSec: day1 }
    );
    expect(r1).toEqual({ ok: true, recorded: 1, deduped: 0, ignored: 0 });

    // 2nd view by visitor A same day -> deduped
    const r2 = await recordTrackingEvents(
      db,
      { type: 'view', listingId: listing!.id },
      { visitorKey: 'vid:visitorA', nowSec: day1 + 60 }
    );
    expect(r2).toEqual({ ok: true, recorded: 0, deduped: 1, ignored: 0 });

    // 1st view by visitor B same day -> recorded
    const r3 = await recordTrackingEvents(
      db,
      { type: 'view', listingId: listing!.id },
      { visitorKey: 'vid:visitorB', nowSec: day1 + 120 }
    );
    expect(r3).toEqual({ ok: true, recorded: 1, deduped: 0, ignored: 0 });

    // Batch zalo_click + call_click by visitor A -> both recorded
    const r4 = await recordTrackingEvents(
      db,
      {
        events: [
          {
            type: 'zalo_click',
            listingId: listing!.id,
            referrer_path: '/phong/demo-DEMO01',
            utm_source: 'facebook',
          },
          {
            type: 'call_click',
            listingId: listing!.id,
            referrer_path: '/phong/demo-DEMO01',
          },
        ],
      },
      { visitorKey: 'vid:visitorA', nowSec: day1 + 180 }
    );
    expect(r4).toEqual({ ok: true, recorded: 2, deduped: 0, ignored: 0 });

    // Repeat zalo_click by visitor A same day -> deduped
    const r5 = await recordTrackingEvents(
      db,
      { type: 'zalo_click', listingId: listing!.id },
      { visitorKey: 'vid:visitorA', nowSec: day1 + 240 }
    );
    expect(r5).toEqual({ ok: true, recorded: 0, deduped: 1, ignored: 0 });

    const stats = await db
      .select()
      .from(schema.listingStatsDaily)
      .where(eq(schema.listingStatsDaily.listing_id, listing!.id))
      .all();
    expect(stats).toHaveLength(1);
    expect(stats[0]).toMatchObject({
      date: '2026-12-01',
      views: 2,
      zalo_clicks: 1,
      call_clicks: 1,
    });

    const leadRows = await db.select().from(schema.leads).all();
    expect(leadRows).toHaveLength(2);
    expect(leadRows.map((l) => l.source).sort()).toEqual(['call_click', 'zalo_click']);
    const zaloLead = leadRows.find((l) => l.source === 'zalo_click')!;
    expect(zaloLead.tenant_phone_e164).toBeNull();
    expect(zaloLead.partner_id).toBe(listing!.partner_id);
    expect(zaloLead.utm_source).toBe('facebook');
    expect(zaloLead.referrer_path).toBe('/phong/demo-DEMO01');

    // Next ICT day: visitor A counts again on new date row
    const day2 = day1 + 86400;
    const r6 = await recordTrackingEvents(
      db,
      { type: 'view', listingId: listing!.id },
      { visitorKey: 'vid:visitorA', nowSec: day2 }
    );
    expect(r6).toEqual({ ok: true, recorded: 1, deduped: 0, ignored: 0 });

    const statsAfterDay2 = await db
      .select()
      .from(schema.listingStatsDaily)
      .where(eq(schema.listingStatsDaily.listing_id, listing!.id))
      .all();
    expect(statsAfterDay2).toHaveLength(2);
  });

  it('rejects invalid payloads with 400 and unknown listingId with 404', async () => {
    const { db } = createTestDb();
    await expect(
      recordTrackingEvents(db, { type: 'invalid', listingId: 'abc' }, { visitorKey: 'v1' })
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_EVENT' });

    await expect(
      recordTrackingEvents(db, { type: 'view', listingId: 'nonexistent' }, { visitorKey: 'v1' })
    ).rejects.toMatchObject({ status: 404, code: 'LISTING_NOT_FOUND' });
  });
});
