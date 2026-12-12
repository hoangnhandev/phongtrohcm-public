import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { createDb } from '@/db';
import { submitListingIndexNowById } from '@/db/indexnow';
import { AccountError, getAccountSummary, updateAccountProfile } from './account';
import { listings, reports, users } from '@/db/schema';
import type { Env } from '@/env';
import {
  normalizeVnPhoneToE164,
  updateMeSchema,
  ZALO_OAUTH_COOKIE_NAME,
} from '@/lib/auth';
import { newId } from '@/lib/id';
import { sanitizeReturnTo } from '@/lib/return-to';
import {
  AuthError,
  buildClearSessionCookie,
  buildSessionCookie,
  buildZaloStartRedirect,
  createEmulatorOtpSession,
  deleteSession,
  getSessionUser,
  handleAuthSession,
  handleOtpPrecheck,
  handleZaloCallback,
  isZaloRelayAvailable,
  parseCookieValue,
  requireRole,
  verifyCsrfOrigin,
  verifyEmulatorOtpCode,
  type SessionUser,
} from '@/server/auth';
import {
  AdminOpsError,
  getAdminCrosspostData,
  getAdminReports,
  getAdminSettings,
  getAdminWeeklyStats,
  handleAdminReport,
  restoreAdminHiddenListing,
  logAdminCrosspost,
  updateAdminSettings,
} from '@/server/admin-ops';
import { BookingError, createBookingLead } from '@/server/booking';
import { createConsignLead } from '@/server/consign';
import {
  addAdminLeadNote,
  createAdminManualLead,
  CrmError,
  getAdminCrmBoard,
  getAdminLeadDetail,
  updateAdminLeadStage,
  updateAdminViewing,
} from '@/server/crm';
import { EventError, recordTrackingEvents } from '@/server/events';
import { lookupListingsByIds } from '@/server/favorites-lookup';
import {
  parseSearchParams,
  searchListings,
  SearchValidationError,
} from '@/server/listings-search';
import { createDraftSchema, patchDraftSchema } from '@/lib/post-form';
import {
  registerPhotoSchema,
  reorderPhotosSchema,
  signUploadSchema,
  updatePhotoSchema,
} from '@/lib/photo-pipeline';
import { searchAddresses } from '@/server/geo-address';
import { submitListingDraft } from '@/server/listing-submit';
import { notifyListingSubmitted } from '@/server/notify';
import { triggerReviewWebhookForListing } from '@/server/review-webhook';
import {
  applyPartnerBulkAction,
  buildAllPartnersMonthlyCsv,
  buildPartnerReportCsv,
  createAdminPartner,
  getAdminPartnerDetail,
  getAdminPartnerReport,
  getPublicPartnerPayload,
  listAdminPartners,
  PartnerError,
  updateAdminPartner,
} from '@/server/partners';
import {
  applyAdminListingDecision,
  executeAdminListingDecision,
  checkReportAutoHide,
  getAdminModerationQueue,
  ModerationError,
  type QueueTab,
} from '@/server/moderation';
import {
  listUserVerifications,
} from '@/server/verifications';
import {
  AdminVerificationError,
  getAdminLandlordDetail,
  getAdminVerificationDetail,
  listAdminLandlords,
  recordAdminSiteVisit,
  reviewAdminVerification,
  serveSignedVerificationFile,
  toggleAdminListingManaged,
  updateAdminLandlordStatus,
} from '@/server/verifications-admin';
import {
  createUploadTokens,
  deleteListingPhoto,
  handleR2Upload,
  listListingPhotos,
  PhotoError,
  registerListingPhoto,
  reorderListingPhotos,
  resolveUploadSigningSecret,
  updateListingPhoto,
} from '@/server/photos';
import {
  createListingDraft,
  DraftError,
  getDraftById,
  updateDraftStep1,
  updateDraftStep2,
  updateDraftStep3,
} from '@/server/post-drafts';
import { availabilityBodySchema } from '@/lib/my-listings';
import {
  confirmListingAvailability,
  listLandlordLeads,
  listLandlordListings,
  MyListingsError,
  toggleListingAvailability,
} from '@/server/my-listings';

const VALID_REPORT_REASONS = ['scam', 'wrong_price', 'rented', 'fake_photos', 'other'] as const;
type ReportReason = (typeof VALID_REPORT_REASONS)[number];

export type AppVariables = {
  user?: SessionUser;
};

export const apiApp = new Hono<{ Bindings: Env; Variables: AppVariables }>().basePath('/api/v1');

apiApp.use('*', verifyCsrfOrigin());

apiApp.get('/health', (c) => {
  return c.json({
    ok: true,
    service: 'phongtrohcm-api',
    env: c.env?.APP_ENV ?? 'local',
    timestamp: new Date().toISOString(),
  });
});

apiApp.get('/listings', async (c) => {
  try {
    const params = parseSearchParams(c.req.query());
    const db = createDb(c.env.DB);
    const result = await searchListings(db, params, { appEnv: c.env?.APP_ENV });
    return c.json(result, 200);
  } catch (err) {
    if (err instanceof SearchValidationError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, 400);
    }
    throw err;
  }
});

apiApp.get('/listings/by-ids', async (c) => {
  const raw = c.req.query('ids') ?? '';
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const db = createDb(c.env.DB);
  const items = await lookupListingsByIds(db, ids, { appEnv: c.env?.APP_ENV });
  return c.json({ items }, 200);
});

apiApp.post('/leads/booking', async (c) => {
  try {
    const body = await c.req.json();
    const db = createDb(c.env.DB);
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const result = await createBookingLead(db, body, {
      ip: ipRaw || 'local',
      appEnv: c.env?.APP_ENV,
      hotline: c.env?.HOTLINE,
      turnstileSecretKey: c.env?.TURNSTILE_SECRET_KEY,
    });
    return c.json(result, 201);
  } catch (err) {
    if (err instanceof BookingError) {
      if (err.retryAfterSec) {
        c.header('Retry-After', String(err.retryAfterSec));
      }
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi } },
        err.status as 400 | 404 | 429
      );
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/leads/consign', async (c) => {
  try {
    const body = await c.req.json();
    const db = createDb(c.env.DB);
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const result = await createConsignLead(db, body, {
      ip: ipRaw || 'local',
      appEnv: c.env?.APP_ENV,
      hotline: c.env?.HOTLINE,
      turnstileSecretKey: c.env?.TURNSTILE_SECRET_KEY,
    });
    return c.json(result, 201);
  } catch (err) {
    if (err instanceof BookingError) {
      if (err.retryAfterSec) {
        c.header('Retry-After', String(err.retryAfterSec));
      }
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi } },
        err.status as 400 | 404 | 429
      );
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/events', async (c) => {
  try {
    const rawText = await c.req.text();
    const body = JSON.parse(rawText) as unknown;
    const db = createDb(c.env.DB);

    const cookieHeader = c.req.header('cookie') ?? '';
    const vidMatch = cookieHeader.match(/(?:^|;\s*)pthcm_vid=([A-Za-z0-9_-]{6,48})/);
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const visitorKey = vidMatch?.[1] ? `vid:${vidMatch[1]}` : `ip:${ipRaw || 'local'}`;

    const result = await recordTrackingEvents(db, body, { visitorKey });
    return c.json(result, 200);
  } catch (err) {
    if (err instanceof EventError) {
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi } },
        err.status as 400 | 404
      );
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/reports', async (c) => {
  try {
    const body = (await c.req.json()) as {
      listing_id?: string;
      reason?: string;
      detail?: string;
      reporter_phone?: string;
    };
    const listingId = typeof body.listing_id === 'string' ? body.listing_id.trim() : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const detail = typeof body.detail === 'string' ? body.detail.trim().slice(0, 500) : null;
    const reporterPhone =
      typeof body.reporter_phone === 'string' && body.reporter_phone.trim()
        ? body.reporter_phone.trim().slice(0, 20)
        : null;

    if (!listingId || !VALID_REPORT_REASONS.includes(reason as ReportReason)) {
      return c.json(
        { error: { code: 'INVALID_REPORT', message_vi: 'Vui lòng chọn lý do báo cáo hợp lệ.' } },
        400
      );
    }

    const db = createDb(c.env.DB);
    const exists = await db
      .select({ id: listings.id })
      .from(listings)
      .where(eq(listings.id, listingId))
      .get();

    if (!exists) {
      return c.json(
        { error: { code: 'NOT_FOUND', message_vi: 'Không tìm thấy tin đăng.' } },
        404
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const id = `rpt_${newId()}`;
    const ipRaw = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? 'local';
    const ipHash = ipRaw.slice(0, 64);

    await db.insert(reports).values({
      id,
      listing_id: listingId,
      reason: reason as ReportReason,
      detail,
      reporter_phone: reporterPhone,
      ip_hash: ipHash,
      status: 'open',
      created_at: now,
      updated_at: now,
    });

    let autoHidden = false;
    if (reason === 'scam') {
      const check = await checkReportAutoHide(db, listingId);
      if (check.autoHidden) {
        await submitListingIndexNowById(db, listingId, { env: c.env, ctx: c.executionCtx });
      }
      autoHidden = check.autoHidden;
    }

    return c.json({ ok: true, id, auto_hidden: autoHidden }, 201);
  } catch {
    return c.json(
      { error: { code: 'BAD_REQUEST', message_vi: 'Không thể gửi báo cáo lúc này.' } },
      400
    );
  }
});

// ---------------------------------------------------------------------------
// Auth: Firebase Phone OTP + Zalo OAuth v4 PKCE + Session + /me (T15)
// ---------------------------------------------------------------------------

apiApp.post('/auth/otp/precheck', async (c) => {
  try {
    const body = await c.req.json();
    const db = createDb(c.env.DB);
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const result = await handleOtpPrecheck(db, body, {
      ip: ipRaw || 'local',
      appEnv: c.env?.APP_ENV,
      turnstileSecretKey: c.env?.TURNSTILE_SECRET_KEY,
    });
    return c.json(result, 200);
  } catch (err) {
    if (err instanceof AuthError) {
      if (err.retryAfterSec) {
        c.header('Retry-After', String(err.retryAfterSec));
      }
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi } },
        err.status as 400 | 401 | 403 | 429
      );
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/auth/emulator/send', async (c) => {
  if (c.env?.APP_ENV === 'production') {
    return c.json({ error: { code: 'NOT_FOUND', message_vi: 'Không tìm thấy.' } }, 404);
  }
  try {
    const body = (await c.req.json()) as { phone?: string };
    const phoneE164 = normalizeVnPhoneToE164(typeof body.phone === 'string' ? body.phone : '');
    if (!phoneE164) {
      return c.json(
        { error: { code: 'INVALID_PHONE', message_vi: 'Số điện thoại không hợp lệ.' } },
        400
      );
    }
    const result = await createEmulatorOtpSession(phoneE164, {
      emulatorSecret: c.env?.AUTH_EMULATOR_SECRET,
    });
    return c.json(result, 200);
  } catch {
    return c.json(
      { error: { code: 'BAD_REQUEST', message_vi: 'Không thể gửi mã giả lập.' } },
      400
    );
  }
});

apiApp.post('/auth/emulator/verify', async (c) => {
  if (c.env?.APP_ENV === 'production') {
    return c.json({ error: { code: 'NOT_FOUND', message_vi: 'Không tìm thấy.' } }, 404);
  }
  try {
    const body = (await c.req.json()) as { sessionInfo?: string; code?: string };
    if (typeof body.sessionInfo !== 'string' || typeof body.code !== 'string') {
      return c.json(
        { error: { code: 'BAD_REQUEST', message_vi: 'Vui lòng nhập đủ 6 chữ số.' } },
        400
      );
    }
    const result = await verifyEmulatorOtpCode(body.sessionInfo, body.code, {
      projectId: c.env?.FIREBASE_PROJECT_ID,
      emulatorSecret: c.env?.AUTH_EMULATOR_SECRET,
    });
    return c.json(result, 200);
  } catch (err) {
    if (err instanceof AuthError) {
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi } },
        err.status as 400 | 401
      );
    }
    return c.json(
      { error: { code: 'BAD_REQUEST', message_vi: 'Không thể xác minh mã.' } },
      400
    );
  }
});

apiApp.post('/auth/session', async (c) => {
  try {
    const body = await c.req.json();
    const db = createDb(c.env.DB);
    const currentUser = await getSessionUser(db, c.req.header('cookie'));
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const result = await handleAuthSession(db, body, {
      appEnv: c.env?.APP_ENV,
      projectId: c.env?.FIREBASE_PROJECT_ID,
      emulatorSecret: c.env?.AUTH_EMULATOR_SECRET,
      adminPhonesEnv: c.env?.ADMIN_PHONES,
      hotlineEnv: c.env?.HOTLINE,
      ip: ipRaw || 'local',
      ua: c.req.header('user-agent'),
      currentUser,
    });

    if (result.status === 'merge_required') {
      return c.json(result, 200);
    }

    const isSecure = new URL(c.req.url).protocol === 'https:';
    c.header('Set-Cookie', buildSessionCookie(result.sessionToken, isSecure));
    return c.json({ ok: true, status: 'authenticated', user: result.user }, 200);
  } catch (err) {
    if (err instanceof AuthError) {
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi } },
        err.status as 400 | 401 | 403
      );
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/auth/logout', async (c) => {
  const db = createDb(c.env.DB);
  await deleteSession(db, c.req.header('cookie'));
  const isSecure = new URL(c.req.url).protocol === 'https:';
  c.header('Set-Cookie', buildClearSessionCookie(isSecure));
  return c.json({ ok: true }, 200);
});

function isBrowserNavigation(acceptHeader?: string): boolean {
  const accept = (acceptHeader ?? '').toLowerCase();
  return accept.includes('text/html') || !accept.includes('application/json');
}

function mapZaloErrorToQueryCode(code?: string): string {
  switch (code) {
    case 'ZALO_CODE_INVALID':
      return 'zalo_code_invalid';
    case 'ZALO_STATE_MISSING':
    case 'ZALO_STATE_INVALID':
    case 'ZALO_STATE_MISMATCH':
      return 'zalo_state_invalid';
    case 'ZALO_UPSTREAM':
    case 'ZALO_TOKEN_ERROR':
    case 'ZALO_PROFILE_ERROR':
    case 'ZALO_ID_MISSING':
    case 'ZALO_NOT_CONFIGURED':
      return 'zalo_upstream';
    default:
      return 'zalo_error';
  }
}

function extractReturnToFromOauthCookie(cookieHeader?: string): string | null {
  const raw = parseCookieValue(cookieHeader, ZALO_OAUTH_COOKIE_NAME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { return_to?: unknown };
    if (typeof parsed.return_to === 'string' && parsed.return_to.trim()) {
      return sanitizeReturnTo(parsed.return_to);
    }
  } catch {
    return null;
  }
  return null;
}

function buildDangNhapErrorRedirect(errorCode: string, returnTo?: string | null): string {
  const params = new URLSearchParams({ error: errorCode });
  if (returnTo) {
    params.set('return_to', returnTo);
  }
  return `/dang-nhap?${params.toString()}`;
}

apiApp.get('/auth/zalo/start', async (c) => {
  const rawReturnTo = c.req.query('return_to');
  const safeReturnTo = rawReturnTo ? sanitizeReturnTo(rawReturnTo) : null;
  try {
    const reqUrl = new URL(c.req.url);
    const intent = c.req.query('intent') === 'link' ? 'link' : 'login';
    const returnTo = rawReturnTo ?? '/tai-khoan';
    const isSecure = reqUrl.protocol === 'https:';

    if (intent === 'link') {
      const db = createDb(c.env.DB);
      const user = await getSessionUser(db, c.req.header('cookie'));
      if (!user) {
        return c.redirect('/chu-nha', 302);
      }
    }

    const relayAvailable = await isZaloRelayAvailable({
      relayUrl: c.env?.ZALO_RELAY_URL,
      relaySecret: c.env?.ZALO_RELAY_SECRET,
      appEnv: c.env?.APP_ENV,
    });
    if (!relayAvailable) {
      if (isBrowserNavigation(c.req.header('accept'))) {
        return c.redirect(buildDangNhapErrorRedirect('zalo_upstream', safeReturnTo), 302);
      }
      return c.json(
        { error: { code: 'ZALO_UPSTREAM', message_vi: 'Zalo đang bận, vui lòng thử lại sau ít phút.' } },
        503
      );
    }

    const callbackUrl = `${reqUrl.origin}/api/v1/auth/zalo/callback`;
    const { redirectUrl, setCookie } = await buildZaloStartRedirect({
      appId: c.env?.ZALO_APP_ID ?? '',
      callbackUrl,
      intent,
      returnTo,
      featureFlag: c.env?.FEATURE_ZALO_LOGIN,
      isSecure,
    });

    c.header('Set-Cookie', setCookie);

    // Non-production mock path when ZALO_APP_SECRET is not configured
    const mockId = c.req.query('mock');
    if (c.env?.APP_ENV !== 'production' && !c.env?.ZALO_APP_SECRET && mockId) {
      const parsedRedirect = new URL(redirectUrl);
      const state = parsedRedirect.searchParams.get('state') ?? '';
      return c.redirect(
        `${callbackUrl}?code=${encodeURIComponent(`mock_zalo_${mockId}`)}&state=${encodeURIComponent(state)}`,
        302
      );
    }

    return c.redirect(redirectUrl, 302);
  } catch (err) {
    if (isBrowserNavigation(c.req.header('accept'))) {
      const code = err instanceof AuthError ? mapZaloErrorToQueryCode(err.code) : 'zalo_error';
      return c.redirect(buildDangNhapErrorRedirect(code, safeReturnTo), 302);
    }
    if (err instanceof AuthError) {
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi } },
        err.status as 400 | 404
      );
    }
    throw err;
  }
});

apiApp.get('/auth/zalo/callback', async (c) => {
  const reqUrl = new URL(c.req.url);
  const isSecure = reqUrl.protocol === 'https:';
  const cookieHeader = c.req.header('cookie');
  const clearOauthCookie = [
    `${ZALO_OAUTH_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
    ...(isSecure ? ['Secure'] : []),
  ].join('; ');

  try {
    const code = c.req.query('code') ?? '';
    const state = c.req.query('state') ?? '';
    if (!code || !state) {
      const savedReturnTo = extractReturnToFromOauthCookie(cookieHeader);
      c.header('Set-Cookie', clearOauthCookie);
      if (isBrowserNavigation(c.req.header('accept'))) {
        return c.redirect(buildDangNhapErrorRedirect('zalo_cancelled', savedReturnTo), 302);
      }
      return c.json(
        { error: { code: 'ZALO_CANCELLED', message_vi: 'Bạn đã huỷ đăng nhập Zalo.' } },
        400
      );
    }

    const db = createDb(c.env.DB);
    const currentUser = await getSessionUser(db, cookieHeader);
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';

    const result = await handleZaloCallback(db, {
      code,
      state,
      cookieHeader,
      appId: c.env?.ZALO_APP_ID ?? '',
      appSecret: c.env?.ZALO_APP_SECRET,
      relayUrl: c.env?.ZALO_RELAY_URL,
      relaySecret: c.env?.ZALO_RELAY_SECRET,
      appEnv: c.env?.APP_ENV,
      adminPhonesEnv: c.env?.ADMIN_PHONES,
      hotlineEnv: c.env?.HOTLINE,
      ip: ipRaw || 'local',
      ua: c.req.header('user-agent'),
      currentUser,
    });

    c.header('Set-Cookie', clearOauthCookie, { append: true });
    if (result.sessionToken) {
      c.header('Set-Cookie', buildSessionCookie(result.sessionToken, isSecure), { append: true });
    }
    return c.redirect(result.redirectTo, 302);
  } catch (err) {
    const savedReturnTo = extractReturnToFromOauthCookie(cookieHeader);
    c.header('Set-Cookie', clearOauthCookie);
    if (isBrowserNavigation(c.req.header('accept'))) {
      const code = err instanceof AuthError ? mapZaloErrorToQueryCode(err.code) : 'zalo_error';
      return c.redirect(buildDangNhapErrorRedirect(code, savedReturnTo), 302);
    }
    if (err instanceof AuthError) {
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi } },
        err.status as 400 | 401 | 403 | 409 | 502 | 503
      );
    }
    throw err;
  }
});

// Public session probe: 200 {user:null} for anonymous so client callers
// avoid a noisy 401. Does not expose sensitive fields.
apiApp.get('/session', async (c) => {
  const db = createDb(c.env.DB);
  const user = await getSessionUser(db, c.req.header('cookie') ?? undefined);
  if (!user) {
    return c.json({ authenticated: false, user: null }, 200);
  }
  return c.json(
    {
      authenticated: true,
      user: {
        id: user.id,
        display_name: user.display_name,
        role: user.role,
        has_verified_phone: Boolean(user.phone_verified_at && user.phone_e164),
      },
    },
    200
  );
});

apiApp.get('/me', requireRole('landlord', 'admin'), (c) => {
  const user = c.get('user')!;
  return c.json(
    {
      user: {
        id: user.id,
        phone_e164: user.phone_e164,
        phone_verified_at: user.phone_verified_at,
        display_name: user.display_name,
        role: user.role,
        zalo_id: user.zalo_id,
        has_verified_phone: Boolean(user.phone_verified_at && user.phone_e164),
      },
    },
    200
  );
});

apiApp.patch('/me', requireRole('landlord', 'admin'), async (c) => {
  try {
    const body = await c.req.json();
    const parsed = updateMeSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message_vi: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.',
          },
        },
        400
      );
    }

    const user = c.get('user')!;
    const db = createDb(c.env.DB);
    const now = Math.floor(Date.now() / 1000);
    const nextName =
      parsed.data.display_name !== undefined ? parsed.data.display_name : user.display_name;

    await db
      .update(users)
      .set({
        display_name: nextName,
        updated_at: now,
      })
      .where(eq(users.id, user.id));

    return c.json(
      {
        ok: true,
        user: {
          id: user.id,
          phone_e164: user.phone_e164,
          phone_verified_at: user.phone_verified_at,
          display_name: nextName,
          role: user.role,
          zalo_id: user.zalo_id,
          has_verified_phone: Boolean(user.phone_verified_at && user.phone_e164),
        },
      },
      200
    );
  } catch {
    return c.json(
      { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
      400
    );
  }
});

apiApp.get('/landlord/listings', requireRole('landlord', 'admin'), async (c) => {
  const user = c.get('user')!;
  const db = createDb(c.env.DB);
  const result = await listLandlordListings(db, user);
  return c.json({ ok: true, ...result }, 200);
});

apiApp.post('/landlord/listings/:id/availability', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await c.req.json();
    const parsed = availabilityBodySchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message_vi: 'Trạng thái còn trống không hợp lệ.' } },
        400
      );
    }
    const db = createDb(c.env.DB);
    const result = await toggleListingAvailability(db, id, user, parsed.data.available);
    await submitListingIndexNowById(db, id, { env: c.env, ctx: c.executionCtx });
    return c.json({ ok: true, listing: result }, 200);
  } catch (err) {
    if (err instanceof MyListingsError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/landlord/listings/:id/confirm', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const db = createDb(c.env.DB);
    const result = await confirmListingAvailability(db, id, user);
    await submitListingIndexNowById(db, id, { env: c.env, ctx: c.executionCtx });
    return c.json({ ok: true, listing: result }, 200);
  } catch (err) {
    if (err instanceof MyListingsError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.get('/landlord/leads', requireRole('landlord', 'admin'), async (c) => {
  const user = c.get('user')!;
  const db = createDb(c.env.DB);
  const items = await listLandlordLeads(db, user);
  return c.json({ ok: true, items }, 200);
});

apiApp.post('/landlord/listings', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const raw = await c.req.json().catch(() => ({}));
    const parsed = createDraftSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message_vi: 'Dữ liệu khởi tạo tin nháp không hợp lệ.' } },
        400
      );
    }
    const db = createDb(c.env.DB);
    const draft = await createListingDraft(db, user, { partnerId: parsed.data.partner_id });
    return c.json({ ok: true, draft }, 201);
  } catch (err) {
    if (err instanceof DraftError) {
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi, field_errors: err.field_errors } },
        err.status
      );
    }
    throw err;
  }
});

apiApp.get('/landlord/listings/:id', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const db = createDb(c.env.DB);
    const draft = await getDraftById(db, id, user);
    if (!draft) {
      return c.json({ error: { code: 'NOT_FOUND', message_vi: 'Không tìm thấy tin nháp.' } }, 404);
    }
    return c.json({ ok: true, draft }, 200);
  } catch (err) {
    if (err instanceof DraftError) {
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi } },
        err.status
      );
    }
    throw err;
  }
});

apiApp.get('/landlord/listings/:id/photos', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const db = createDb(c.env.DB);
    const draft = await getDraftById(db, id, user);
    if (!draft) {
      return c.json({ error: { code: 'NOT_FOUND', message_vi: 'Không tìm thấy tin nháp.' } }, 404);
    }
    const photos = await listListingPhotos(db, id);
    return c.json({ ok: true, photos }, 200);
  } catch (err) {
    if (err instanceof PhotoError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.get('/geo/address', requireRole('landlord', 'admin'), async (c) => {
  const q = c.req.query('q') ?? '';
  const db = createDb(c.env.DB);
  const result = await searchAddresses(db, q);
  return c.json(result, 200);
});

apiApp.patch('/landlord/listings/:id', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await c.req.json();
    const parsed = patchDraftSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message_vi: 'Dữ liệu cập nhật không hợp lệ.' } },
        400
      );
    }
    const db = createDb(c.env.DB);
    const result =
      parsed.data.step === 3
        ? await updateDraftStep3(db, id, user, parsed.data.data, {
            autosave: parsed.data.autosave,
          })
        : parsed.data.step === 2
          ? await updateDraftStep2(db, id, user, parsed.data.data, {
              autosave: parsed.data.autosave,
            })
          : await updateDraftStep1(db, id, user, parsed.data.data, {
              autosave: parsed.data.autosave,
            });
    return c.json({ ok: true, draft: result.draft, saved_at: result.saved_at }, 200);
  } catch (err) {
    if (err instanceof DraftError) {
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi, field_errors: err.field_errors } },
        err.status
      );
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/uploads/sign', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const body = await c.req.json();
    const parsed = signUploadSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message_vi: 'Thông tin yêu cầu tải ảnh không hợp lệ.' } },
        400
      );
    }
    const db = createDb(c.env.DB);
    const secret = resolveUploadSigningSecret(c.env?.AUTH_EMULATOR_SECRET);
    const result = await createUploadTokens(db, parsed.data.listing_id, user, {
      photo_id: parsed.data.photo_id,
      variants: parsed.data.variants,
      secret,
    });
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof PhotoError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.put('/uploads/:token', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const token = c.req.param('token');
    const contentType = c.req.header('content-type') ?? '';
    const rawBuf = await c.req.arrayBuffer();
    const bodyBytes = new Uint8Array(rawBuf);
    const db = createDb(c.env.DB);
    const secret = resolveUploadSigningSecret(c.env?.AUTH_EMULATOR_SECRET);
    const result = await handleR2Upload(
      db,
      c.env?.MEDIA,
      token,
      user,
      contentType,
      bodyBytes,
      secret
    );
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof PhotoError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.post('/landlord/listings/:id/photos', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await c.req.json();
    const parsed = registerPhotoSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message_vi: 'Thông tin ảnh không hợp lệ.' } },
        400
      );
    }
    const db = createDb(c.env.DB);
    const result = await registerListingPhoto(db, id, user, parsed.data);
    return c.json({ ok: true, ...result }, 201);
  } catch (err) {
    if (err instanceof PhotoError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.patch('/landlord/listings/:id/photos', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await c.req.json();
    const parsed = reorderPhotosSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message_vi: 'Thứ tự ảnh không hợp lệ.' } },
        400
      );
    }
    const db = createDb(c.env.DB);
    const result = await reorderListingPhotos(db, id, user, parsed.data);
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof PhotoError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.patch('/landlord/listings/:id/photos/:pid', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const pid = c.req.param('pid');
    const body = await c.req.json();
    const parsed = updatePhotoSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message_vi: 'Thông tin cập nhật ảnh không hợp lệ.' } },
        400
      );
    }
    const db = createDb(c.env.DB);
    const result = await updateListingPhoto(db, id, pid, user, parsed.data);
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof PhotoError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.delete('/landlord/listings/:id/photos/:pid', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const pid = c.req.param('pid');
    const db = createDb(c.env.DB);
    const result = await deleteListingPhoto(db, id, pid, user, c.env?.MEDIA);
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof PhotoError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.post('/landlord/listings/:id/submit', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const id = c.req.param('id');
    let body: { committed?: boolean } = {};
    try {
      body = (await c.req.json()) as { committed?: boolean };
    } catch {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }

    const db = createDb(c.env.DB);
    const result = await submitListingDraft({
      db,
      listingId: id,
      user,
      committed: body.committed === true,
    });
    // Admin submissions are auto-approved: they go straight live and skip the
    // Telegram moderation ping (the admin is the one receiving it).
    if (user.role === 'admin') {
      const ipRaw =
        c.req.header('cf-connecting-ip') ??
        c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
        'local';
      const decision = await applyAdminListingDecision(db, {
        listingId: id,
        admin: user,
        decision: 'approve',
        actorIpHash: ipRaw.slice(0, 64),
      });
      await submitListingIndexNowById(db, id, { env: c.env, ctx: c.executionCtx });
      return c.json({ ok: true, ...result, decision }, 200);
    }
    // Fire-and-forget notification to Nhân; never blocks or fails the submit.
    const origin = new URL(c.req.url).origin;
    c.executionCtx.waitUntil(
      notifyListingSubmitted({
        db,
        listingId: id,
        origin,
        env: c.env,
      })
    );
    if (result.listing.status === 'pending') {
      c.executionCtx.waitUntil(
        triggerReviewWebhookForListing({
          db,
          listingId: id,
          origin,
          env: c.env,
        })
      );
    }
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof DraftError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status as 400);
    }
    throw err;
  }
});

apiApp.get('/landlord/verifications', requireRole('landlord', 'admin'), async (c) => {
  const user = c.get('user')!;
  const db = createDb(c.env.DB);
  const items = await listUserVerifications(db, user.id);
  return c.json({ verifications: items }, 200);
});

apiApp.post('/landlord/verifications', requireRole('landlord', 'admin'), async (c) => {
  return c.json(
    {
      error: {
        code: 'VERIFICATION_UPLOAD_REMOVED',
        message_vi: 'Tính năng tải giấy tờ xác minh đã được gỡ bỏ. Chỉ cần xác minh số điện thoại.',
      },
    },
    410
  );
});

apiApp.get('/account/profile', requireRole('landlord', 'admin'), async (c) => {
  const user = c.get('user')!;
  const db = createDb(c.env.DB);
  const summary = await getAccountSummary(db, user);
  return c.json({ ok: true, ...summary }, 200);
});

apiApp.patch('/account/profile', requireRole('landlord', 'admin'), async (c) => {
  try {
    const user = c.get('user')!;
    const body = await c.req.json();
    const db = createDb(c.env.DB);
    const profile = await updateAccountProfile(db, user, body);
    return c.json({ ok: true, profile }, 200);
  } catch (err) {
    if (err instanceof AccountError) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message_vi: err.message_vi } },
        err.status as 400
      );
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.get('/admin/ping', requireRole('admin'), (c) => {
  const user = c.get('user')!;
  return c.json({ ok: true, admin_id: user.id }, 200);
});

apiApp.get('/partners/:slug', async (c) => {
  const slug = c.req.param('slug');
  const db = createDb(c.env.DB);
  const payload = await getPublicPartnerPayload(db, slug, { appEnv: c.env?.APP_ENV });
  if (!payload) {
    return c.json(
      { error: { code: 'NOT_FOUND', message_vi: 'Không tìm thấy nhà trọ đối tác.' } },
      404
    );
  }
  return c.json(payload, 200);
});

apiApp.get('/admin/queue', requireRole('admin'), async (c) => {
  const tabParam = c.req.query('tab');
  const tab: QueueTab =
    tabParam === 'changes' || tabParam === 'handled' ? tabParam : 'pending';
  const filterParam = c.req.query('filter');
  const ownerFilter =
    filterParam === 'managed' || filterParam === 'self' ? filterParam : 'all';
  const partnerId = c.req.query('partner_id')?.trim() || undefined;

  const db = createDb(c.env.DB);
  const queue = await getAdminModerationQueue(db, { tab, ownerFilter, partnerId });
  return c.json({ ok: true, ...queue }, 200);
});

apiApp.get('/admin/partners', requireRole('admin'), async (c) => {
  const db = createDb(c.env.DB);
  const status = c.req.query('status') || undefined;
  const area = c.req.query('area') || undefined;
  const hasVacancy = c.req.query('has_vacancy') === '1' || c.req.query('has_vacancy') === 'true';
  const q = c.req.query('q') || undefined;

  const result = await listAdminPartners(db, { status, area, hasVacancy, q });
  return c.json({ ok: true, ...result }, 200);
});

apiApp.get('/admin/partners/report.csv', requireRole('admin'), async (c) => {
  const db = createDb(c.env.DB);
  const month = c.req.query('month') || undefined;
  const csv = await buildAllPartnersMonthlyCsv(db, month);
  const filename = `doi-tac-${month || new Date().toISOString().slice(0, 7)}.csv`;
  return new Response(`\uFEFF${csv}`, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
});

apiApp.post('/admin/partners', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const body = await c.req.json();
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const db = createDb(c.env.DB);
    const partner = await createAdminPartner(db, admin, body, ipRaw.slice(0, 64));
    return c.json({ ok: true, partner }, 201);
  } catch (err) {
    if (err instanceof PartnerError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.get('/admin/partners/:id', requireRole('admin'), async (c) => {
  try {
    const partnerId = c.req.param('id');
    const month = c.req.query('month') || undefined;
    const db = createDb(c.env.DB);
    const detail = await getAdminPartnerDetail(db, partnerId, month);
    return c.json({ ok: true, ...detail }, 200);
  } catch (err) {
    if (err instanceof PartnerError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.patch('/admin/partners/:id', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const partnerId = c.req.param('id');
    const body = await c.req.json();
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const db = createDb(c.env.DB);
    const partner = await updateAdminPartner(db, partnerId, admin, body, ipRaw.slice(0, 64));
    return c.json({ ok: true, partner }, 200);
  } catch (err) {
    if (err instanceof PartnerError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.get('/admin/partners/:id/report', requireRole('admin'), async (c) => {
  try {
    const partnerId = c.req.param('id');
    const month = c.req.query('month') || undefined;
    const format = c.req.query('format') || 'json';
    const db = createDb(c.env.DB);
    const report = await getAdminPartnerReport(db, partnerId, month);
    if (format === 'csv') {
      const csv = buildPartnerReportCsv(report);
      return new Response(`\uFEFF${csv}`, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="partner-${partnerId}-${report.month}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    return c.json({ ok: true, report }, 200);
  } catch (err) {
    if (err instanceof PartnerError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.post('/admin/partners/:id/bulk', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const partnerId = c.req.param('id');
    const body = await c.req.json();
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const db = createDb(c.env.DB);
    const result = await applyPartnerBulkAction(db, partnerId, admin, body, ipRaw.slice(0, 64));
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof PartnerError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/admin/listings/:id/decision', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const listingId = c.req.param('id');
    const body = (await c.req.json()) as {
      decision?: string;
      reason?: string;
      block_phone_30d?: boolean;
    };

    const decision = body.decision;
    if (decision !== 'approve' && decision !== 'reject' && decision !== 'request_changes') {
      return c.json(
        {
          error: {
            code: 'INVALID_DECISION',
            message_vi: 'Quyết định duyệt không hợp lệ (approve, reject, request_changes).',
          },
        },
        400
      );
    }

    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';

    const db = createDb(c.env.DB);
    const result = await executeAdminListingDecision(
      db,
      {
        listingId,
        admin,
        decision,
        reason: typeof body.reason === 'string' ? body.reason : undefined,
        blockPhone30d: Boolean(body.block_phone_30d),
        actorIpHash: ipRaw.slice(0, 64),
      },
      { env: c.env, ctx: c.executionCtx }
    );

    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof ModerationError) {
      return c.json(
        { error: { code: err.code, message_vi: err.message_vi } },
        err.status as 400 | 403 | 404
      );
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

// ---------------------------------------------------------------------------
// Admin: Verifications, Signed Private Docs, Landlords & Bans (T24)
// ---------------------------------------------------------------------------

apiApp.get('/admin/landlords', requireRole('admin'), async (c) => {
  const db = createDb(c.env.DB);
  const status = c.req.query('status') || undefined;
  const verified = c.req.query('verified') || undefined;
  const q = c.req.query('q') || undefined;
  const result = await listAdminLandlords(db, { status, verified, q });
  return c.json({ ok: true, ...result }, 200);
});

apiApp.get('/admin/landlords/:id', requireRole('admin'), async (c) => {
  try {
    const userId = c.req.param('id');
    const db = createDb(c.env.DB);
    const secret = resolveUploadSigningSecret(c.env?.AUTH_EMULATOR_SECRET);
    const detail = await getAdminLandlordDetail(db, userId, secret);
    return c.json({ ok: true, ...detail }, 200);
  } catch (err) {
    if (err instanceof AdminVerificationError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.post('/admin/landlords/:id/site-visit', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const userId = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as { note?: string };
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const db = createDb(c.env.DB);
    const verification = await recordAdminSiteVisit(db, {
      userId,
      admin,
      note: typeof body.note === 'string' ? body.note : undefined,
      actorIpHash: ipRaw.slice(0, 64),
    });
    return c.json({ ok: true, verification }, 201);
  } catch (err) {
    if (err instanceof AdminVerificationError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.post('/admin/landlords/:id/status', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const userId = c.req.param('id');
    const body = (await c.req.json()) as {
      status?: string;
      reason?: string;
      block_phone?: boolean;
      block_bank_account?: string;
      block_dhashes?: boolean;
    };
    if (body.status !== 'active' && body.status !== 'suspended' && body.status !== 'banned') {
      return c.json(
        {
          error: {
            code: 'INVALID_STATUS',
            message_vi: 'Trạng thái tài khoản không hợp lệ (active, suspended, banned).',
          },
        },
        400
      );
    }
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const db = createDb(c.env.DB);
    const result = await updateAdminLandlordStatus(db, {
      userId,
      admin,
      status: body.status,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
      blockPhone: body.block_phone,
      blockBankAccount:
        typeof body.block_bank_account === 'string' ? body.block_bank_account : undefined,
      blockDhashes: body.block_dhashes,
      actorIpHash: ipRaw.slice(0, 64),
    });
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof AdminVerificationError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.get('/admin/verifications/:id', requireRole('admin'), async (c) => {
  try {
    const id = c.req.param('id');
    const db = createDb(c.env.DB);
    const secret = resolveUploadSigningSecret(c.env?.AUTH_EMULATOR_SECRET);
    const result = await getAdminVerificationDetail(db, id, secret);
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof AdminVerificationError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.get('/admin/verifications/:id/file', requireRole('admin'), async (c) => {
  try {
    const id = c.req.param('id');
    const token = c.req.query('token') ?? '';
    const db = createDb(c.env.DB);
    const secret = resolveUploadSigningSecret(c.env?.AUTH_EMULATOR_SECRET);
    return await serveSignedVerificationFile({
      db,
      bucket: c.env?.MEDIA,
      verificationId: id,
      token,
      signingSecret: secret,
    });
  } catch (err) {
    if (err instanceof AdminVerificationError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.post('/admin/verifications/:id', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const id = c.req.param('id');
    const body = (await c.req.json()) as {
      status?: string;
      note?: string;
      account_name_matches?: boolean;
    };
    if (body.status !== 'approved' && body.status !== 'rejected') {
      return c.json(
        {
          error: {
            code: 'INVALID_STATUS',
            message_vi: 'Trạng thái duyệt giấy tờ không hợp lệ (approved, rejected).',
          },
        },
        400
      );
    }
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const db = createDb(c.env.DB);
    const result = await reviewAdminVerification(db, {
      verificationId: id,
      admin,
      status: body.status,
      note: typeof body.note === 'string' ? body.note : undefined,
      accountNameMatches:
        typeof body.account_name_matches === 'boolean' ? body.account_name_matches : undefined,
      actorIpHash: ipRaw.slice(0, 64),
    });
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof AdminVerificationError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/admin/listings/:id/managed', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const listingId = c.req.param('id');
    const body = (await c.req.json()) as { is_managed?: boolean };
    if (typeof body.is_managed !== 'boolean') {
      return c.json(
        {
          error: {
            code: 'INVALID_BODY',
            message_vi: 'Thiếu trạng thái is_managed (true/false).',
          },
        },
        400
      );
    }
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const db = createDb(c.env.DB);
    const result = await toggleAdminListingManaged(db, {
      listingId,
      admin,
      isManaged: body.is_managed,
      actorIpHash: ipRaw.slice(0, 64),
    });
    await submitListingIndexNowById(db, listingId, { env: c.env, ctx: c.executionCtx });
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof AdminVerificationError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

// ============================================================================
// Admin CRM (T25) — append-only crm_events (no update/delete endpoints)
// ============================================================================

apiApp.get('/admin/leads', requireRole('admin'), async (c) => {
  const db = createDb(c.env.DB);
  const q = c.req.query('q') ?? undefined;
  const periodParam = c.req.query('period');
  const period =
    periodParam === 'week' || periodParam === 'month' || periodParam === 'all'
      ? periodParam
      : 'all';
  const partnerId = c.req.query('partner_id') ?? undefined;
  const board = await getAdminCrmBoard(db, { q, period, partnerId });
  return c.json(board, 200);
});

apiApp.post('/admin/leads', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const body = (await c.req.json()) as {
      tenant_name?: string;
      tenant_phone?: string;
      listing_id?: string | null;
      partner_id?: string | null;
      stage?: string;
      message?: string | null;
    };
    const db = createDb(c.env.DB);
    const created = await createAdminManualLead(db, admin, {
      tenant_name: body.tenant_name ?? '',
      tenant_phone: body.tenant_phone ?? '',
      listing_id: body.listing_id,
      partner_id: body.partner_id,
      stage: body.stage,
      message: body.message,
    });
    return c.json({ ok: true, ...created }, 201);
  } catch (err) {
    if (err instanceof CrmError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.get('/admin/leads/:id', requireRole('admin'), async (c) => {
  try {
    const db = createDb(c.env.DB);
    const detail = await getAdminLeadDetail(db, c.req.param('id'));
    return c.json(detail, 200);
  } catch (err) {
    if (err instanceof CrmError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.post('/admin/leads/:id/stage', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const body = (await c.req.json()) as {
      stage?: string;
      lost_reason?: string | null;
      commission_amount?: number | null;
      note?: string | null;
    };
    const db = createDb(c.env.DB);
    const result = await updateAdminLeadStage(db, admin, c.req.param('id'), {
      stage: body.stage ?? '',
      lost_reason: body.lost_reason,
      commission_amount: body.commission_amount,
      note: body.note,
    });
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof CrmError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/admin/leads/:id/note', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const body = (await c.req.json()) as { note?: string; type?: 'note' | 'call' };
    const db = createDb(c.env.DB);
    const result = await addAdminLeadNote(db, admin, c.req.param('id'), {
      note: body.note ?? '',
      type: body.type,
    });
    return c.json({ ok: true, ...result }, 201);
  } catch (err) {
    if (err instanceof CrmError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/admin/viewings/:id', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const body = (await c.req.json()) as {
      status?: string;
      send_exact_location?: boolean;
      note?: string | null;
    };
    const db = createDb(c.env.DB);
    const result = await updateAdminViewing(db, admin, c.req.param('id'), {
      status: body.status,
      send_exact_location: body.send_exact_location,
      note: body.note,
    });
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof CrmError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

// ---------------------------------------------------------------------------
// T26: Cross-post templates, reports, settings, weekly stats
// ---------------------------------------------------------------------------

apiApp.get('/admin/crosspost/:listingId', requireRole('admin'), async (c) => {
  try {
    const db = createDb(c.env.DB);
    const listingId = c.req.param('listingId');
    const groupName = c.req.query('group') || undefined;
    const reqUrl = new URL(c.req.url);
    const baseUrl = `${reqUrl.protocol}//${reqUrl.host}`;
    const data = await getAdminCrosspostData(db, listingId, {
      baseUrl,
      groupName,
      hotline: c.env.HOTLINE,
    });
    return c.json({ ok: true, ...data }, 200);
  } catch (err) {
    if (err instanceof AdminOpsError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.post('/admin/crosspost/:listingId/log', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const db = createDb(c.env.DB);
    const body = await c.req.json();
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const entry = await logAdminCrosspost(db, c.req.param('listingId'), admin, body, ipRaw.slice(0, 64));
    return c.json({ ok: true, entry }, 201);
  } catch (err) {
    if (err instanceof AdminOpsError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.get('/admin/reports', requireRole('admin'), async (c) => {
  const db = createDb(c.env.DB);
  const status = c.req.query('status') || undefined;
  const partnerId = c.req.query('partner_id') || undefined;
  const items = await getAdminReports(db, { status, partnerId });
  return c.json({ ok: true, reports: items }, 200);
});

apiApp.post('/admin/reports', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const db = createDb(c.env.DB);
    const body = await c.req.json();
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const result = await handleAdminReport(db, admin, body, ipRaw.slice(0, 64));
    if (body && typeof body === 'object' && 'action' in body && body.action === 'hide_listing' && 'listingId' in body && typeof body.listingId === 'string') {
      await submitListingIndexNowById(db, body.listingId, { env: c.env, ctx: c.executionCtx });
    }
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof AdminOpsError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.post('/admin/listings/:id/restore', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const db = createDb(c.env.DB);
    const listingId = c.req.param('id');
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const result = await restoreAdminHiddenListing(db, listingId, admin, ipRaw.slice(0, 64));
    await submitListingIndexNowById(db, listingId, { env: c.env, ctx: c.executionCtx });
    return c.json({ ok: true, ...result }, 200);
  } catch (err) {
    if (err instanceof AdminOpsError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    throw err;
  }
});

apiApp.get('/admin/settings', requireRole('admin'), async (c) => {
  const db = createDb(c.env.DB);
  const data = await getAdminSettings(db);
  return c.json({ ok: true, settings: data }, 200);
});

apiApp.put('/admin/settings', requireRole('admin'), async (c) => {
  try {
    const admin = c.get('user')!;
    const db = createDb(c.env.DB);
    const body = await c.req.json();
    const ipRaw =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const updated = await updateAdminSettings(db, admin, body, ipRaw.slice(0, 64));
    return c.json({ ok: true, settings: updated }, 200);
  } catch (err) {
    if (err instanceof AdminOpsError) {
      return c.json({ error: { code: err.code, message_vi: err.message_vi } }, err.status);
    }
    if (err instanceof SyntaxError) {
      return c.json(
        { error: { code: 'BAD_JSON', message_vi: 'Dữ liệu gửi lên không hợp lệ.' } },
        400
      );
    }
    throw err;
  }
});

apiApp.get('/admin/stats', requireRole('admin'), async (c) => {
  const db = createDb(c.env.DB);
  const daysRaw = Number(c.req.query('days'));
  const month = c.req.query('month') || undefined;
  const stats = await getAdminWeeklyStats(db, {
    days: Number.isFinite(daysRaw) && daysRaw > 0 ? daysRaw : 7,
    month,
  });
  return c.json({ ok: true, stats }, 200);
});

apiApp.notFound((c) => {
  return c.json({ error: 'Not Found', path: c.req.path }, 404);
});

apiApp.onError((err, c) => {
  console.error('[API Error]', err);
  return c.json({ error: 'Internal Server Error' }, 500);
});
