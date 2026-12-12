import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import * as schema from '@/db/schema';
import { resolveChuNhaIndexRedirect, SESSION_COOKIE_NAME } from '@/lib/auth';
import { createPartnerSchema } from '@/lib/partners';
import { createSession, getSessionUser, type SessionUser } from '@/server/auth';
import { updateAdminLandlordStatus } from '@/server/verifications-admin';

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
  const db = drizzle(sqlite, { schema }) as unknown as Database;
  return { sqlite, db };
}

describe('Bug 6: /chu-nha redirect for logged-in users', () => {
  it('redirects active landlord and admin to /chu-nha/phong and leaves guests/suspended on login', () => {
    expect(resolveChuNhaIndexRedirect({ role: 'landlord', status: 'active' })).toBe(
      '/chu-nha/phong'
    );
    expect(resolveChuNhaIndexRedirect({ role: 'admin', status: 'active' })).toBe('/chu-nha/phong');
    expect(resolveChuNhaIndexRedirect({ role: 'landlord', status: 'suspended' })).toBeNull();
    expect(resolveChuNhaIndexRedirect(null)).toBeNull();
  });
});

describe('Bug 7: Vietnamese commission_rate_bp validation messages', () => {
  const expectedVi = 'Hoa hồng phải là số nguyên từ 0 đến 10000 (basis point).';

  it('rejects string, float, negative, and >10000 with Vietnamese message and accepts null/valid int', () => {
    for (const bad of ['abc', 1.5, -5, 99999]) {
      const res = createPartnerSchema.safeParse({
        name: 'Đối tác test',
        commission_rate_bp: bad,
      });
      expect(res.success).toBe(false);
      if (!res.success) {
        const msg = res.error.issues[0]?.message ?? '';
        expect(msg).toBe(expectedVi);
        expect(msg).not.toMatch(/Expected number/i);
      }
    }

    expect(
      createPartnerSchema.safeParse({ name: 'Đối tác test', commission_rate_bp: null }).success
    ).toBe(true);
    expect(
      createPartnerSchema.safeParse({ name: 'Đối tác test', commission_rate_bp: 500 }).success
    ).toBe(true);
  });
});

describe('Bug 8: Suspended/banned users lose session access', () => {
  it('deletes all sessions on suspend/ban and getSessionUser returns null even if a session row exists', async () => {
    const { db } = createTestDb();
    const now = Math.floor(Date.now() / 1000);

    const admin: SessionUser = {
      id: 'adm-ban-test',
      role: 'admin',
      status: 'active',
      firebase_uid: null,
      phone_e164: '+84976701703',
      phone_verified_at: now,
      display_name: 'Admin',
      zalo_id: null,
    };

    await db.insert(schema.users).values([
      {
        id: admin.id,
        role: 'admin',
        status: 'active',
        phone_e164: admin.phone_e164,
        phone_verified_at: now,
        display_name: admin.display_name,
        created_at: now,
        updated_at: now,
      },
      {
        id: 'll-ban-test',
        role: 'landlord',
        status: 'active',
        phone_e164: '+84908889900',
        phone_verified_at: now,
        display_name: 'Chủ nhà bị khóa',
        created_at: now,
        updated_at: now,
      },
    ]);

    const token = await createSession(db, 'll-ban-test');
    const cookie = `${SESSION_COOKIE_NAME}=${token}`;
    const before = await getSessionUser(db, cookie, now);
    expect(before?.id).toBe('ll-ban-test');

    // Suspend -> sessions deleted
    await updateAdminLandlordStatus(db, {
      userId: 'll-ban-test',
      admin,
      status: 'suspended',
      reason: 'Vi phạm quy định',
      actorIpHash: 'admin-ip',
    });

    const remainingSessions = await db
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.user_id, 'll-ban-test'));
    expect(remainingSessions).toHaveLength(0);
    expect(await getSessionUser(db, cookie, now)).toBeNull();

    // Even if a valid session row still exists for a suspended user, getSessionUser returns null
    const rawToken2 = await createSession(db, 'll-ban-test');
    const cookie2 = `${SESSION_COOKIE_NAME}=${rawToken2}`;
    expect(await getSessionUser(db, cookie2, now)).toBeNull();
  });
});
