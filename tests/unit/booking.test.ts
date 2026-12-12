import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import BetterSqlite3 from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import * as schema from '@/db/schema';
import { buildDemoSeedSql } from '@/db/seed-demo';
import {
  buildViewingIcs,
  formatHotlineDisplay,
  isBookingSlotAvailable,
  maskVnPhoneForDisplay,
  normalizeVnMobilePhone,
  parseSlotToUnixIct,
} from '@/lib/booking';
import { BookingError, createBookingLead } from '@/server/booking';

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
  // Drizzle D1 and better-sqlite3 share the same SQLite query API for our test usage
  const db = drizzle(sqlite, { schema }) as unknown as Database;
  return { sqlite, db };
}

// Keep DatabaseSync import unused-free check: we use BetterSqlite3 for drizzle compatibility
void DatabaseSync;

describe('T12 booking helpers', () => {
  it('normalizes valid Vietnamese mobile numbers to E.164', () => {
    expect(normalizeVnMobilePhone('0901234567')).toBe('+84901234567');
    expect(normalizeVnMobilePhone('90 123 4567')).toBe('+84901234567');
    expect(normalizeVnMobilePhone('+84 976 701 703')).toBe('+84976701703');
    expect(normalizeVnMobilePhone('84381234567')).toBe('+84381234567');
    expect(normalizeVnMobilePhone('056-123-4567')).toBe('+84561234567');
    expect(normalizeVnMobilePhone('077.123.4567')).toBe('+84771234567');
    expect(normalizeVnMobilePhone('0881234567')).toBe('+84881234567');
  });

  it('rejects invalid phone numbers', () => {
    expect(normalizeVnMobilePhone('')).toBeNull();
    expect(normalizeVnMobilePhone('09012345')).toBeNull();
    expect(normalizeVnMobilePhone('02838123456')).toBeNull();
    expect(normalizeVnMobilePhone('0123456789')).toBeNull();
    expect(normalizeVnMobilePhone('abc')).toBeNull();
  });

  it('masks E.164 phone for success sheet display', () => {
    expect(maskVnPhoneForDisplay('+84901234567')).toBe('+84 90 123 45xx');
    expect(maskVnPhoneForDisplay('+84976701703')).toBe('+84 97 670 17xx');
  });

  it('formats hotline display', () => {
    expect(formatHotlineDisplay('0976701703')).toBe('0976 701 703');
    expect(formatHotlineDisplay(undefined)).toBe('0976 701 703');
  });

  it('parses ICT date + time into 20-minute unix slot', () => {
    const slot = parseSlotToUnixIct('2026-12-01', '10:00');
    expect(slot).not.toBeNull();
    // 2026-12-01 10:00 ICT = 2026-12-01 03:00 UTC
    const expectedStart = Math.floor(Date.UTC(2026, 11, 1, 3, 0, 0) / 1000);
    expect(slot!.slotStart).toBe(expectedStart);
    expect(slot!.slotEnd).toBe(expectedStart + 1200);
    expect(parseSlotToUnixIct('2026-02-31', '10:00')).toBeNull();
  });

  it('builds valid .ics calendar content with anti-scam note and hotline', () => {
    const ics = buildViewingIcs({
      title: 'Phòng gác lửng 22 m²',
      location: 'P. Thạnh Mỹ Tây, TP.HCM',
      slotStartUnix: 1796094000,
      slotEndUnix: 1796095200,
    });
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('0976 701 703');
    expect(ics).toContain('END:VCALENDAR');
  });
});

describe('T12 createBookingLead', () => {
  it('persists lead, viewing, and daily stats for an active listing', async () => {
    const { sqlite, db } = createTestDb();
    const row = sqlite
      .prepare("SELECT id, partner_id FROM listings WHERE public_id = 'DEMO01'")
      .get() as { id: string; partner_id: string | null };

    const result = await createBookingLead(
      db,
      {
        listing_id: row.id,
        tenant_name: 'Minh Anh',
        phone: '0901234567',
        date: '2026-12-01',
        time: '10:00',
        turnstile_token: 'test-turnstile-token',
      },
      {
        ip: '198.51.100.10',
        appEnv: 'staging',
        hotline: '0976701703',
        nowSec: Math.floor(Date.parse('2026-11-30T08:00:00Z') / 1000),
      }
    );

    expect(result.ok).toBe(true);
    expect(result.lead_id).toMatch(/^lead_/);
    expect(result.viewing_id).toMatch(/^vw_/);
    expect(result.masked_phone).toBe('+84 90 123 45xx');
    expect(result.hotline).toBe('0976 701 703');

    const leadRow = sqlite
      .prepare('SELECT * FROM leads WHERE id = ?')
      .get(result.lead_id) as Record<string, unknown>;
    expect(leadRow.source).toBe('booking');
    expect(leadRow.tenant_name).toBe('Minh Anh');
    expect(leadRow.tenant_phone_e164).toBe('+84901234567');
    expect(leadRow.stage).toBe('new');
    expect(leadRow.partner_id).toBe(row.partner_id);

    const viewingRow = sqlite
      .prepare('SELECT * FROM viewings WHERE id = ?')
      .get(result.viewing_id) as Record<string, unknown>;
    expect(viewingRow.lead_id).toBe(result.lead_id);
    expect(viewingRow.status).toBe('requested');
    expect(Number(viewingRow.slot_end) - Number(viewingRow.slot_start)).toBe(1200);

    const statsRow = sqlite
      .prepare('SELECT bookings FROM listing_stats_daily WHERE listing_id = ?')
      .get(row.id) as { bookings: number };
    expect(statsRow.bookings).toBe(1);
  });

  it('enforces 5 bookings per hour per IP rate limit', async () => {
    const { sqlite, db } = createTestDb();
    const row = sqlite
      .prepare("SELECT id FROM listings WHERE public_id = 'DEMO01'")
      .get() as { id: string };

    const payload = {
      listing_id: row.id,
      tenant_name: 'Minh Anh',
      phone: '0901234567',
      date: '2026-12-01',
      time: '10:00',
      turnstile_token: 'test-turnstile-token',
    };

    for (let i = 0; i < 5; i++) {
      const res = await createBookingLead(db, payload, {
        ip: '203.0.113.55',
        appEnv: 'staging',
        nowSec: 1796090000 + i,
      });
      expect(res.ok).toBe(true);
    }

    await expect(
      createBookingLead(db, payload, {
        ip: '203.0.113.55',
        appEnv: 'staging',
        nowSec: 1796090100,
      })
    ).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
    });
  });

  it('rejects invalid phone, invalid turnstile, and demo listings in production', async () => {
    const { sqlite, db } = createTestDb();
    const row = sqlite
      .prepare("SELECT id FROM listings WHERE public_id = 'DEMO01'")
      .get() as { id: string };

    await expect(
      createBookingLead(
        db,
        {
          listing_id: row.id,
          tenant_name: 'Minh Anh',
          phone: '12345',
          date: '2026-12-01',
          time: '10:00',
          turnstile_token: 'test-turnstile-token',
        },
        { ip: '198.51.100.20', appEnv: 'staging' }
      )
    ).rejects.toBeInstanceOf(BookingError);

    const fixedNowBeforeDec1 = Math.floor(Date.parse('2026-11-30T08:00:00Z') / 1000);

    await expect(
      createBookingLead(
        db,
        {
          listing_id: row.id,
          tenant_name: 'Minh Anh',
          phone: '0901234567',
          date: '2026-12-01',
          time: '10:00',
          turnstile_token: 'invalid-token',
        },
        { ip: '198.51.100.21', appEnv: 'staging', nowSec: fixedNowBeforeDec1 }
      )
    ).rejects.toMatchObject({ status: 400, code: 'TURNSTILE_FAILED' });

    await expect(
      createBookingLead(
        db,
        {
          listing_id: row.id,
          tenant_name: 'Minh Anh',
          phone: '0901234567',
          date: '2026-12-01',
          time: '10:00',
          turnstile_token: 'test-turnstile-token',
        },
        {
          ip: '198.51.100.22',
          appEnv: 'production',
          turnstileSecretKey: 'real-secret',
          nowSec: fixedNowBeforeDec1,
          fetchImpl: async () =>
            new Response(JSON.stringify({ success: true }), { status: 200 }),
        }
      )
    ).rejects.toMatchObject({ status: 404, code: 'LISTING_NOT_FOUND' });
  });

  it('rejects past and within-1h-buffer slots in Asia/Saigon time', async () => {
    const { db } = createTestDb();
    // 2026-12-02 15:30 ICT = 2026-12-02 08:30 UTC
    const now1530IctMs = Date.parse('2026-12-02T08:30:00Z');
    expect(isBookingSlotAvailable('2026-12-02', '10:00', now1530IctMs)).toBe(false);
    expect(isBookingSlotAvailable('2026-12-02', '15:00', now1530IctMs)).toBe(false);
    expect(isBookingSlotAvailable('2026-12-02', '16:00', now1530IctMs)).toBe(false);
    expect(isBookingSlotAvailable('2026-12-02', '17:00', now1530IctMs)).toBe(true);
    expect(isBookingSlotAvailable('2026-12-02', '18:30', now1530IctMs)).toBe(true);

    // 2026-12-02 22:30 ICT = 2026-12-02 15:30 UTC -> no slots left today, tomorrow open
    const now2230IctMs = Date.parse('2026-12-02T15:30:00Z');
    expect(isBookingSlotAvailable('2026-12-02', '18:30', now2230IctMs)).toBe(false);
    expect(isBookingSlotAvailable('2026-12-03', '08:00', now2230IctMs)).toBe(true);

    const row = await db.select({ id: schema.listings.id }).from(schema.listings).limit(1).get();
    expect(row).toBeTruthy();

    await expect(
      createBookingLead(
        db,
        {
          listing_id: row!.id,
          tenant_name: 'Minh Anh',
          phone: '0901234567',
          date: '2026-12-02',
          time: '10:00',
          turnstile_token: 'test-turnstile-token',
        },
        {
          ip: '198.51.100.30',
          appEnv: 'staging',
          nowSec: Math.floor(now1530IctMs / 1000),
        }
      )
    ).rejects.toMatchObject({ status: 400, code: 'PAST_SLOT' });
  });
});
