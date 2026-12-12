import { normalizeAreaCacheKey, type CacheVersionState } from './cache-version';

export const HTML_CACHE_HEADER = 'X-HTML-Cache';
export const HTML_CACHE_STORED_AT_HEADER = 'X-HTML-Cache-Stored-At';

export const HTML_CACHE_TTL_SECONDS = 300; // 5 minutes
export const HTML_CACHE_SWR_SECONDS = 86_400; // 1 day
export const HTML_CACHE_MAX_STALE_SECONDS = HTML_CACHE_TTL_SECONDS + HTML_CACHE_SWR_SECONDS;

export const HTML_CACHE_CONTROL = `public, max-age=${HTML_CACHE_TTL_SECONDS}, stale-while-revalidate=${HTML_CACHE_SWR_SECONDS}`;
const INTERNAL_CACHE_CONTROL = `public, max-age=${HTML_CACHE_MAX_STALE_SECONDS}`;

const BYPASS_PREFIXES = [
  '/api/',
  '/media/',
  '/admin/',
  '/chu-nha/',
  '/tai-khoan/',
  '/dev/',
  '/_astro/',
  '/demo-media/',
  '/brand/',
  '/fonts/',
];

const BYPASS_EXACT = new Set([
  '/api',
  '/media',
  '/admin',
  '/chu-nha',
  '/dang-nhap',
  '/tai-khoan',
  '/dev',
  '/robots.txt',
  '/sitemap.xml',
  '/favicon.ico',
]);

const STATIC_EXT_RE = /\.(?:css|js|mjs|map|svg|png|jpe?g|webp|avif|gif|ico|woff2?|ttf|otf|json|xml|txt|mp4|webm)$/i;

const SESSION_COOKIE_RE = /(?:^|;\s*)(?:__Host-|__Secure-)?(?:ptc_s|(?:pt_)?session(?:_id)?)=/i;

export function hasSessionCookie(cookieHeader: string | null | undefined): boolean {
  return Boolean(cookieHeader && SESSION_COOKIE_RE.test(cookieHeader));
}

/**
 * Determine whether an incoming request is eligible for the edge HTML cache.
 */
export function isRequestCacheable(request: Request, url: URL): boolean {
  if (request.method !== 'GET') return false;

  const pathname = url.pathname;
  if (BYPASS_EXACT.has(pathname)) return false;
  for (const prefix of BYPASS_PREFIXES) {
    if (pathname.startsWith(prefix)) return false;
  }
  if (STATIC_EXT_RE.test(pathname)) return false;

  const cookie = request.headers.get('cookie');
  if (cookie && SESSION_COOKIE_RE.test(cookie)) {
    return false;
  }

  return true;
}

/**
 * Determine whether a rendered response may be stored in the edge HTML cache.
 */
export function isResponseCacheable(response: Response): boolean {
  if (response.status !== 200) return false;
  if (response.headers.has('set-cookie')) return false;
  const cacheControl = (response.headers.get('cache-control') ?? '').toLowerCase();
  if (cacheControl.includes('private') || cacheControl.includes('no-store')) return false;
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('text/html')) return false;
  return true;
}

const NON_AREA_COLLECTION_PREFIXES = [
  'phuong-',
  'gan-',
  'duoi-',
  'tu-',
  'tren-',
  'co-gac',
  'chung-cu-mini',
  'phong-tro',
  'o-ghep',
  'nguyen-can',
];

/**
 * Extract an area key from a collection pathname so per-area cache_version bumps
 * only invalidate that area's collection pages, while home and cross-area pages
 * use `global`.
 */
export function extractAreaKeyFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/phong-tro\/([^/]+)$/);
  if (!match) return null;
  const segment = match[1]!;

  if (segment.startsWith('quan-')) {
    return normalizeAreaCacheKey(segment);
  }

  for (const prefix of NON_AREA_COLLECTION_PREFIXES) {
    if (segment === prefix || segment.startsWith(prefix)) {
      return null;
    }
  }

  return normalizeAreaCacheKey(segment);
}

/**
 * Resolve the cache version token for a given pathname.
 * - Area collection pages: `area:{areaKey}:{areaVersion}` (falls back to legacy unnormalized keys if present).
 * - Home and all cross-area pages: `global:{globalVersion}`.
 */
export function resolveCacheVersionToken(
  pathname: string,
  versionState: CacheVersionState
): string {
  const areaKey = extractAreaKeyFromPath(pathname);
  if (areaKey) {
    const areaVer =
      versionState.areas[areaKey] ??
      versionState.areas[`quan-${areaKey}`] ??
      versionState.areas[`area-${areaKey}`] ??
      versionState.areas[`area-quan-${areaKey}`] ??
      versionState.areas[`area_${areaKey}`] ??
      0;
    return `g${versionState.global}:area:${areaKey}:${areaVer}`;
  }
  return `global:${versionState.global}`;
}

/**
 * Build a deterministic Cache API Request key that includes full path, query string,
 * and the resolved cache_version token.
 */
export function buildHtmlCacheKey(url: URL, versionState: CacheVersionState): Request {
  const keyUrl = new URL(url.toString());
  keyUrl.hash = '';
  keyUrl.searchParams.set('__cv', resolveCacheVersionToken(url.pathname, versionState));
  return new Request(keyUrl.toString(), { method: 'GET' });
}

export type HtmlCacheStatus = 'HIT' | 'MISS' | 'STALE';

export function classifyCacheEntryAge(
  storedAtMs: number | null,
  nowMs: number = Date.now()
): 'fresh' | 'stale' | 'expired' {
  if (storedAtMs === null || !Number.isFinite(storedAtMs)) {
    return 'expired';
  }
  const ageSeconds = Math.max(0, (nowMs - storedAtMs) / 1000);
  if (ageSeconds <= HTML_CACHE_TTL_SECONDS) return 'fresh';
  if (ageSeconds <= HTML_CACHE_MAX_STALE_SECONDS) return 'stale';
  return 'expired';
}

export function getWorkersDefaultCache(): Cache | null {
  try {
    const globalCaches = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    if (globalCaches && globalCaches.default) {
      return globalCaches.default;
    }
    return null;
  } catch {
    return null;
  }
}

export function prepareResponseForClient(
  source: Response,
  status: HtmlCacheStatus
): Response {
  const headers = new Headers(source.headers);
  headers.set('Cache-Control', HTML_CACHE_CONTROL);
  headers.set(HTML_CACHE_HEADER, status);
  headers.delete(HTML_CACHE_STORED_AT_HEADER);
  return new Response(source.body, {
    status: source.status,
    statusText: source.statusText,
    headers,
  });
}

export function prepareResponseForStorage(
  source: Response,
  nowMs: number = Date.now()
): Response {
  const headers = new Headers(source.headers);
  headers.set('Cache-Control', INTERNAL_CACHE_CONTROL);
  headers.set(HTML_CACHE_STORED_AT_HEADER, String(nowMs));
  headers.delete(HTML_CACHE_HEADER);
  return new Response(source.body, {
    status: source.status,
    statusText: source.statusText,
    headers,
  });
}
