import type { SSRManifest } from 'astro';
import { App } from 'astro/app';
import { handle } from '@astrojs/cloudflare/handler';
import { runDailyCronFromEnv } from './server/daily-cron';

interface WorkerEnv {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  APP_ENV?: string;
  INDEXNOW_KEY?: string;
  HOTLINE?: string;
  ZALO_APP_ID?: string;
}

export function createExports(manifest: SSRManifest) {
  const app = new App(manifest);
  return {
    default: {
      async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext) {
        return handle(manifest, app, request as never, env as never, ctx as never);
      },
      async scheduled(
        controller: ScheduledController,
        env: WorkerEnv,
        ctx: ExecutionContext
      ) {
        ctx.waitUntil(
          runDailyCronFromEnv(env, { scheduledTime: controller.scheduledTime, ctx }).then(
            (summary) => {
              console.log('[daily-cron] completed', JSON.stringify(summary));
            }
          )
        );
      },
    },
  };
}
