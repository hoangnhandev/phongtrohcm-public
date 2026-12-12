import { defineMiddleware } from 'astro:middleware';
import { createDb } from '@/db';
import { getCacheVersionState, DEFAULT_CACHE_VERSION_STATE } from '@/lib/cache-version';
import { getTrailingSlashRedirectPath } from '@/lib/collections';
import {
  buildHtmlCacheKey,
  classifyCacheEntryAge,
  getWorkersDefaultCache,
  hasSessionCookie,
  HTML_CACHE_STORED_AT_HEADER,
  isRequestCacheable,
  isResponseCacheable,
  prepareResponseForClient,
  prepareResponseForStorage,
} from '@/lib/html-cache';
import { getRobotsHeader, resolveAppEnv } from '@/lib/robots';
import { getSessionUser } from '@/server/auth';

function applyRobotsHeader(response: Response, robotsHeader: string | null): Response {
  if (!robotsHeader) return response;
  const nextResponse = new Response(response.body, response);
  nextResponse.headers.set('X-Robots-Tag', robotsHeader);
  return nextResponse;
}

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.url.hostname.toLowerCase() === 'www.phongtrohcm.com') {
    const apexUrl = new URL(context.url.toString());
    apexUrl.hostname = 'phongtrohcm.com';
    apexUrl.protocol = 'https:';
    return context.redirect(apexUrl.toString(), 301);
  }

  const redirectTarget = getTrailingSlashRedirectPath(
    context.url.pathname,
    context.url.search
  );
  if (redirectTarget) {
    return context.redirect(redirectTarget, 301);
  }

  const runtime = context.locals.runtime;
  const appEnv = resolveAppEnv(runtime?.env?.APP_ENV, process.env.APP_ENV);
  const robotsHeader = getRobotsHeader(appEnv);

  const d1 = runtime?.env?.DB;
  const cookieHeader = context.request.headers.get('cookie');
  const hasSession = hasSessionCookie(cookieHeader);
  if (hasSession && d1) {
    try {
      context.locals.sessionUser = await getSessionUser(createDb(d1), cookieHeader ?? undefined);
    } catch {
      context.locals.sessionUser = null;
    }
  } else {
    context.locals.sessionUser = null;
  }

  const cache = getWorkersDefaultCache();
  const canUseCache = Boolean(cache) && isRequestCacheable(context.request, context.url);

  if (!canUseCache || !cache) {
    const response = await next();
    const finalRes = applyRobotsHeader(response, robotsHeader);
    if (hasSession || context.locals.sessionUser) {
      const personalized = new Response(finalRes.body, finalRes);
      personalized.headers.set('Cache-Control', 'private, no-store');
      return personalized;
    }
    return finalRes;
  }

  const versionState = d1 ? await getCacheVersionState(createDb(d1)) : DEFAULT_CACHE_VERSION_STATE;
  const cacheKey = buildHtmlCacheKey(context.url, versionState);
  const waitUntil = runtime?.ctx?.waitUntil?.bind(runtime.ctx);

  try {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const storedAtRaw = cached.headers.get(HTML_CACHE_STORED_AT_HEADER);
      const storedAtMs = storedAtRaw ? Number(storedAtRaw) : null;
      const ageClass = classifyCacheEntryAge(storedAtMs);

      if (ageClass === 'fresh') {
        return applyRobotsHeader(prepareResponseForClient(cached, 'HIT'), robotsHeader);
      }

      if (ageClass === 'stale') {
        const revalidate = async () => {
          try {
            const fresh = applyRobotsHeader(await next(), robotsHeader);
            if (isResponseCacheable(fresh)) {
              await cache.put(cacheKey, prepareResponseForStorage(fresh));
            }
          } catch {
            // Best-effort background revalidation
          }
        };
        if (waitUntil) {
          waitUntil(revalidate());
        }
        return applyRobotsHeader(prepareResponseForClient(cached, 'STALE'), robotsHeader);
      }
    }
  } catch {
    // Fall through to origin render if Cache API throws
  }

  const rendered = applyRobotsHeader(await next(), robotsHeader);
  if (!isResponseCacheable(rendered)) {
    return rendered;
  }

  const toStore = prepareResponseForStorage(rendered.clone());
  const putPromise = cache.put(cacheKey, toStore).catch(() => {});
  if (waitUntil) {
    waitUntil(putPromise);
  } else {
    await putPromise;
  }

  return prepareResponseForClient(rendered, 'MISS');
});
