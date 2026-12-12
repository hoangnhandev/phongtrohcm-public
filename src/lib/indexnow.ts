import { resolveAreaUrlSlug } from './collections';

export interface IndexNowEnv {
  APP_ENV?: string;
  INDEXNOW_KEY?: string;
}

export interface IndexNowCtx {
  waitUntil?: (promise: Promise<unknown>) => void;
}

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
const INDEXNOW_HOST = 'phongtrohcm.com';
const INDEXNOW_MAX_URLS = 10000;
const INDEXNOW_TIMEOUT_MS = 5000;

export function buildCanonicalListingUrl(slug: string, publicId: string): string {
  return `https://${INDEXNOW_HOST}/phong/${slug}-${publicId}`;
}

export function buildCanonicalAreaUrl(areaSlug: string): string {
  const { canonicalUrlSlug } = resolveAreaUrlSlug(areaSlug);
  return `https://${INDEXNOW_HOST}/phong-tro/${canonicalUrlSlug}`;
}

export function submitUrls(
  urls: string[],
  env: IndexNowEnv,
  ctx?: IndexNowCtx
): Promise<void> | undefined {
  const key = env.INDEXNOW_KEY?.trim();
  if (env.APP_ENV !== 'production' || !key) {
    return undefined;
  }

  const deduped = Array.from(new Set(urls.filter((u) => typeof u === 'string' && u.trim().length > 0))).slice(
    0,
    INDEXNOW_MAX_URLS
  );
  if (deduped.length === 0) {
    return undefined;
  }

  const payload = {
    host: INDEXNOW_HOST,
    key,
    keyLocation: `https://${INDEXNOW_HOST}/${key}.txt`,
    urlList: deduped,
  };

  const task = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), INDEXNOW_TIMEOUT_MS);
    try {
      const res = await fetch(INDEXNOW_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!res.ok) {
        console.error(`[indexnow] submit failed with status ${res.status}`);
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : 'Error';
      console.error(`[indexnow] submit error: ${name}`);
    } finally {
      clearTimeout(timer);
    }
  })();

  if (ctx?.waitUntil) {
    ctx.waitUntil(task);
  }
  return task;
}
