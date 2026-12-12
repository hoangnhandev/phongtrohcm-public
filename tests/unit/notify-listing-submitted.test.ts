import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import * as schema from '@/db/schema';
import { getPublicListingByPublicId } from '@/db/public-listings';
import { listings, users } from '@/db/schema';
import { buildDemoSeedSql } from '@/db/seed-demo';
import { notifyListingSubmitted } from '@/server/notify';

function createTestDb() {
  const sqlite = new BetterSqlite3(':memory:');
  const dir = resolve('drizzle');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sqlText = readFileSync(resolve(dir, file), 'utf8');
    for (const stmt of sqlText.split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean)) {
      sqlite.exec(stmt);
    }
  }
  sqlite.exec(buildDemoSeedSql(1_700_000_000_000));
  return drizzle(sqlite, { schema }) as unknown as Database;
}

const now = 1_760_000_000;

async function seedListing(db: Database): Promise<string> {
  const [demo] = await db.select().from(listings).limit(1);
  if (!demo) throw new Error('expected a demo-seeded listing');
  const userId = 'usr_test';
  await db.insert(users).values({
    id: userId,
    phone_e164: '+84987654321',
    phone_verified_at: now,
    display_name: 'Chủ nhà test',
    role: 'landlord',
    status: 'active',
    created_at: now,
    updated_at: now,
  });
  const listingId = 'lst_test1';
  await db.insert(listings).values({
    id: listingId,
    created_by: userId,
    public_id: 'AB12CD',
    slug: 'phong-test-ab12cd',
    landlord_id: userId,
    owner_kind: 'self',
    status: 'pending',
    title: 'Phòng trọ test',
    description: 'mô tả',
    type: demo.type,
    price_month: 3_500_000,
    area_m2: 20,
    ward_id: demo.ward_id,
    area_id: demo.area_id,
    street: 'Đường Test',
    lat: demo.lat,
    lng: demo.lng,
    public_lat: demo.public_lat,
    public_lng: demo.public_lng,
    available_from: now,
    is_demo: false,
    created_at: now,
    updated_at: now,
    published_at: now,
  });
  return listingId;
}

function makeFetchRecorder() {
  const calls: Array<{ url: string; body: unknown }> = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) });
    return new Response('{"ok":true}', { status: 200 });
  }) as typeof fetch;
  return { calls, impl };
}

describe('notifyListingSubmitted env-gating (QA fix E)', () => {
  it('no-op when no channel secrets are set', async () => {
    const db = createTestDb();
    const listingId = await seedListing(db);
    const { calls, impl } = makeFetchRecorder();
    await notifyListingSubmitted({
      db,
      listingId,
      origin: 'https://x.test',
      env: {},
      fetchImpl: impl,
    });
    expect(calls).toHaveLength(0);
  });

  it('sends Telegram when TELEGRAM secrets set; message masks the phone', async () => {
    const db = createTestDb();
    const listingId = await seedListing(db);
    const { calls, impl } = makeFetchRecorder();
    await notifyListingSubmitted({
      db,
      listingId,
      origin: 'https://x.test',
      env: { TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_CHAT_ID: '42' },
      fetchImpl: impl,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain('api.telegram.org');
    const body = calls[0]!.body as { text?: string };
    const text = body.text ?? '';
    expect(text).toContain('#AB12CD');
    expect(text).toContain('mới');
    // masked phone only — never the full number
    expect(text).toContain('43xx');
    expect(text).not.toContain('987654321');
  });

  it('sends email via Resend when RESEND secrets set; swallows channel errors', async () => {
    const db = createTestDb();
    const listingId = await seedListing(db);
    const calls: string[] = [];
    const failing = (async (input: string | URL | Request) => {
      calls.push(String(input));
      return new Response('denied', { status: 403 });
    }) as typeof fetch;
    await expect(
      notifyListingSubmitted({
        db,
        listingId,
        origin: 'https://x.test',
        env: {
          RESEND_API_KEY: 'rk',
          NOTIFY_EMAIL_TO: 'to@test',
          NOTIFY_EMAIL_FROM: 'from@test',
        },
        fetchImpl: failing,
      })
    ).resolves.toBeUndefined();
    expect(calls.some((u) => u.includes('api.resend.com'))).toBe(true);
  });
});

describe('self-listing contact fallback requires a VERIFIED user phone (review follow-up 2)', () => {
  it('unverified user phone falls back to hotline; verified phone is shown', async () => {
    const db = createTestDb();
    const listingId = await seedListing(db);

    // Make it an active self listing owned by usr_test (no profile row)
    await db
      .update(listings)
      .set({ owner_kind: 'self', status: 'active', landlord_id: 'usr_test', partner_id: null })
      .where(eq(listings.id, listingId));
    const [listing] = await db.select().from(listings).where(eq(listings.id, listingId)).limit(1);
    if (!listing) throw new Error('expected the seeded listing');

    // Case 1: user has a phone but it is NOT verified → hotline legacy fallback
    await db
      .update(users)
      .set({ phone_e164: '+84987654321', phone_verified_at: null })
      .where(eq(users.id, 'usr_test'));
    const unverified = await getPublicListingByPublicId(db, listing.public_id);
    expect(unverified?.contact.phone_display).toBe('0976 701 703');
    expect(unverified?.contact.is_managed).toBe(false);

    // Case 2: phone verified → landlord's own number is shown
    await db
      .update(users)
      .set({ phone_verified_at: now })
      .where(eq(users.id, 'usr_test'));
    const verified = await getPublicListingByPublicId(db, listing.public_id);
    expect(verified?.contact.phone_display).toBe('0987 654 321');
    expect(verified?.contact.phone_href).toBe('tel:+84987654321');
  });
});
