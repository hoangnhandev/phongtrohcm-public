import type { APIRoute } from 'astro';
import {
  getMediaKeyFallback,
  guessMediaContentType,
  isValidPublicMediaKey,
  MEDIA_CACHE_CONTROL,
} from '@/lib/media';

async function fetchFromR2(bucket: R2Bucket, key: string): Promise<Response | null> {
  try {
    const object = await bucket.get(key);
    if (!object) return null;

    const headers = new Headers();
    headers.set(
      'Content-Type',
      object.httpMetadata?.contentType ?? guessMediaContentType(key)
    );
    headers.set('Cache-Control', MEDIA_CACHE_CONTROL);
    if (object.httpEtag) {
      headers.set('ETag', object.httpEtag);
    }
    return new Response(object.body, { status: 200, headers });
  } catch {
    return null;
  }
}

async function fetchFromDemoAssets(
  key: string,
  requestUrl: string,
  assets?: Fetcher
): Promise<Response | null> {
  const fallbackUrl = new URL(`/demo-media/${key}`, requestUrl);
  try {
    const assetRes = assets
      ? await assets.fetch(fallbackUrl.toString())
      : await fetch(fallbackUrl);
    if (!assetRes.ok) return null;

    const headers = new Headers(assetRes.headers);
    headers.set('Content-Type', headers.get('Content-Type') ?? guessMediaContentType(key));
    headers.set('Cache-Control', MEDIA_CACHE_CONTROL);
    return new Response(assetRes.body, { status: 200, headers });
  } catch {
    return null;
  }
}

export const GET: APIRoute = async ({ params, locals, request }) => {
  const key = params.key;
  if (!isValidPublicMediaKey(key)) {
    return new Response('Not Found', { status: 404 });
  }

  const candidateKeys = [key];
  const unsuffixedFallback = getMediaKeyFallback(key);
  if (unsuffixedFallback && isValidPublicMediaKey(unsuffixedFallback)) {
    candidateKeys.push(unsuffixedFallback);
  }

  const bucket = locals.runtime?.env?.MEDIA;
  if (bucket) {
    for (const candidate of candidateKeys) {
      const r2Res = await fetchFromR2(bucket, candidate);
      if (r2Res) return r2Res;
    }
  }

  const assets = locals.runtime?.env?.ASSETS;
  for (const candidate of candidateKeys) {
    const demoRes = await fetchFromDemoAssets(candidate, request.url, assets);
    if (demoRes) return demoRes;
  }

  return new Response('Not Found', { status: 404 });
};
