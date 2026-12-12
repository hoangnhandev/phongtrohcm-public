/**
 * Fire-and-forget notification to Nhân when a listing is submitted for review.
 * Env-gated: Telegram (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID) and/or email via
 * the Resend HTTP API (RESEND_API_KEY + NOTIFY_EMAIL_TO + NOTIFY_EMAIL_FROM).
 * If none are configured this is a no-op. Never throws; 3s timeout per channel.
 * Configure via `wrangler secret put` — never in wrangler.toml.
 */
import { and, eq, isNull, ne } from 'drizzle-orm';
import { maskVnPhoneForDisplay } from '@/lib/booking';
import { formatPriceTrieu } from '@/db/public-listings';
import type { Database } from '@/db';
import { listings, users, wards, areas } from '@/db/schema';

export interface NotifyEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  RESEND_API_KEY?: string;
  NOTIFY_EMAIL_TO?: string;
  NOTIFY_EMAIL_FROM?: string;
}

const NOTIFY_FETCH_TIMEOUT_MS = 3000;

export function buildSubmittedMessage(input: {
  publicId: string;
  title: string;
  priceMonth: number;
  wardName: string | null;
  areaName: string | null;
  phoneMasked: string;
  hasOtherListings: boolean;
  origin: string;
}): string {
  const place = [input.wardName, input.areaName].filter(Boolean).join(', ');
  return [
    `Tin mới chờ duyệt #${input.publicId}: ${input.title} · ${formatPriceTrieu(input.priceMonth)} · ${place}`,
    `người đăng ${input.phoneMasked} (${input.hasOtherListings ? 'đã có tin' : 'mới'})`,
    `→ ${input.origin}/admin/duyet`,
  ].join(' · ');
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch
): Promise<void> {
  const res = await fetchImpl(url, {
    ...init,
    signal: AbortSignal.timeout(NOTIFY_FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`notify channel returned ${res.status}`);
  }
}

async function sendTelegram(
  env: NotifyEnv,
  text: string,
  fetchImpl: typeof fetch
): Promise<void> {
  await fetchWithTimeout(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text }),
    },
    fetchImpl
  );
}

async function sendEmail(
  env: NotifyEnv,
  text: string,
  fetchImpl: typeof fetch
): Promise<void> {
  await fetchWithTimeout(
    'https://api.resend.com/emails',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: env.NOTIFY_EMAIL_FROM,
        to: [env.NOTIFY_EMAIL_TO],
        subject: 'Tin mới chờ duyệt trên phongtrohcm.com',
        text,
      }),
    },
    fetchImpl
  );
}

/**
 * Collect listing context and send notifications. Fire-and-forget: run inside
 * `executionCtx.waitUntil(...)` from the submit route. Never throws.
 */
export async function notifyListingSubmitted(params: {
  db: Database;
  listingId: string;
  origin: string;
  env: NotifyEnv;
  fetchImpl?: typeof fetch;
  log?: (level: 'debug' | 'warn', msg: string) => void;
}): Promise<void> {
  const { db, listingId, origin, env } = params;
  const fetchImpl = params.fetchImpl ?? fetch;
  const log = params.log ?? (() => {});

  const telegramConfigured = Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);
  const emailConfigured = Boolean(env.RESEND_API_KEY && env.NOTIFY_EMAIL_TO && env.NOTIFY_EMAIL_FROM);
  if (!telegramConfigured && !emailConfigured) {
    log('debug', 'notify: no channel configured, skipping');
    return;
  }

  try {
    const [row] = await db
      .select({
        public_id: listings.public_id,
        title: listings.title,
        price_month: listings.price_month,
        ward_name: wards.name,
        area_name: areas.name,
        landlord_id: listings.landlord_id,
      })
      .from(listings)
      .innerJoin(wards, eq(listings.ward_id, wards.id))
      .innerJoin(areas, eq(listings.area_id, areas.id))
      .where(eq(listings.id, listingId))
      .limit(1);
    if (!row) return;

    let phoneMasked = '—';
    let hasOtherListings = false;
    if (row.landlord_id) {
      const [userRow] = await db
        .select({ phone_e164: users.phone_e164 })
        .from(users)
        .where(eq(users.id, row.landlord_id))
        .limit(1);
      if (userRow?.phone_e164) {
        phoneMasked = maskVnPhoneForDisplay(userRow.phone_e164);
        const cnt = await db
          .select({ id: listings.id })
          .from(listings)
          .where(
            and(
              eq(listings.landlord_id, row.landlord_id),
              ne(listings.id, listingId),
              isNull(listings.deleted_at)
            )
          )
          .limit(1);
        hasOtherListings = cnt.length > 0;
      }
    }

    const text = buildSubmittedMessage({
      publicId: row.public_id,
      title: row.title,
      priceMonth: row.price_month,
      wardName: row.ward_name,
      areaName: row.area_name,
      phoneMasked,
      hasOtherListings,
      origin,
    });

    const jobs: Promise<void>[] = [];
    if (telegramConfigured) jobs.push(sendTelegram(env, text, fetchImpl));
    if (emailConfigured) jobs.push(sendEmail(env, text, fetchImpl));
    const settled = await Promise.allSettled(jobs);
    for (const [i, r] of settled.entries()) {
      if (r.status === 'rejected') log('warn', `notify channel ${i} failed: ${String(r.reason)}`);
    }
  } catch (err) {
    log('warn', `notifyListingSubmitted failed: ${String(err)}`);
  }
}
