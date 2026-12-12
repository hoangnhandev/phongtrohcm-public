import { and, eq, gt, isNull } from 'drizzle-orm';
import type { MiddlewareHandler } from 'hono';
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTVerifyGetKey } from 'jose';
import type { Database } from '@/db';
import { auditLog, listings, sessions, users } from '@/db/schema';
import type { Env } from '@/env';
import {
  authSessionSchema,
  generatePkceChallengeS256,
  generateRandomToken,
  isAdminPhone,
  isZaloLoginEnabled,
  normalizeVnPhoneToE164,
  OTP_COOLDOWN_SEC,
  otpPrecheckSchema,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SEC,
  sha256Hex,
  ZALO_OAUTH_COOKIE_NAME,
} from '@/lib/auth';
import { newId } from '@/lib/id';
import { sanitizeReturnTo } from '@/lib/return-to';
import { incrementRateLimit, peekRateLimit, verifyTurnstileToken } from '@/server/booking';

/**
 * CGNAT-friendly OTP limits. Per-phone stays strict; per-IP is loose because
 * Vietnamese 4G users share CGNAT addresses. Check (read-only) all limits,
 * then increment all — a rejected request burns no other quota.
 */
export const OTP_PHONE_COOLDOWN_SEC = OTP_COOLDOWN_SEC;
export const OTP_PHONE_COOLDOWN_MAX = 1;
export const OTP_PHONE_HOUR_MAX = 3;
export const OTP_PHONE_DAY_MAX = 6;
export const OTP_IP_PHONE_10M_MAX = 3;
export const OTP_IP_10M_MAX = 30;
export const OTP_IP_DAY_MAX = 150;
export const OTP_RATE_WINDOW_10M_SEC = 600;
export const OTP_RATE_WINDOW_HOUR_SEC = 3600;
export const OTP_RATE_WINDOW_DAY_SEC = 86400;

export const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);
const DEFAULT_DEV_PROJECT_ID = 'phongtrohcm-dev';
const DEFAULT_DEV_EMULATOR_SECRET = 'phongtrohcm-local-emulator-hs256-key-v1';
const EMULATOR_DEFAULT_OTP = '123456';

let cachedRemoteJwks: JWTVerifyGetKey | null = null;
function getGoogleJwks(): JWTVerifyGetKey {
  if (!cachedRemoteJwks) {
    cachedRemoteJwks = createRemoteJWKSet(FIREBASE_JWKS_URL);
  }
  return cachedRemoteJwks;
}

export class AuthError extends Error {
  status: number;
  code: string;
  message_vi: string;
  retryAfterSec?: number;

  constructor(status: number, code: string, message_vi: string, retryAfterSec?: number) {
    super(message_vi);
    this.status = status;
    this.code = code;
    this.message_vi = message_vi;
    this.retryAfterSec = retryAfterSec;
  }
}

export interface SessionUser {
  id: string;
  phone_e164: string | null;
  phone_verified_at: number | null;
  display_name: string | null;
  role: 'landlord' | 'staff' | 'admin';
  status: 'active' | 'suspended' | 'banned';
  firebase_uid: string | null;
  zalo_id: string | null;
}

export interface VerifiedFirebaseToken {
  uid: string;
  phone_e164: string;
}

export interface VerifyFirebaseOptions {
  appEnv?: string;
  projectId?: string;
  emulatorSecret?: string;
  jwks?: JWTVerifyGetKey;
}

function getEmulatorSecretBytes(secret?: string): Uint8Array {
  return new TextEncoder().encode(secret?.trim() || DEFAULT_DEV_EMULATOR_SECRET);
}

export async function mintEmulatorIdToken(
  phoneE164: string,
  opts: { uid?: string; projectId?: string; emulatorSecret?: string; ttlSec?: number } = {}
): Promise<string> {
  const projectId = opts.projectId?.trim() || DEFAULT_DEV_PROJECT_ID;
  const uid = opts.uid ?? `emu_${(await sha256Hex(phoneE164)).slice(0, 16)}`;
  const now = Math.floor(Date.now() / 1000);
  const exp = now + (opts.ttlSec ?? 3600);
  return new SignJWT({ phone_number: phoneE164 })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(uid)
    .setAudience(projectId)
    .setIssuer(`https://securetoken.google.com/${projectId}`)
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(getEmulatorSecretBytes(opts.emulatorSecret));
}

export async function verifyFirebaseIdToken(
  idToken: string,
  opts: VerifyFirebaseOptions = {}
): Promise<VerifiedFirebaseToken> {
  const appEnv = opts.appEnv ?? 'local';
  const projectId = opts.projectId?.trim() || DEFAULT_DEV_PROJECT_ID;
  const issuer = `https://securetoken.google.com/${projectId}`;

  let payload: Record<string, unknown>;
  try {
    if (opts.jwks) {
      const res = await jwtVerify(idToken, opts.jwks, {
        audience: projectId,
        issuer,
      });
      payload = res.payload as Record<string, unknown>;
    } else if (appEnv !== 'production') {
      // Non-production: verify HS256 emulator JWT (rejects forged/tampered/unsigned JWTs)
      const res = await jwtVerify(idToken, getEmulatorSecretBytes(opts.emulatorSecret), {
        audience: projectId,
        issuer,
        algorithms: ['HS256'],
      });
      payload = res.payload as Record<string, unknown>;
    } else {
      // Production: verify RS256 against Google securetoken JWKS (cached)
      const res = await jwtVerify(idToken, getGoogleJwks(), {
        audience: projectId,
        issuer,
        algorithms: ['RS256'],
      });
      payload = res.payload as Record<string, unknown>;
    }
  } catch {
    throw new AuthError(401, 'INVALID_TOKEN', 'Phiên xác thực không hợp lệ hoặc đã hết hạn.');
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const rawPhone = typeof payload.phone_number === 'string' ? payload.phone_number.trim() : '';
  const phoneE164 = normalizeVnPhoneToE164(rawPhone);

  if (!sub || !phoneE164) {
    throw new AuthError(
      401,
      'INVALID_TOKEN_CLAIMS',
      'Mã xác thực thiếu số điện thoại Việt Nam hợp lệ.'
    );
  }

  return { uid: sub, phone_e164: phoneE164 };
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function buildSessionCookie(rawToken: string, isSecure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${SESSION_TTL_SEC}`,
  ];
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearSessionCookie(isSecure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}

export async function createSession(
  db: Database,
  userId: string,
  meta: { ip?: string; ua?: string; nowSec?: number } = {}
): Promise<string> {
  const now = meta.nowSec ?? Math.floor(Date.now() / 1000);
  const rawToken = generateRandomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const ipHash = meta.ip ? (await sha256Hex(meta.ip)).slice(0, 32) : null;
  const ua = meta.ua ? meta.ua.slice(0, 255) : null;

  await db.insert(sessions).values({
    id: tokenHash,
    user_id: userId,
    expires_at: now + SESSION_TTL_SEC,
    ip_hash: ipHash,
    ua,
    created_at: now,
    updated_at: now,
  });

  return rawToken;
}

export async function getSessionUser(
  db: Database,
  cookieHeader: string | undefined,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<SessionUser | null> {
  const rawToken = parseCookieValue(cookieHeader, SESSION_COOKIE_NAME);
  if (!rawToken) return null;

  const tokenHash = await sha256Hex(rawToken);
  const row = await db
    .select({
      user: {
        id: users.id,
        phone_e164: users.phone_e164,
        phone_verified_at: users.phone_verified_at,
        display_name: users.display_name,
        role: users.role,
        status: users.status,
        firebase_uid: users.firebase_uid,
        zalo_id: users.zalo_id,
      },
      sessionExpiresAt: sessions.expires_at,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.user_id, users.id))
    .where(
      and(
        eq(sessions.id, tokenHash),
        gt(sessions.expires_at, nowSec),
        isNull(users.deleted_at)
      )
    )
    .get();

  if (!row || row.user.status !== 'active') return null;
  return row.user;
}

export async function deleteSession(
  db: Database,
  cookieHeader: string | undefined
): Promise<void> {
  const rawToken = parseCookieValue(cookieHeader, SESSION_COOKIE_NAME);
  if (!rawToken) return;
  const tokenHash = await sha256Hex(rawToken);
  await db.delete(sessions).where(eq(sessions.id, tokenHash));
}

export interface OtpPrecheckOptions {
  ip: string;
  appEnv?: string;
  turnstileSecretKey?: string;
  nowSec?: number;
  fetchImpl?: typeof fetch;
}

export async function handleOtpPrecheck(
  db: Database,
  rawBody: unknown,
  opts: OtpPrecheckOptions
): Promise<{ ok: true; phone_e164: string; cooldown_sec: number }> {
  const parsed = otpPrecheckSchema.safeParse(rawBody);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new AuthError(400, 'VALIDATION_ERROR', first?.message ?? 'Dữ liệu không hợp lệ.');
  }

  const phoneE164 = normalizeVnPhoneToE164(parsed.data.phone);
  if (!phoneE164) {
    throw new AuthError(
      400,
      'INVALID_PHONE',
      'Chỉ hỗ trợ số điện thoại di động Việt Nam (+84).'
    );
  }

  const turnstileOk = await verifyTurnstileToken(parsed.data.turnstileToken, opts.ip, {
    appEnv: opts.appEnv,
    secretKey: opts.turnstileSecretKey,
    fetchImpl: opts.fetchImpl,
  });
  if (!turnstileOk) {
    throw new AuthError(
      400,
      'TURNSTILE_FAILED',
      'Xác minh chống spam thất bại. Vui lòng thử lại.'
    );
  }

  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);

  // Two-phase (CGNAT-friendly): peek ALL limits read-only first; only when every
  // check passes, increment all counters — a rejected request burns no quota.
  const checks: Array<{
    key: string;
    windowSec: number;
    code: string;
    message: string;
  }> = [
    {
      key: `otp:cooldown:${phoneE164}`,
      windowSec: OTP_PHONE_COOLDOWN_SEC,
      code: 'OTP_COOLDOWN',
      message: 'Vui lòng đợi trước khi gửi lại mã.',
    },
    {
      key: `otp:phone1h:${phoneE164}`,
      windowSec: OTP_RATE_WINDOW_HOUR_SEC,
      code: 'RATE_LIMIT_PHONE_HOUR',
      message: 'Số điện thoại này đã nhận quá nhiều mã trong 1 giờ. Vui lòng thử lại sau.',
    },
    {
      key: `otp:phone24h:${phoneE164}`,
      windowSec: OTP_RATE_WINDOW_DAY_SEC,
      code: 'RATE_LIMIT_PHONE_DAY',
      message: 'Số điện thoại này đã vượt quá giới hạn gửi mã trong ngày. Vui lòng thử lại ngày mai.',
    },
    {
      key: `otp:ipphone10m:${opts.ip}:${phoneE164}`,
      windowSec: OTP_RATE_WINDOW_10M_SEC,
      code: 'RATE_LIMIT_IP_PHONE_10M',
      message: 'Số này đã nhận quá nhiều mã trong 10 phút. Vui lòng thử lại sau.',
    },
    {
      key: `otp:ip10m:${opts.ip}`,
      windowSec: OTP_RATE_WINDOW_10M_SEC,
      code: 'RATE_LIMIT_IP_10M',
      message: 'Bạn đã yêu cầu mã quá nhiều lần. Vui lòng thử lại sau ít phút.',
    },
    {
      key: `otp:ip24h:${opts.ip}`,
      windowSec: OTP_RATE_WINDOW_DAY_SEC,
      code: 'RATE_LIMIT_IP_DAY',
      message: 'Bạn đã vượt quá giới hạn gửi mã trong ngày. Vui lòng thử lại ngày mai.',
    },
  ];
  const limits: Record<string, number> = {
    [`otp:cooldown:${phoneE164}`]: OTP_PHONE_COOLDOWN_MAX,
    [`otp:phone1h:${phoneE164}`]: OTP_PHONE_HOUR_MAX,
    [`otp:phone24h:${phoneE164}`]: OTP_PHONE_DAY_MAX,
    [`otp:ipphone10m:${opts.ip}:${phoneE164}`]: OTP_IP_PHONE_10M_MAX,
    [`otp:ip10m:${opts.ip}`]: OTP_IP_10M_MAX,
    [`otp:ip24h:${opts.ip}`]: OTP_IP_DAY_MAX,
  };

  const results = await Promise.all(
    checks.map((c) => peekRateLimit(db, c.key, limits[c.key]!, c.windowSec, now))
  );

  const rejectedIdx = results.findIndex((r) => !r.allowed);
  if (rejectedIdx !== -1) {
    const rejected = checks[rejectedIdx]!;
    const result = results[rejectedIdx]!;
    const message =
      rejected.code === 'OTP_COOLDOWN'
        ? `Vui lòng chờ ${result.retryAfterSec} giây trước khi gửi lại mã.`
        : rejected.message;
    throw new AuthError(429, rejected.code, message, result.retryAfterSec);
  }

  await Promise.all(
    checks.map((c) => incrementRateLimit(db, c.key, c.windowSec, now))
  );

  return { ok: true, phone_e164: phoneE164, cooldown_sec: OTP_PHONE_COOLDOWN_SEC };
}

export async function createEmulatorOtpSession(
  phoneE164: string,
  opts: { emulatorSecret?: string } = {}
): Promise<{ sessionInfo: string; demoCode: string }> {
  const code = EMULATOR_DEFAULT_OTP;
  const now = Math.floor(Date.now() / 1000);
  const sessionInfo = await new SignJWT({ phone_number: phoneE164, code })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject('otp_session')
    .setIssuedAt(now)
    .setExpirationTime(now + 300) // 5 minutes
    .sign(getEmulatorSecretBytes(opts.emulatorSecret));

  return { sessionInfo, demoCode: code };
}

export async function verifyEmulatorOtpCode(
  sessionInfo: string,
  code: string,
  opts: { projectId?: string; emulatorSecret?: string } = {}
): Promise<{ idToken: string; phone_e164: string }> {
  let payload: Record<string, unknown>;
  try {
    const res = await jwtVerify(sessionInfo, getEmulatorSecretBytes(opts.emulatorSecret), {
      algorithms: ['HS256'],
    });
    payload = res.payload as Record<string, unknown>;
  } catch {
    throw new AuthError(400, 'OTP_EXPIRED', 'Mã xác nhận đã hết hạn. Vui lòng gửi lại mã mới.');
  }

  const expectedCode = typeof payload.code === 'string' ? payload.code : '';
  const phoneE164 = typeof payload.phone_number === 'string' ? payload.phone_number : '';
  if (!expectedCode || !phoneE164) {
    throw new AuthError(400, 'OTP_INVALID', 'Phiên OTP không hợp lệ.');
  }
  if (code.trim() !== expectedCode) {
    throw new AuthError(400, 'WRONG_OTP', 'Mã xác nhận không đúng. Vui lòng kiểm tra lại.');
  }

  const idToken = await mintEmulatorIdToken(phoneE164, {
    projectId: opts.projectId,
    emulatorSecret: opts.emulatorSecret,
  });

  return { idToken, phone_e164: phoneE164 };
}

export interface AuthSessionOptions {
  appEnv?: string;
  projectId?: string;
  emulatorSecret?: string;
  adminPhonesEnv?: string;
  hotlineEnv?: string;
  ip?: string;
  ua?: string;
  currentUser?: SessionUser | null;
  jwks?: JWTVerifyGetKey;
  nowSec?: number;
}

export type AuthSessionResult =
  | {
      status: 'authenticated';
      user: {
        id: string;
        phone_e164: string | null;
        phone_verified_at: number | null;
        display_name: string | null;
        role: 'landlord' | 'admin';
        zalo_id: string | null;
        has_verified_phone: boolean;
      };
      sessionToken: string;
    }
  | {
      status: 'merge_required';
      phone_e164: string;
      message_vi: string;
    };

export async function handleAuthSession(
  db: Database,
  rawBody: unknown,
  opts: AuthSessionOptions
): Promise<AuthSessionResult> {
  const parsed = authSessionSchema.safeParse(rawBody);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new AuthError(400, 'VALIDATION_ERROR', first?.message ?? 'Dữ liệu không hợp lệ.');
  }

  const verified = await verifyFirebaseIdToken(parsed.data.idToken, {
    appEnv: opts.appEnv,
    projectId: opts.projectId,
    emulatorSecret: opts.emulatorSecret,
    jwks: opts.jwks,
  });

  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const isAdmin = isAdminPhone(verified.phone_e164, opts.adminPhonesEnv, opts.hotlineEnv);
  const mode = parsed.data.mode;

  // Mode 2 & 3: One-time phone verification or merge for an existing logged-in Zalo user
  if (mode === 'verify_phone' || mode === 'merge') {
    const current = opts.currentUser;
    if (!current) {
      throw new AuthError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để xác minh số điện thoại.');
    }

    const existingByPhone = await db
      .select()
      .from(users)
      .where(and(eq(users.phone_e164, verified.phone_e164), isNull(users.deleted_at)))
      .get();

    if (existingByPhone && existingByPhone.id !== current.id) {
      if (mode === 'verify_phone') {
        return {
          status: 'merge_required',
          phone_e164: verified.phone_e164,
          message_vi:
            'Số điện thoại này đã có tài khoản. Bạn có muốn gộp tài khoản Zalo hiện tại vào tài khoản đó không?',
        };
      }

      // mode === 'merge': OTP proves ownership of existingByPhone.
      // Transfer zalo_id onto existingByPhone, soft-delete temporary Zalo-only user, log to audit_log.
      const zaloIdToTransfer = current.zalo_id;
      const nextRole = isAdmin ? 'admin' : existingByPhone.role === 'admin' ? 'admin' : 'landlord';

      await db
        .update(users)
        .set({
          zalo_id: null,
          deleted_at: now,
          updated_at: now,
        })
        .where(eq(users.id, current.id));

      await db
        .update(users)
        .set({
          zalo_id: zaloIdToTransfer ?? existingByPhone.zalo_id,
          firebase_uid: existingByPhone.firebase_uid ?? verified.uid,
          phone_verified_at: existingByPhone.phone_verified_at ?? now,
          role: nextRole,
          last_login_at: now,
          updated_at: now,
        })
        .where(eq(users.id, existingByPhone.id));

      // Keep Zalo-only user's drafts reachable after the merge: reassign them
      // to the surviving (phone-verified) account.
      await db
        .update(listings)
        .set({ landlord_id: existingByPhone.id, created_by: existingByPhone.id, updated_at: now })
        .where(and(eq(listings.landlord_id, current.id), eq(listings.status, 'draft')));

      const ipHash = opts.ip ? (await sha256Hex(opts.ip)).slice(0, 32) : null;
      await db.insert(auditLog).values({
        id: `aud_${newId()}`,
        actor_user_id: existingByPhone.id,
        actor_ip_hash: ipHash,
        action: 'user.merge_zalo_into_phone',
        entity: 'user',
        entity_id: existingByPhone.id,
        diff_json: JSON.stringify({
          merged_from_user_id: current.id,
          zalo_id: zaloIdToTransfer,
          phone_e164: verified.phone_e164,
        }),
        at: now,
        created_at: now,
        updated_at: now,
      });

      const sessionToken = await createSession(db, existingByPhone.id, {
        ip: opts.ip,
        ua: opts.ua,
        nowSec: now,
      });

      return {
        status: 'authenticated',
        user: {
          id: existingByPhone.id,
          phone_e164: existingByPhone.phone_e164,
          phone_verified_at: existingByPhone.phone_verified_at ?? now,
          display_name: existingByPhone.display_name,
          role: nextRole,
          zalo_id: zaloIdToTransfer ?? existingByPhone.zalo_id,
          has_verified_phone: true,
        },
        sessionToken,
      };
    }

    // No conflict: attach verified phone to current user
    const nextRole = isAdmin ? 'admin' : current.role === 'admin' ? 'admin' : 'landlord';
    await db
      .update(users)
      .set({
        phone_e164: verified.phone_e164,
        phone_verified_at: now,
        firebase_uid: current.firebase_uid ?? verified.uid,
        role: nextRole,
        updated_at: now,
      })
      .where(eq(users.id, current.id));

    const sessionToken = await createSession(db, current.id, {
      ip: opts.ip,
      ua: opts.ua,
      nowSec: now,
    });

    return {
      status: 'authenticated',
      user: {
        id: current.id,
        phone_e164: verified.phone_e164,
        phone_verified_at: now,
        display_name: current.display_name,
        role: nextRole,
        zalo_id: current.zalo_id,
        has_verified_phone: true,
      },
      sessionToken,
    };
  }

  // Mode 1: Normal phone OTP login
  let user = await db
    .select()
    .from(users)
    .where(and(eq(users.phone_e164, verified.phone_e164), isNull(users.deleted_at)))
    .get();

  if (!user) {
    user = await db
      .select()
      .from(users)
      .where(and(eq(users.firebase_uid, verified.uid), isNull(users.deleted_at)))
      .get();
  }

  if (user) {
    if (user.status !== 'active') {
      throw new AuthError(403, 'ACCOUNT_DISABLED', 'Tài khoản này đã bị tạm khóa.');
    }
    const nextRole: 'landlord' | 'admin' = isAdmin ? 'admin' : 'landlord';
    await db
      .update(users)
      .set({
        phone_e164: verified.phone_e164,
        phone_verified_at: user.phone_verified_at ?? now,
        firebase_uid: user.firebase_uid ?? verified.uid,
        role: nextRole,
        last_login_at: now,
        updated_at: now,
      })
      .where(eq(users.id, user.id));

    const sessionToken = await createSession(db, user.id, {
      ip: opts.ip,
      ua: opts.ua,
      nowSec: now,
    });

    return {
      status: 'authenticated',
      user: {
        id: user.id,
        phone_e164: verified.phone_e164,
        phone_verified_at: user.phone_verified_at ?? now,
        display_name: user.display_name,
        role: nextRole,
        zalo_id: user.zalo_id,
        has_verified_phone: true,
      },
      sessionToken,
    };
  }

  const newUserId = `usr_${newId()}`;
  const role: 'landlord' | 'admin' = isAdmin ? 'admin' : 'landlord';
  await db.insert(users).values({
    id: newUserId,
    phone_e164: verified.phone_e164,
    phone_verified_at: now,
    display_name: null,
    role,
    status: 'active',
    firebase_uid: verified.uid,
    zalo_id: null,
    last_login_at: now,
    deleted_at: null,
    created_at: now,
    updated_at: now,
  });

  const sessionToken = await createSession(db, newUserId, {
    ip: opts.ip,
    ua: opts.ua,
    nowSec: now,
  });

  return {
    status: 'authenticated',
    user: {
      id: newUserId,
      phone_e164: verified.phone_e164,
      phone_verified_at: now,
      display_name: null,
      role,
      zalo_id: null,
      has_verified_phone: true,
    },
    sessionToken,
  };
}

export interface ZaloOAuthStateCookie {
  state: string;
  code_verifier: string;
  intent: 'login' | 'link';
  return_to: string;
}

export async function buildZaloStartRedirect(opts: {
  appId: string;
  callbackUrl: string;
  intent: 'login' | 'link';
  returnTo: string;
  featureFlag?: string;
  isSecure: boolean;
}): Promise<{ redirectUrl: string; setCookie: string }> {
  if (!isZaloLoginEnabled(opts.featureFlag)) {
    throw new AuthError(404, 'ZALO_DISABLED', 'Đăng nhập Zalo hiện chưa được bật.');
  }

  const state = generateRandomToken(24);
  const codeVerifier = generateRandomToken(32);
  const codeChallenge = await generatePkceChallengeS256(codeVerifier);

  const safeReturnTo = sanitizeReturnTo(opts.returnTo);

  const cookiePayload: ZaloOAuthStateCookie = {
    state,
    code_verifier: codeVerifier,
    intent: opts.intent,
    return_to: safeReturnTo,
  };

  const cookieParts = [
    `${ZALO_OAUTH_COOKIE_NAME}=${encodeURIComponent(JSON.stringify(cookiePayload))}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=600',
  ];
  if (opts.isSecure) cookieParts.push('Secure');

  const params = new URLSearchParams({
    app_id: opts.appId,
    redirect_uri: opts.callbackUrl,
    code_challenge: codeChallenge,
    state,
  });

  return {
    redirectUrl: `https://oauth.zaloapp.com/v4/permission?${params.toString()}`,
    setCookie: cookieParts.join('; '),
  };
}

export interface ZaloProfile {
  id: string;
  name: string | null;
}

const ZALO_RELAY_PROBE_TIMEOUT_MS = 4000;
const ZALO_RELAY_HEALTH_OK_TTL_MS = 60_000;
const ZALO_RELAY_HEALTH_FAIL_TTL_MS = 3_000;
const zaloRelayHealthCache = new Map<string, { ok: boolean; expiresAt: number }>();

export async function isZaloRelayAvailable(opts: {
  relayUrl?: string;
  relaySecret?: string;
  appEnv?: string;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<boolean> {
  const relayUrl = opts.relayUrl?.trim().replace(/\/+$/, '');
  if (!relayUrl) {
    // Non-production (local/CI/staging) does not require the VN relay tunnel
    return opts.appEnv !== 'production';
  }
  if (!opts.relaySecret) {
    return false;
  }

  const now = opts.nowMs ?? Date.now();
  const cached = zaloRelayHealthCache.get(relayUrl);
  if (cached && cached.expiresAt > now) {
    return cached.ok;
  }

  const fetcher = opts.fetchImpl ?? fetch;
  let ok = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetcher(`${relayUrl}/health`, {
        method: 'GET',
        headers: { 'x-zalo-relay-secret': opts.relaySecret },
        signal: AbortSignal.timeout(ZALO_RELAY_PROBE_TIMEOUT_MS),
      });
      if (res.ok) {
        ok = true;
        break;
      }
      ok = false;
    } catch {
      ok = false;
    }
  }

  const ttl = ok ? ZALO_RELAY_HEALTH_OK_TTL_MS : ZALO_RELAY_HEALTH_FAIL_TTL_MS;
  zaloRelayHealthCache.set(relayUrl, { ok, expiresAt: now + ttl });
  return ok;
}

const ZALO_FETCH_TIMEOUT_MS = 8000;

async function fetchWithOneRetry(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetcher(url, {
        ...init,
        signal: AbortSignal.timeout(ZALO_FETCH_TIMEOUT_MS),
      });
      if (res.status >= 500 && attempt === 0) {
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt === 0) {
        continue;
      }
    }
  }
  throw lastErr ?? new Error('Zalo upstream request failed');
}

export async function exchangeZaloCodeForProfile(opts: {
  code: string;
  codeVerifier: string;
  appId: string;
  appSecret: string;
  relayUrl?: string;
  relaySecret?: string;
  fetchImpl?: typeof fetch;
}): Promise<ZaloProfile> {
  const fetcher = opts.fetchImpl ?? fetch;

  let tokenRes: Response;
  try {
    tokenRes = await fetchWithOneRetry(fetcher, 'https://oauth.zaloapp.com/v4/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        secret_key: opts.appSecret,
      },
      body: new URLSearchParams({
        app_id: opts.appId,
        code: opts.code,
        code_verifier: opts.codeVerifier,
        grant_type: 'authorization_code',
      }),
    });
  } catch (err) {
    console.error(
      'Zalo /v4/access_token network/timeout error:',
      err instanceof Error ? err.name : 'UnknownError'
    );
    throw new AuthError(
      502,
      'ZALO_UPSTREAM',
      'Zalo đang bận hoặc kết nối bị gián đoạn. Vui lòng thử lại.'
    );
  }

  if (tokenRes.status >= 500) {
    console.error('Zalo /v4/access_token upstream error:', JSON.stringify({ status: tokenRes.status }));
    throw new AuthError(
      502,
      'ZALO_UPSTREAM',
      'Zalo đang bận hoặc kết nối bị gián đoạn. Vui lòng thử lại.'
    );
  }

  if (!tokenRes.ok) {
    console.error('Zalo /v4/access_token HTTP error:', JSON.stringify({ status: tokenRes.status }));
    throw new AuthError(502, 'ZALO_TOKEN_ERROR', 'Không thể xác thực với Zalo. Vui lòng thử lại.');
  }

  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    error?: number;
    error_name?: string;
    error_reason?: string;
  };
  if (!tokenJson.access_token) {
    console.error(
      'Zalo /v4/access_token error:',
      JSON.stringify({
        status: tokenRes.status,
        error: tokenJson.error,
        error_name: tokenJson.error_name,
        error_reason: tokenJson.error_reason,
      })
    );
    throw new AuthError(
      502,
      'ZALO_CODE_INVALID',
      'Phiên đăng nhập Zalo đã hết hạn hoặc đã được sử dụng. Vui lòng thử lại.'
    );
  }

  // Use access_token once to fetch id + name + picture; never store it.
  // When ZALO_RELAY_URL + ZALO_RELAY_SECRET are set, route through the VN-IP relay
  // to satisfy Zalo Graph API's Vietnam-only IP policy (-501).
  const relayUrl = opts.relayUrl?.trim().replace(/\/+$/, '');
  const meEndpoint =
    relayUrl && opts.relaySecret
      ? `${relayUrl}/v2.0/me`
      : 'https://graph.zalo.me/v2.0/me?fields=id,name,picture';
  const meHeaders: Record<string, string> = {
    access_token: tokenJson.access_token,
  };
  if (relayUrl && opts.relaySecret) {
    meHeaders['x-zalo-relay-secret'] = opts.relaySecret;
  }

  let meRes: Response;
  try {
    meRes = await fetchWithOneRetry(fetcher, meEndpoint, {
      method: 'GET',
      headers: meHeaders,
    });
  } catch (err) {
    console.error(
      'Zalo /v2.0/me network/timeout error:',
      err instanceof Error ? err.name : 'UnknownError'
    );
    throw new AuthError(
      502,
      'ZALO_UPSTREAM',
      'Zalo đang bận hoặc kết nối bị gián đoạn. Vui lòng thử lại.'
    );
  }

  if (meRes.status >= 500) {
    console.error('Zalo /v2.0/me upstream error:', JSON.stringify({ status: meRes.status }));
    throw new AuthError(
      502,
      'ZALO_UPSTREAM',
      'Zalo đang bận hoặc kết nối bị gián đoạn. Vui lòng thử lại.'
    );
  }

  if (!meRes.ok) {
    throw new AuthError(
      502,
      'ZALO_PROFILE_ERROR',
      'Không thể lấy thông tin tài khoản Zalo. Vui lòng thử lại.'
    );
  }

  const meJson = (await meRes.json()) as { id?: string; name?: string; error?: number; message?: string };
  if (!meJson.id) {
    console.error('Zalo /v2.0/me missing id:', JSON.stringify(meJson));
    throw new AuthError(502, 'ZALO_ID_MISSING', 'Không lấy được mã định danh Zalo.');
  }

  return {
    id: String(meJson.id),
    name: typeof meJson.name === 'string' && meJson.name.trim() ? meJson.name.trim() : null,
  };
}

export async function handleZaloCallback(
  db: Database,
  opts: {
    code: string;
    state: string;
    cookieHeader?: string;
    appId: string;
    appSecret?: string;
    relayUrl?: string;
    relaySecret?: string;
    appEnv?: string;
    adminPhonesEnv?: string;
    hotlineEnv?: string;
    ip?: string;
    ua?: string;
    currentUser?: SessionUser | null;
    fetchImpl?: typeof fetch;
    nowSec?: number;
  }
): Promise<{ redirectTo: string; sessionToken?: string }> {
  const rawCookie = parseCookieValue(opts.cookieHeader, ZALO_OAUTH_COOKIE_NAME);
  if (!rawCookie) {
    throw new AuthError(400, 'ZALO_STATE_MISSING', 'Phiên đăng nhập Zalo đã hết hạn.');
  }

  let saved: ZaloOAuthStateCookie;
  try {
    saved = JSON.parse(rawCookie) as ZaloOAuthStateCookie;
  } catch {
    throw new AuthError(400, 'ZALO_STATE_INVALID', 'Phiên đăng nhập Zalo không hợp lệ.');
  }

  if (!saved.state || saved.state !== opts.state) {
    throw new AuthError(400, 'ZALO_STATE_MISMATCH', 'Trạng thái xác thực Zalo không khớp.');
  }

  let profile: ZaloProfile;
  if (opts.appEnv !== 'production' && !opts.appSecret && opts.code.startsWith('mock_zalo_')) {
    // Deterministic mocked Zalo login for local/CI e2e without real Zalo secret
    const mockId = opts.code.replace(/^mock_zalo_/, '') || '100001';
    profile = { id: `zalo_${mockId}`, name: `Chủ nhà Zalo ${mockId}` };
  } else {
    if (!opts.appSecret) {
      throw new AuthError(
        503,
        'ZALO_NOT_CONFIGURED',
        'Đăng nhập Zalo chưa được cấu hình ở môi trường này.'
      );
    }
    profile = await exchangeZaloCodeForProfile({
      code: opts.code,
      codeVerifier: saved.code_verifier,
      appId: opts.appId,
      appSecret: opts.appSecret,
      relayUrl: opts.relayUrl,
      relaySecret: opts.relaySecret,
      fetchImpl: opts.fetchImpl,
    });
  }

  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);

  if (saved.intent === 'link') {
    const current = opts.currentUser;
    if (!current) {
      throw new AuthError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập trước khi liên kết Zalo.');
    }

    const existingZalo = await db
      .select()
      .from(users)
      .where(and(eq(users.zalo_id, profile.id), isNull(users.deleted_at)))
      .get();

    if (existingZalo && existingZalo.id !== current.id) {
      throw new AuthError(
        409,
        'ZALO_ALREADY_LINKED',
        'Tài khoản Zalo này đã được liên kết với một tài khoản khác.'
      );
    }

    await db
      .update(users)
      .set({
        zalo_id: profile.id,
        display_name: current.display_name ?? profile.name,
        updated_at: now,
      })
      .where(eq(users.id, current.id));

    const ipHash = opts.ip ? (await sha256Hex(opts.ip)).slice(0, 32) : null;
    await db.insert(auditLog).values({
      id: `aud_${newId()}`,
      actor_user_id: current.id,
      actor_ip_hash: ipHash,
      action: 'user.link_zalo',
      entity: 'user',
      entity_id: current.id,
      diff_json: JSON.stringify({ zalo_id: profile.id }),
      at: now,
      created_at: now,
      updated_at: now,
    });

    return { redirectTo: '/tai-khoan?zalo=linked' };
  }

  // intent === 'login'
  const existing = await db
    .select()
    .from(users)
    .where(and(eq(users.zalo_id, profile.id), isNull(users.deleted_at)))
    .get();

  let userId: string;
  if (existing) {
    if (existing.status !== 'active') {
      throw new AuthError(403, 'ACCOUNT_DISABLED', 'Tài khoản này đã bị tạm khóa.');
    }
    userId = existing.id;
    // Admin role comes ONLY from ADMIN_PHONES on the linked verified phone, never from Zalo alone
    const isAdmin =
      Boolean(existing.phone_verified_at) &&
      isAdminPhone(existing.phone_e164, opts.adminPhonesEnv, opts.hotlineEnv);
    const nextRole: 'landlord' | 'admin' = isAdmin ? 'admin' : 'landlord';
    await db
      .update(users)
      .set({
        role: nextRole,
        last_login_at: now,
        updated_at: now,
      })
      .where(eq(users.id, existing.id));
  } else {
    userId = `usr_${newId()}`;
    await db.insert(users).values({
      id: userId,
      phone_e164: null,
      phone_verified_at: null,
      display_name: profile.name,
      role: 'landlord',
      status: 'active',
      firebase_uid: null,
      zalo_id: profile.id,
      last_login_at: now,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    });
  }

  const sessionToken = await createSession(db, userId, {
    ip: opts.ip,
    ua: opts.ua,
    nowSec: now,
  });

  return { redirectTo: saved.return_to || '/tai-khoan', sessionToken };
}

export function requireRole(
  ...allowedRoles: Array<'landlord' | 'admin'>
): MiddlewareHandler<{ Bindings: Env; Variables: { user?: SessionUser } }> {
  return async (c, next) => {
    const db = (await import('@/db')).createDb(c.env.DB);
    const user = await getSessionUser(db, c.req.header('cookie'));
    if (!user) {
      return c.json(
        { error: { code: 'UNAUTHORIZED', message_vi: 'Vui lòng đăng nhập để tiếp tục.' } },
        401
      );
    }

    // Explicitly deny reserved 'staff' role in P1
    if (user.role === 'staff' || !allowedRoles.includes(user.role)) {
      return c.json(
        { error: { code: 'FORBIDDEN', message_vi: 'Bạn không có quyền thực hiện thao tác này.' } },
        403
      );
    }

    c.set('user', user);
    await next();
    return;
  };
}

export function verifyCsrfOrigin(): MiddlewareHandler<{
  Bindings: Env;
  Variables: { user?: SessionUser };
}> {
  return async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const origin = c.req.header('origin');
      if (origin) {
        const reqOrigin = new URL(c.req.url).origin;
        if (origin !== reqOrigin) {
          return c.json(
            { error: { code: 'CSRF_FORBIDDEN', message_vi: 'Yêu cầu không hợp lệ (Origin).' } },
            403
          );
        }
      }
    }
    await next();
    return;
  };
}
