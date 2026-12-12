import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import { getPublicListingByPublicId } from '@/db/public-listings';
import * as schema from '@/db/schema';
import { buildDemoSeedSql } from '@/db/seed-demo';
import { getCacheVersionState } from '@/lib/cache-version';
import type { SessionUser } from '@/server/auth';
import { submitListingDraft } from '@/server/listing-submit';
import { DraftError, updateDraftStep1 } from '@/server/post-drafts';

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

function makeLandlord(id: string, phone: string): SessionUser {
  return {
    id,
    role: 'landlord',
    status: 'active',
    firebase_uid: null,
    phone_e164: phone,
    phone_verified_at: 1700000000,
    display_name: 'Chủ nhà test',
    zalo_id: null,
  };
}

describe('editing live listing demotes to draft and re-runs moderation on submit', () => {
  it('demotes active listing to draft on step1 edit, hides from public, and flags phone on resubmit', async () => {
    const { db } = createTestDb();
    const now = Math.floor(Date.now() / 1000);
    const landlord = makeLandlord('user-ll-demote', '+84902223344');

    await db.insert(schema.users).values({
      id: landlord.id,
      role: 'landlord',
      status: 'active',
      phone_e164: landlord.phone_e164,
      phone_verified_at: now,
      display_name: landlord.display_name,
      created_at: now,
      updated_at: now,
    });

    const listingId = 'lst-live-edit-1';
    await db.insert(schema.listings).values({
      id: listingId,
      public_id: 'LVED01',
      slug: 'phong-tro-binh-thanh-lved01',
      owner_kind: 'self',
      landlord_id: landlord.id,
      created_by: landlord.id,
      status: 'active',
      type: 'phong-tro',
      title: 'Phòng trọ mới xây Bình Thạnh thoáng mát',
      description: 'Phòng rộng 25m2, giờ giấc tự do, an ninh tốt.',
      area_m2: 25,
      max_occupants: 2,
      furniture: 'basic',
      price_month: 4000000,
      ward_id: 'ward-gia-dinh',
      area_id: 'area-binh-thanh',
      street: 'Bạch Đằng',
      lat: 10.8027,
      lng: 106.6974,
      public_lat: 10.803,
      public_lng: 106.698,
      is_demo: false,
      created_at: now,
      updated_at: now,
    });

    await db.insert(schema.listingCosts).values({
      listing_id: listingId,
      elec_mode: 'per_kwh',
      elec_price: 3800,
      water_mode: 'per_person',
      water_price: 100000,
      parking_price: 100000,
      parking_included: false,
      wifi_price: 100000,
      wifi_included: false,
      trash_price: 30000,
      trash_included: false,
      created_at: now,
      updated_at: now,
    });

    for (let i = 0; i < 5; i++) {
      await db.insert(schema.photos).values({
        id: `ph-live-${i}`,
        listing_id: listingId,
        r2_key_base: `listings/${listingId}/ph-${i}`,
        width: 1600,
        height: 1200,
        sort: i,
        is_cover: i === 0,
        captured_at: now,
        captured_at_source: 'manual',
        uploaded_by: landlord.id,
        dhash: `0123456789abcde${i}`,
        created_at: now,
        updated_at: now,
      });
    }

    const beforeCache = await getCacheVersionState(db);

    // Edit title of active listing with a phone number
    await updateDraftStep1(
      db,
      listingId,
      landlord,
      {
        room_type: 'phong-tro',
        title: 'Phòng trọ đẹp liên hệ 0909123456 ngay',
        description: 'Phòng rộng 25m2, giờ giấc tự do, an ninh tốt.',
        area_m2: 25,
        max_occupants: 2,
        furniture: 'basic',
        amenities: [],
        available_from: '2026-12-10',
      },
      { autosave: false }
    );

    const [afterEdit] = await db
      .select({ status: schema.listings.status, title: schema.listings.title })
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId))
      .limit(1);
    expect(afterEdit?.status).toBe('draft');
    expect(afterEdit?.title).toContain('0909123456');

    // Audit log recorded
    const logs = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entity_id, listingId));
    expect(logs.some((l) => l.action === 'listing.edit_demoted')).toBe(true);

    // Area cache bumped
    const afterCache = await getCacheVersionState(db);
    expect(afterCache.areas['binh-thanh']).toBe((beforeCache.areas['binh-thanh'] ?? 0) + 1);

    // Public detail no longer shows the listing
    const pub = await getPublicListingByPublicId(db, 'LVED01');
    expect(pub).toBeNull();

    // Resubmit -> pending with moderation flags run (phone number flagged) and slug sanitized
    const submitted = await submitListingDraft({
      db,
      listingId,
      user: landlord,
      committed: true,
    });
    expect(submitted.listing.status).toBe('pending');
    const [afterSubmit] = await db
      .select({ slug: schema.listings.slug, title: schema.listings.title })
      .from(schema.listings)
      .where(eq(schema.listings.id, listingId))
      .limit(1);
    expect(afterSubmit?.slug).not.toContain('0909123456');
    expect(afterSubmit?.slug).toContain('da-an-sdt');
    const flags = await db
      .select()
      .from(schema.moderationFlags)
      .where(eq(schema.moderationFlags.listing_id, listingId));
    expect(flags.length).toBeGreaterThan(0);

    // Rented and admin_hidden edits are rejected
    await db
      .update(schema.listings)
      .set({ status: 'rented' })
      .where(eq(schema.listings.id, listingId));
    await expect(
      updateDraftStep1(db, listingId, landlord, { title: 'Sửa tin đã thuê' }, { autosave: true })
    ).rejects.toThrow(DraftError);

    await db
      .update(schema.listings)
      .set({ status: 'admin_hidden' })
      .where(eq(schema.listings.id, listingId));
    await expect(
      updateDraftStep1(db, listingId, landlord, { title: 'Sửa tin bị ẩn' }, { autosave: true })
    ).rejects.toThrow(DraftError);
  });
});
