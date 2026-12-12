/// <reference types="astro/client" />

import type { Runtime } from '@astrojs/cloudflare';
import type { SessionUser } from '@/server/auth';

export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  APP_ENV: string;
  ZALO_APP_ID: string;
  ZALO_APP_SECRET?: string;
  ZALO_RELAY_URL?: string;
  ZALO_RELAY_SECRET?: string;
  FEATURE_ZALO_LOGIN?: string;
  HOTLINE: string;
  ADMIN_PHONES?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_API_KEY?: string;
  FIREBASE_AUTH_EMULATOR_HOST?: string;
  AUTH_EMULATOR_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Secrets: set with `wrangler secret put`, never in wrangler.toml. */
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  RESEND_API_KEY?: string;
  NOTIFY_EMAIL_TO?: string;
  NOTIFY_EMAIL_FROM?: string;
  ADMIN_API_TOKEN?: string;
  REVIEW_WEBHOOK_URL?: string;
  REVIEW_WEBHOOK_SECRET?: string;
}

declare global {
  namespace App {
    interface Locals extends Runtime<Env> {
      sessionUser?: SessionUser | null;
    }
  }
}
