import { eq } from 'drizzle-orm';
import type { Database } from '@/db';
import { areas, listings, wards } from '@/db/schema';
import type { Env } from '@/env';

export interface ReviewWebhookPayload {
  event: 'listing.pending';
  id: string;
  public_id?: string | null;
  title: string;
  district: string;
  ward?: string | null;
  price: number;
  owner_kind: string;
  submitted_at: string;
  admin_url: string;
  test?: boolean;
}

export interface ReviewWebhookRow {
  id: string;
  public_id?: string | null;
  title: string;
  district: string;
  ward?: string | null;
  price_month: number;
  owner_kind: string;
  submitted_at?: number | string | Date | null;
}

export interface SendReviewWebhookResult {
  sent: boolean;
  reason?: string;
  status?: number;
}

function toIsoUtc(value: number | string | Date | null | undefined): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value > 1_000_000_000_000 ? value : value * 1000;
    return new Date(ms).toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return new Date().toISOString();
}

export function buildReviewWebhookPayload(
  row: ReviewWebhookRow,
  origin: string,
  opts?: { test?: boolean }
): ReviewWebhookPayload {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const payload: ReviewWebhookPayload = {
    event: 'listing.pending',
    id: row.id,
    ...(row.public_id ? { public_id: row.public_id } : {}),
    title: row.title,
    district: row.district,
    ...(row.ward ? { ward: row.ward } : {}),
    price: Math.trunc(row.price_month),
    owner_kind: row.owner_kind,
    submitted_at: toIsoUtc(row.submitted_at),
    admin_url: `${cleanOrigin}/admin/duyet`,
  };
  if (opts?.test) {
    payload.test = true;
  }
  return payload;
}

export async function sendReviewWebhook(params: {
  env: Pick<Env, 'REVIEW_WEBHOOK_URL' | 'REVIEW_WEBHOOK_SECRET'>;
  payload: ReviewWebhookPayload;
  fetchImpl?: typeof fetch;
  log?: (msg: string) => void;
}): Promise<SendReviewWebhookResult> {
  const url = params.env.REVIEW_WEBHOOK_URL?.trim();
  const secret = params.env.REVIEW_WEBHOOK_SECRET?.trim();
  if (!url || !secret) {
    return { sent: false, reason: 'not_configured' };
  }

  const doFetch = params.fetchImpl ?? fetch;
  const warn = params.log ?? ((msg: string) => console.warn(msg));

  try {
    const res = await doFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify(params.payload),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      warn(`review-webhook: receiver returned HTTP ${res.status} for listing ${params.payload.id}`);
      return { sent: false, reason: 'http_error', status: res.status };
    }
    return { sent: true, status: res.status };
  } catch (err) {
    const errName = err instanceof Error ? err.name : 'Error';
    warn(`review-webhook: request failed (${errName}) for listing ${params.payload.id}`);
    return { sent: false, reason: 'fetch_error' };
  }
}

export async function triggerReviewWebhookForListing(params: {
  db: Database;
  listingId: string;
  origin: string;
  env: Pick<Env, 'REVIEW_WEBHOOK_URL' | 'REVIEW_WEBHOOK_SECRET'>;
  fetchImpl?: typeof fetch;
}): Promise<SendReviewWebhookResult> {
  const url = params.env.REVIEW_WEBHOOK_URL?.trim();
  const secret = params.env.REVIEW_WEBHOOK_SECRET?.trim();
  if (!url || !secret) {
    return { sent: false, reason: 'not_configured' };
  }

  const [row] = await params.db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      title: listings.title,
      price_month: listings.price_month,
      owner_kind: listings.owner_kind,
      submitted_at: listings.updated_at,
      area_name: areas.name,
      ward_name: wards.name,
    })
    .from(listings)
    .leftJoin(areas, eq(listings.area_id, areas.id))
    .leftJoin(wards, eq(listings.ward_id, wards.id))
    .where(eq(listings.id, params.listingId))
    .limit(1);

  if (!row) {
    return { sent: false, reason: 'not_found' };
  }

  const payload = buildReviewWebhookPayload(
    {
      id: row.id,
      public_id: row.public_id,
      title: row.title,
      district: row.area_name ?? '',
      ward: row.ward_name ?? null,
      price_month: row.price_month,
      owner_kind: row.owner_kind,
      submitted_at: row.submitted_at,
    },
    params.origin
  );

  return sendReviewWebhook({
    env: params.env,
    payload,
    fetchImpl: params.fetchImpl,
  });
}
