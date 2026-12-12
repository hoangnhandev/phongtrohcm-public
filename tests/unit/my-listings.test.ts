import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import * as schema from '@/db/schema';
import { buildDemoSeedSql } from '@/db/seed-demo';
import { getCacheVersionState } from '@/lib/cache-version';
import {
  computeNeedsConfirm,
  formatMyListingPrice,
  formatStatCount,
  formatTenantPhoneForLandlord,
  getIctDateDaysAgo,
} from '@/lib/my-listings';
import type { SessionUser } from '@/server/auth';
import {
  confirmListingAvailability,
  listLandlordLeads,
  listLandlordListings,
  MyListingsError,
  toggleListingAvailability,
} from '@/server/my-listings';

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

function makeUser(id: string, phone: string): SessionUser {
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

describe('T21 my-listings pure helpers', () => {
  it('computes needsConfirm at day 14 with deadline at day 21 in ICT', () => {
    const nowSec = Math.floor(Date.UTC(2026, 11, 1, 5, 0, 0) / 1000); // 2026-12-01 12:00 ICT
    const day13 = nowSec - 13 * 86400;
    const day14 = nowSec - 14 * 86400;
    const day19 = nowSec - 19 * 86400;

    expect(computeNeedsConfirm('active', day13, day13, nowSec).needsConfirm).toBe(false);

    const res14 = computeNeedsConfirm('active', day14, day14, nowSec);
    expect(res14.needsConfirm).toBe(true);
    expect(res14.confirmBeforeLabel).toBe('08/12');

    const res19 = computeNeedsConfirm('active', day19, day19, nowSec);
    expect(res19.needsConfirm).toBe(true);
    expect(res19.confirmBeforeLabel).toBe('03/12');

    expect(computeNeedsConfirm('rented', day19, day19, nowSec).needsConfirm).toBe(false);
    expect(computeNeedsConfirm('pending', day19, day19, nowSec).needsConfirm).toBe(false);
  });

  it('masks tenant phone until viewing is confirmed or done', () => {
    expect(formatTenantPhoneForLandlord('+84901234567', null)).toEqual({
      display: '0901 *** 567',
      is_masked: true,
    });
    expect(formatTenantPhoneForLandlord('+84901234567', 'requested')).toEqual({
      display: '0901 *** 567',
      is_masked: true,
    });
    expect(formatTenantPhoneForLandlord('+84901234567', 'confirmed')).toEqual({
      display: '0901 234 567',
      is_masked: false,
    });
    expect(formatTenantPhoneForLandlord('+84901234567', 'done')).toEqual({
      display: '0901 234 567',
      is_masked: false,
    });
  });

  it('formats price and stat numbers in Vietnamese style', () => {
    expect(formatMyListingPrice(4_200_000)).toBe('4,2 triệu/tháng');
    expect(formatMyListingPrice(5_000_000)).toBe('5 triệu/tháng');
    expect(formatMyListingPrice(950_000)).toBe('950.000 đ/tháng');
    expect(formatStatCount(1204)).toBe('1.204');
  });
});

describe('T21 my-listings server queries and mutations', () => {
  it('lists only own self-posted listings, computes 30-day stats, and excludes partner/other landlords', async () => {
    const { db } = createTestDb();
    const nowSec = Math.floor(Date.UTC(2026, 11, 1, 5, 0, 0) / 1000);
    const landlordA = makeUser('usr_landlord_a', '+84901111111');
    const landlordB = makeUser('usr_landlord_b', '+84902222222');

    await db.insert(schema.users).values([
      {
        id: landlordA.id,
        role: 'landlord',
        phone_e164: landlordA.phone_e164,
        phone_verified_at: nowSec,
        display_name: 'A',
        created_at: nowSec,
        updated_at: nowSec,
      },
      {
        id: landlordB.id,
        role: 'landlord',
        phone_e164: landlordB.phone_e164,
        phone_verified_at: nowSec,
        display_name: 'B',
        created_at: nowSec,
        updated_at: nowSec,
      },
    ]);

    const area = await db.select().from(schema.areas).limit(1).get();
    const ward = await db.select().from(schema.wards).limit(1).get();
    expect(area).toBeTruthy();
    expect(ward).toBeTruthy();

    // Landlord A: 1 active (fresh), 1 active (needs_confirm at day 19), 1 pending, 1 rented
    // Landlord B: 1 active (must NOT appear for A)
    await db.insert(schema.listings).values([
      {
        id: 'lst_a1',
        public_id: 'A00001',
        slug: 'phong-a1',
        owner_kind: 'self',
        landlord_id: landlordA.id,
        created_by: landlordA.id,
        status: 'active',
        type: 'phong-tro',
        title: 'Phòng A1 đang hiển thị',
        description: 'Mô tả',
        area_m2: 22,
        price_month: 4_200_000,
        ward_id: ward!.id,
        area_id: area!.id,
        street: 'Điện Biên Phủ',
        lat: 10.8,
        lng: 106.7,
        public_lat: 10.8,
        public_lng: 106.7,
        available_confirmed_at: nowSec - 2 * 86400,
        published_at: nowSec - 2 * 86400,
        created_at: nowSec - 2 * 86400,
        updated_at: nowSec - 10,
      },
      {
        id: 'lst_a2',
        public_id: 'A00002',
        slug: 'phong-a2',
        owner_kind: 'self',
        landlord_id: landlordA.id,
        created_by: landlordA.id,
        status: 'active',
        type: 'phong-tro',
        title: 'Phòng A2 cần xác nhận',
        description: 'Mô tả',
        area_m2: 18,
        price_month: 3_300_000,
        ward_id: ward!.id,
        area_id: area!.id,
        street: 'Phan Văn Trị',
        lat: 10.8,
        lng: 106.7,
        public_lat: 10.8,
        public_lng: 106.7,
        available_confirmed_at: nowSec - 19 * 86400,
        published_at: nowSec - 19 * 86400,
        created_at: nowSec - 19 * 86400,
        updated_at: nowSec - 20,
      },
      {
        id: 'lst_a3',
        public_id: 'A00003',
        slug: 'phong-a3',
        owner_kind: 'self',
        landlord_id: landlordA.id,
        created_by: landlordA.id,
        status: 'pending',
        type: 'phong-tro',
        title: 'Phòng A3 chờ duyệt',
        description: 'Mô tả',
        area_m2: 25,
        price_month: 5_800_000,
        ward_id: ward!.id,
        area_id: area!.id,
        street: 'Bạch Đằng',
        lat: 10.8,
        lng: 106.7,
        public_lat: 10.8,
        public_lng: 106.7,
        created_at: nowSec - 3600,
        updated_at: nowSec - 30,
      },
      {
        id: 'lst_b1',
        public_id: 'B00001',
        slug: 'phong-b1',
        owner_kind: 'self',
        landlord_id: landlordB.id,
        created_by: landlordB.id,
        status: 'active',
        type: 'phong-tro',
        title: 'Phòng của chủ nhà B',
        description: 'Mô tả',
        area_m2: 20,
        price_month: 4_000_000,
        ward_id: ward!.id,
        area_id: area!.id,
        street: 'Xô Viết Nghệ Tĩnh',
        lat: 10.8,
        lng: 106.7,
        public_lat: 10.8,
        public_lng: 106.7,
        created_at: nowSec - 3600,
        updated_at: nowSec,
      },
    ]);

    // Seed stats for lst_a1: 2 days inside 30-day window + 1 day outside (35 days ago)
    const todayIct = getIctDateDaysAgo(nowSec, 0);
    const tenDaysAgo = getIctDateDaysAgo(nowSec, 10);
    const oldDate = getIctDateDaysAgo(nowSec, 35);
    await db.insert(schema.listingStatsDaily).values([
      {
        listing_id: 'lst_a1',
        date: todayIct,
        views: 100,
        zalo_clicks: 4,
        call_clicks: 2,
        bookings: 1,
        created_at: nowSec,
        updated_at: nowSec,
      },
      {
        listing_id: 'lst_a1',
        date: tenDaysAgo,
        views: 312,
        zalo_clicks: 2,
        call_clicks: 1,
        bookings: 2,
        created_at: nowSec,
        updated_at: nowSec,
      },
      {
        listing_id: 'lst_a1',
        date: oldDate,
        views: 999,
        zalo_clicks: 50,
        call_clicks: 50,
        bookings: 20,
        created_at: nowSec,
        updated_at: nowSec,
      },
    ]);

    const res = await listLandlordListings(db, landlordA, { nowSec });
    expect(res.counts).toEqual({ all: 3, active: 2, pending: 1, rented: 0, draft: 0 });
    expect(res.items.map((i) => i.id)).toEqual(['lst_a1', 'lst_a2', 'lst_a3']);

    // 30-day stats exclude oldDate
    expect(res.items[0]?.stats_30d).toEqual({ views: 412, inquiries: 9, bookings: 3 });
    expect(res.items[0]?.needs_confirm).toBe(false);

    // Day 19 active listing has needs_confirm = true and deadline 03/12
    expect(res.items[1]?.needs_confirm).toBe(true);
    expect(res.items[1]?.confirm_before_label).toBe('03/12');

    // Toggle availability on lst_a1 -> rented, bumps cache_version
    const beforeCache = await getCacheVersionState(db);
    const toggledOff = await toggleListingAvailability(db, 'lst_a1', landlordA, false, { nowSec });
    expect(toggledOff.status).toBe('rented');
    const afterCache = await getCacheVersionState(db);
    expect(afterCache.global).toBe(beforeCache.global + 1);

    // Toggle back to active refreshes available_confirmed_at
    const toggledOn = await toggleListingAvailability(db, 'lst_a1', landlordA, true, {
      nowSec: nowSec + 60,
    });
    expect(toggledOn.status).toBe('active');
    expect(toggledOn.available_confirmed_at).toBe(nowSec + 60);

    // Cannot toggle pending listing
    await expect(
      toggleListingAvailability(db, 'lst_a3', landlordA, false, { nowSec })
    ).rejects.toThrow(MyListingsError);

    // Landlord B cannot toggle Landlord A's listing
    await expect(
      toggleListingAvailability(db, 'lst_a1', landlordB, false, { nowSec })
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    // Confirm availability on lst_a2 clears needs_confirm
    const confirmed = await confirmListingAvailability(db, 'lst_a2', landlordA, { nowSec });
    expect(confirmed.available_confirmed_at).toBe(nowSec);
    const afterConfirm = await listLandlordListings(db, landlordA, { nowSec });
    const a2 = afterConfirm.items.find((i) => i.id === 'lst_a2');
    expect(a2?.needs_confirm).toBe(false);
  });

  it('lists landlord leads with masked phone until viewing is confirmed', async () => {
    const { db } = createTestDb();
    const nowSec = Math.floor(Date.UTC(2026, 11, 1, 5, 0, 0) / 1000);
    const landlordA = makeUser('usr_lead_a', '+84903333333');

    await db.insert(schema.users).values({
      id: landlordA.id,
      role: 'landlord',
      phone_e164: landlordA.phone_e164,
      phone_verified_at: nowSec,
      display_name: 'Chủ A',
      created_at: nowSec,
      updated_at: nowSec,
    });

    const area = await db.select().from(schema.areas).limit(1).get();
    const ward = await db.select().from(schema.wards).limit(1).get();

    await db.insert(schema.listings).values({
      id: 'lst_lead_a',
      public_id: 'LA0001',
      slug: 'phong-lead-a',
      owner_kind: 'self',
      landlord_id: landlordA.id,
      created_by: landlordA.id,
      status: 'active',
      type: 'phong-tro',
      title: 'Phòng có khách quan tâm',
      description: 'Mô tả',
      area_m2: 20,
      price_month: 4_000_000,
      ward_id: ward!.id,
      area_id: area!.id,
      street: 'Điện Biên Phủ',
      lat: 10.8,
      lng: 106.7,
      public_lat: 10.8,
      public_lng: 106.7,
      created_at: nowSec,
      updated_at: nowSec,
    });

    await db.insert(schema.leads).values([
      {
        id: 'lead_1',
        listing_id: 'lst_lead_a',
        source: 'booking',
        tenant_name: 'Nguyễn Văn A',
        tenant_phone_e164: '+84901234567',
        stage: 'new',
        landlord_id: landlordA.id,
        created_at: nowSec - 100,
        updated_at: nowSec - 100,
      },
      {
        id: 'lead_2',
        listing_id: 'lst_lead_a',
        source: 'booking',
        tenant_name: 'Trần Thị B',
        tenant_phone_e164: '+84909876543',
        stage: 'viewing_scheduled',
        landlord_id: landlordA.id,
        created_at: nowSec,
        updated_at: nowSec,
      },
    ]);

    await db.insert(schema.viewings).values([
      {
        id: 'vw_1',
        lead_id: 'lead_1',
        listing_id: 'lst_lead_a',
        slot_start: nowSec + 3600,
        slot_end: nowSec + 7200,
        status: 'requested',
        created_at: nowSec,
        updated_at: nowSec,
      },
      {
        id: 'vw_2',
        lead_id: 'lead_2',
        listing_id: 'lst_lead_a',
        slot_start: nowSec + 3600,
        slot_end: nowSec + 7200,
        status: 'confirmed',
        created_at: nowSec,
        updated_at: nowSec,
      },
    ]);

    const result = await listLandlordLeads(db, landlordA);
    expect(result).toHaveLength(2);
    // Ordered by created_at desc: lead_2 (confirmed) first, lead_1 (requested) second
    expect(result[0]?.tenant_phone_display).toBe('0909 876 543');
    expect(result[0]?.phone_masked).toBe(false);
    expect(result[1]?.tenant_phone_display).toBe('0901 *** 567');
    expect(result[1]?.phone_masked).toBe(true);

    // Ensure no demo partner listings leaked
    const partnerLeads = result.filter((r) => r.listing_id !== 'lst_lead_a');
    expect(partnerLeads).toHaveLength(0);

    // Clean check: db row still intact
    const row = await db.select().from(schema.leads).where(eq(schema.leads.id, 'lead_1')).get();
    expect(row?.tenant_phone_e164).toBe('+84901234567');
  });

  it('builds -480.webp cover URLs and exposes admin_note for draft/rejected listings only', async () => {
    const { db } = createTestDb();
    const nowSec = Math.floor(Date.now() / 1000);
    const landlord = makeUser('user_note_1', '+84905556677');

    await db.insert(schema.users).values({
      id: landlord.id,
      role: 'landlord',
      status: 'active',
      phone_e164: landlord.phone_e164,
      phone_verified_at: nowSec,
      display_name: landlord.display_name,
      created_at: nowSec,
      updated_at: nowSec,
    });

    await db.insert(schema.listings).values([
      {
        id: 'lst_note_draft',
        public_id: 'NOTED1',
        slug: 'tin-can-sua-noted1',
        owner_kind: 'self',
        landlord_id: landlord.id,
        created_by: landlord.id,
        status: 'draft',
        type: 'phong-tro',
        title: 'Phòng cần bổ sung ảnh rõ hơn',
        description: 'Mô tả phòng',
        area_m2: 20,
        max_occupants: 2,
        furniture: 'basic',
        price_month: 3200000,
        ward_id: 'ward-gia-dinh',
        area_id: 'area-binh-thanh',
        street: 'Bạch Đằng',
        lat: 10.8,
        lng: 106.7,
        public_lat: 10.801,
        public_lng: 106.701,
        is_demo: false,
        created_at: nowSec,
        updated_at: nowSec,
      },
      {
        id: 'lst_note_rej',
        public_id: 'NOTER1',
        slug: 'tin-bi-tu-choi-noter1',
        owner_kind: 'self',
        landlord_id: landlord.id,
        created_by: landlord.id,
        status: 'rejected',
        type: 'phong-tro',
        title: 'Phòng bị từ chối vì sai giá',
        description: 'Mô tả phòng',
        area_m2: 20,
        max_occupants: 2,
        furniture: 'basic',
        price_month: 3200000,
        ward_id: 'ward-gia-dinh',
        area_id: 'area-binh-thanh',
        street: 'Bạch Đằng',
        lat: 10.8,
        lng: 106.7,
        public_lat: 10.801,
        public_lng: 106.701,
        is_demo: false,
        created_at: nowSec,
        updated_at: nowSec - 10,
      },
    ]);

    await db.insert(schema.photos).values({
      id: 'ph_cover_480',
      listing_id: 'lst_note_draft',
      r2_key_base: 'l/lst_note_draft/ph_cover_480',
      width: 1600,
      height: 1200,
      sort: 0,
      is_cover: true,
      captured_at: nowSec,
      captured_at_source: 'manual',
      uploaded_by: landlord.id,
      dhash: 'abcdef0123456789',
      created_at: nowSec,
      updated_at: nowSec,
    });

    await db.insert(schema.moderationFlags).values({
      id: 'flg_chg_1',
      listing_id: 'lst_note_draft',
      code: 'CHANGES_REQUESTED',
      severity: 2,
      detail: 'Vui lòng bổ sung <script>alert(1)</script> ảnh nhà vệ sinh.',
      auto: false,
      created_at: nowSec,
      updated_at: nowSec,
    });

    await db.insert(schema.auditLog).values({
      id: 'aud_rej_1',
      actor_user_id: landlord.id,
      actor_ip_hash: 'test',
      action: 'listing.reject',
      entity: 'listing',
      entity_id: 'lst_note_rej',
      diff_json: JSON.stringify({ from_status: 'pending', to_status: 'rejected', reason: 'Giá không khớp thực tế.' }),
      at: nowSec,
      created_at: nowSec,
      updated_at: nowSec,
    });

    const { items } = await listLandlordListings(db, landlord, { nowSec });
    const draftItem = items.find((i) => i.id === 'lst_note_draft');
    const rejItem = items.find((i) => i.id === 'lst_note_rej');

    // Bug 4: cover URL uses -480.webp (not _480.webp)
    expect(draftItem?.cover_url).toBe('/media/l/lst_note_draft/ph_cover_480-480.webp');

    // Bug 5: admin_note exposed for draft (CHANGES_REQUESTED) and rejected (audit_log reason)
    expect(draftItem?.admin_note).toBe('Vui lòng bổ sung <script>alert(1)</script> ảnh nhà vệ sinh.');
    expect(draftItem?.admin_note_kind).toBe('changes_requested');
    expect(rejItem?.admin_note).toBe('Giá không khớp thực tế.');
    expect(rejItem?.admin_note_kind).toBe('rejected');

    // Once resubmitted to pending, stale admin_note is not shown
    await db
      .update(schema.listings)
      .set({ status: 'pending' })
      .where(eq(schema.listings.id, 'lst_note_draft'));
    const afterPending = await listLandlordListings(db, landlord, { nowSec });
    const pendingItem = afterPending.items.find((i) => i.id === 'lst_note_draft');
    expect(pendingItem?.admin_note).toBeNull();
    expect(pendingItem?.admin_note_kind).toBeNull();
  });
});
