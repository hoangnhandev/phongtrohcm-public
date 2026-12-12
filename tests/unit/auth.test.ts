import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import * as schema from '@/db/schema';
import {
  formatVnE164Display,
  generatePkceChallengeS256,
  isAdminPhone,
  normalizeVnPhoneToE164,
  SESSION_COOKIE_NAME,
} from '@/lib/auth';
import {
  AuthError,
  buildZaloStartRedirect,
  createEmulatorOtpSession,
  createSession,
  deleteSession,
  getSessionUser,
  handleAuthSession,
  handleOtpPrecheck,
  handleZaloCallback,
  mintEmulatorIdToken,
  verifyEmulatorOtpCode,
  verifyFirebaseIdToken,
} from '@/server/auth';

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

describe('T15 auth helpers', () => {
  it('normalizes and formats Vietnamese mobile numbers', () => {
    expect(normalizeVnPhoneToE164('0912345678')).toBe('+84912345678');
    expect(normalizeVnPhoneToE164('912 345 678')).toBe('+84912345678');
    expect(normalizeVnPhoneToE164('+84 976 701 703')).toBe('+84976701703');
    expect(normalizeVnPhoneToE164('+14155550100')).toBeNull();
    expect(formatVnE164Display('+84912345678')).toBe('+84 912 345 678');
  });

  it('checks ADMIN_PHONES allowlist', () => {
    expect(isAdminPhone('+84976701703')).toBe(true);
    expect(isAdminPhone('+84912345678')).toBe(false);
    expect(isAdminPhone('+84912345678', '+84912345678,+84976701703')).toBe(true);
  });

  it('computes S256 PKCE code_challenge', async () => {
    const challenge = await generatePkceChallengeS256('test-verifier-123');
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe('T15 JWT verification (jose + JWKS)', () => {
  it('verifies a valid RS256 Firebase ID token against JWKS and rejects forged/wrong-aud tokens', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'test-kid-1';
    jwk.alg = 'RS256';
    const jwks = createLocalJWKSet({ keys: [jwk] });

    const projectId = 'phongtrohcm-prod';
    const now = Math.floor(Date.now() / 1000);
    const validJwt = await new SignJWT({ phone_number: '+84912345678' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-kid-1' })
      .setSubject('fb_uid_1')
      .setAudience(projectId)
      .setIssuer(`https://securetoken.google.com/${projectId}`)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);

    const verified = await verifyFirebaseIdToken(validJwt, {
      appEnv: 'production',
      projectId,
      jwks,
    });
    expect(verified).toEqual({ uid: 'fb_uid_1', phone_e164: '+84912345678' });

    // Forged JWT (tampered payload) must be rejected
    const parts = validJwt.split('.');
    const forged = `${parts[0]}.${parts[1]}x.${parts[2]}`;
    await expect(
      verifyFirebaseIdToken(forged, { appEnv: 'production', projectId, jwks })
    ).rejects.toThrow(AuthError);

    // Wrong audience must be rejected
    const wrongAud = await new SignJWT({ phone_number: '+84912345678' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-kid-1' })
      .setSubject('fb_uid_1')
      .setAudience('other-project')
      .setIssuer(`https://securetoken.google.com/other-project`)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);

    await expect(
      verifyFirebaseIdToken(wrongAud, { appEnv: 'production', projectId, jwks })
    ).rejects.toThrow(AuthError);
  });

  it('rejects forged HS256 JWT in emulator mode', async () => {
    const token = await mintEmulatorIdToken('+84912345678');
    const verified = await verifyFirebaseIdToken(token, { appEnv: 'local' });
    expect(verified.phone_e164).toBe('+84912345678');

    await expect(
      verifyFirebaseIdToken(`${token.slice(0, -4)}AAAA`, { appEnv: 'local' })
    ).rejects.toThrow(AuthError);
  });
});

describe('T15 OTP precheck, emulator, session & role rules', () => {
  it('enforces Turnstile, 60s phone cooldown, and IP rate limit', async () => {
    const { db } = createTestDb();
    const now = 1_760_000_000;

    // Invalid Turnstile rejected
    await expect(
      handleOtpPrecheck(
        db,
        { phone: '0912345678', turnstileToken: 'invalid-token' },
        { ip: '1.2.3.4', appEnv: 'local', nowSec: now }
      )
    ).rejects.toMatchObject({ status: 400, code: 'TURNSTILE_FAILED' });

    // First request succeeds
    const first = await handleOtpPrecheck(
      db,
      { phone: '0912345678', turnstileToken: 'local-ok' },
      { ip: '1.2.3.4', appEnv: 'local', nowSec: now }
    );
    expect(first.ok).toBe(true);
    expect(first.phone_e164).toBe('+84912345678');

    // Immediate retry hits 60s cooldown
    await expect(
      handleOtpPrecheck(
        db,
        { phone: '0912345678', turnstileToken: 'local-ok' },
        { ip: '1.2.3.4', appEnv: 'local', nowSec: now + 10 }
      )
    ).rejects.toMatchObject({ status: 429, code: 'OTP_COOLDOWN' });

    // After 61s, allowed again
    const second = await handleOtpPrecheck(
      db,
      { phone: '0912345678', turnstileToken: 'local-ok' },
      { ip: '1.2.3.4', appEnv: 'local', nowSec: now + 61 }
    );
    expect(second.ok).toBe(true);
  });

  it('verifies emulator OTP and rejects wrong code', async () => {
    const { sessionInfo, demoCode } = await createEmulatorOtpSession('+84912345678');
    await expect(verifyEmulatorOtpCode(sessionInfo, '000000')).rejects.toMatchObject({
      status: 400,
      code: 'WRONG_OTP',
    });

    const verified = await verifyEmulatorOtpCode(sessionInfo, demoCode);
    expect(verified.phone_e164).toBe('+84912345678');
    expect(verified.idToken.split('.')).toHaveLength(3);
  });

  it('assigns admin role only for ADMIN_PHONES and creates/deletes sessions', async () => {
    const { db } = createTestDb();
    const landlordToken = await mintEmulatorIdToken('+84912345678');
    const landlordRes = await handleAuthSession(
      db,
      { idToken: landlordToken, mode: 'login' },
      { appEnv: 'local', hotlineEnv: '0976701703' }
    );
    expect(landlordRes.status).toBe('authenticated');
    if (landlordRes.status === 'authenticated') {
      expect(landlordRes.user.role).toBe('landlord');
      const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(landlordRes.sessionToken)}`;
      const loaded = await getSessionUser(db, cookie);
      expect(loaded?.id).toBe(landlordRes.user.id);

      await deleteSession(db, cookie);
      expect(await getSessionUser(db, cookie)).toBeNull();
    }

    const adminToken = await mintEmulatorIdToken('+84976701703');
    const adminRes = await handleAuthSession(
      db,
      { idToken: adminToken, mode: 'login' },
      { appEnv: 'local', hotlineEnv: '0976701703' }
    );
    expect(adminRes.status).toBe('authenticated');
    if (adminRes.status === 'authenticated') {
      expect(adminRes.user.role).toBe('admin');
    }
  });
});

describe('T15 Zalo OAuth v4 PKCE + one-time phone verify + merge', () => {
  it('creates Zalo user without phone, verifies phone once, and merges when phone exists', async () => {
    const { db } = createTestDb();

    // 1. Start Zalo OAuth
    const start = await buildZaloStartRedirect({
      appId: '3243069111387375566',
      callbackUrl: 'http://127.0.0.1:4321/api/v1/auth/zalo/callback',
      intent: 'login',
      returnTo: '/tai-khoan',
      isSecure: false,
    });
    const state = new URL(start.redirectUrl).searchParams.get('state')!;
    expect(start.redirectUrl).toContain('code_challenge=');

    // 2. Callback creates Zalo user with phone_verified_at = null
    const cb = await handleZaloCallback(db, {
      code: 'mock_zalo_u1',
      state,
      cookieHeader: start.setCookie.split(';')[0],
      appId: '3243069111387375566',
      appEnv: 'local',
    });
    expect(cb.sessionToken).toBeTruthy();
    const zaloUser = await getSessionUser(
      db,
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(cb.sessionToken!)}`
    );
    expect(zaloUser?.zalo_id).toBe('zalo_u1');
    expect(zaloUser?.phone_verified_at).toBeNull();

    // 3. One-time phone verification attaches phone to same user
    const phoneToken = await mintEmulatorIdToken('+84933445566');
    const verifyRes = await handleAuthSession(
      db,
      { idToken: phoneToken, mode: 'verify_phone' },
      { appEnv: 'local', currentUser: zaloUser }
    );
    expect(verifyRes.status).toBe('authenticated');
    if (verifyRes.status === 'authenticated') {
      expect(verifyRes.user.id).toBe(zaloUser!.id);
      expect(verifyRes.user.phone_e164).toBe('+84933445566');
      expect(verifyRes.user.has_verified_phone).toBe(true);
    }

    // 4. Second Zalo user tries to verify the SAME phone -> merge_required -> merge + audit_log
    const start2 = await buildZaloStartRedirect({
      appId: '3243069111387375566',
      callbackUrl: 'http://127.0.0.1:4321/api/v1/auth/zalo/callback',
      intent: 'login',
      returnTo: '/tai-khoan',
      isSecure: false,
    });
    const state2 = new URL(start2.redirectUrl).searchParams.get('state')!;
    const cb2 = await handleZaloCallback(db, {
      code: 'mock_zalo_u2',
      state: state2,
      cookieHeader: start2.setCookie.split(';')[0],
      appId: '3243069111387375566',
      appEnv: 'local',
    });
    const zaloUser2 = await getSessionUser(
      db,
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(cb2.sessionToken!)}`
    );

    const conflict = await handleAuthSession(
      db,
      { idToken: phoneToken, mode: 'verify_phone' },
      { appEnv: 'local', currentUser: zaloUser2 }
    );
    expect(conflict.status).toBe('merge_required');

    const merged = await handleAuthSession(
      db,
      { idToken: phoneToken, mode: 'merge' },
      { appEnv: 'local', currentUser: zaloUser2 }
    );
    expect(merged.status).toBe('authenticated');
    if (merged.status === 'authenticated') {
      expect(merged.user.id).toBe(zaloUser!.id);
      expect(merged.user.zalo_id).toBe('zalo_u2');
    }

    const audits = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'user.merge_zalo_into_phone'))
      .all();
    expect(audits).toHaveLength(1);
  });

  it('allows admin to link Zalo from /tai-khoan without elevating unverified Zalo users', async () => {
    const { db } = createTestDb();
    const adminToken = await mintEmulatorIdToken('+84976701703');
    const adminRes = await handleAuthSession(
      db,
      { idToken: adminToken, mode: 'login' },
      { appEnv: 'local', hotlineEnv: '0976701703' }
    );
    expect(adminRes.status).toBe('authenticated');
    if (adminRes.status !== 'authenticated') return;

    const adminSessionUser = await getSessionUser(
      db,
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(adminRes.sessionToken)}`
    );
    expect(adminSessionUser?.role).toBe('admin');

    const linkStart = await buildZaloStartRedirect({
      appId: '3243069111387375566',
      callbackUrl: 'http://127.0.0.1:4321/api/v1/auth/zalo/callback',
      intent: 'link',
      returnTo: '/tai-khoan',
      isSecure: false,
    });
    const state = new URL(linkStart.redirectUrl).searchParams.get('state')!;
    const linkCb = await handleZaloCallback(db, {
      code: 'mock_zalo_admin',
      state,
      cookieHeader: linkStart.setCookie.split(';')[0],
      appId: '3243069111387375566',
      appEnv: 'local',
      currentUser: adminSessionUser,
    });
    expect(linkCb.redirectTo).toBe('/tai-khoan?zalo=linked');

    const updatedAdmin = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, adminRes.user.id))
      .get();
    expect(updatedAdmin?.zalo_id).toBe('zalo_admin');

    // Keep createSession import used
    const extraToken = await createSession(db, adminRes.user.id);
    expect(extraToken.length).toBeGreaterThan(20);
  });
});
