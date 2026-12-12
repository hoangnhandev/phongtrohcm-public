import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import * as schema from '@/db/schema';
import { rateLimits } from '@/db/schema';
import {
  OTP_IP_10M_MAX,
  OTP_IP_DAY_MAX,
  OTP_PHONE_DAY_MAX,
  OTP_PHONE_HOUR_MAX,
  handleOtpPrecheck,
} from '@/server/auth';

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
  return drizzle(sqlite, { schema }) as unknown as Database;
}

async function getCounter(db: Database, key: string): Promise<number> {
  const row = await db.select().from(rateLimits).where(eq(rateLimits.key, key)).get();
  return row?.count ?? 0;
}

const NOW = 1_760_000_000;

function precheck(db: Database, phone: string, ip: string, nowSec = NOW) {
  return handleOtpPrecheck(
    db,
    { phone, turnstileToken: 'local-ok' },
    { ip, appEnv: 'local', nowSec }
  );
}

describe('two-phase OTP rate limits (QA fix D)', () => {
  it('a request rejected by a later limit does not increment other counters', async () => {
    const db = createTestDb();
    // Pre-exhaust the per-IP daily quota for this IP.
    await db.insert(rateLimits).values({
      key: 'otp:ip24h:9.9.9.9',
      count: OTP_IP_DAY_MAX,
      reset_at: NOW + 86400,
      created_at: NOW,
      updated_at: NOW,
    });

    const rejectedPhone = '0911223344';
    await expect(precheck(db, rejectedPhone, '9.9.9.9')).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMIT_IP_DAY',
    });

    // The rejected phone must have NO burned quota: cooldown + hourly + daily stay 0
    expect(await getCounter(db, `otp:cooldown:+84911223344`)).toBe(0);
    expect(await getCounter(db, `otp:phone1h:+84911223344`)).toBe(0);
    expect(await getCounter(db, `otp:phone24h:+84911223344`)).toBe(0);
  });

  it('per-phone limits block without burning other phones quota', async () => {
    const db = createTestDb();
    const phone = '0933445566';
    for (let i = 0; i < OTP_PHONE_HOUR_MAX; i++) {
      await precheck(db, phone, '8.8.8.1', NOW + i * 120);
    }
    await expect(precheck(db, phone, '8.8.8.1', NOW + 3 * 120)).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMIT_PHONE_HOUR',
    });
    expect(await getCounter(db, `otp:phone1h:+84933445566`)).toBe(OTP_PHONE_HOUR_MAX);
    expect(OTP_PHONE_DAY_MAX).toBeGreaterThan(OTP_PHONE_HOUR_MAX);
  });

  it('many different phones from one shared (CGNAT) IP pass up to the loose IP limit', async () => {
    const db = createTestDb();
    const phones = Array.from({ length: OTP_IP_10M_MAX }, (_, i) => `09120000${String(i).padStart(2, '0')}`);
    for (const phone of phones) {
      const res = await precheck(db, phone, '10.10.10.10');
      expect(res.ok).toBe(true);
    }
    // one more phone from the same IP within 10 min → blocked by loose IP limit
    await expect(precheck(db, '0912999999', '10.10.10.10')).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMIT_IP_10M',
    });
  });

  it('exposes named constants with CGNAT-safe IP limits', () => {
    expect(OTP_IP_10M_MAX).toBe(30);
    expect(OTP_IP_DAY_MAX).toBe(150);
  });
});
