export const MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable';
export const MEDIA_WIDTHS = [480, 960, 1600] as const;

const SIZED_KEY_RE = /^(.+)-(480|960|1600|og)(\.[a-z0-9]+)$/i;
const EXT_RE = /^(.+)(\.[a-z0-9]+)$/i;

/**
 * Guard for public `/media/*` keys.
 * Rejects empty keys, path traversal (`..`, backslashes, encoded dots),
 * leading slashes, and any `private/` prefix (verification docs must never
 * be served through `/media/*`).
 */
export function isValidPublicMediaKey(key: string | undefined | null): key is string {
  if (!key) return false;
  const trimmed = key.trim();
  if (!trimmed || trimmed !== key) return false;
  if (trimmed.startsWith('/') || trimmed.includes('\\') || trimmed.includes('\0')) return false;
  if (trimmed.includes('..')) return false;

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return false;
  }
  if (decoded.includes('..') || decoded.includes('\\') || decoded.includes('\0')) return false;

  const lower = decoded.toLowerCase();
  if (lower === 'private' || lower.startsWith('private/')) return false;

  const segments = decoded.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || seg.startsWith('.')) {
      return false;
    }
  }

  return true;
}

/**
 * If a sized media key (e.g. `l/lst_demo_01/pho_demo_01-960.webp`) misses in R2
 * or demo-media, derive the unsuffixed fallback (`l/lst_demo_01/pho_demo_01.webp`).
 */
export function getMediaKeyFallback(key: string): string | null {
  const match = key.match(SIZED_KEY_RE);
  if (!match) return null;
  return `${match[1]}${match[3]}`;
}

export function guessMediaContentType(key: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  return 'application/octet-stream';
}

export interface MediaVariantKeys {
  w480: string;
  w960: string;
  w1600: string;
}

/**
 * Derive the 3 responsive variant keys (480w / 960w / 1600w) from `photos.r2_key_base`.
 *
 * Supported input shapes:
 * - Unsuffixed demo key: `l/lst_demo_01/pho_demo_01.webp` -> `…-480.webp`, `…-960.webp`, `…-1600.webp`
 * - Already-sized key: `l/lst_1/pho_1-960.webp` -> normalizes to `…-480.webp`, `…-960.webp`, `…-1600.webp`
 * - Suffix-less base (T19 upload format): `l/lst_1/pho_1` -> `…-480.webp`, `…-960.webp`, `…-1600.webp`
 */
export function deriveMediaVariantKeys(r2KeyBase: string): MediaVariantKeys {
  const cleaned = r2KeyBase.replace(/^\/?(?:media\/)?/, '');
  let stem: string;
  let ext: string;

  const sizedMatch = cleaned.match(SIZED_KEY_RE);
  if (sizedMatch) {
    stem = sizedMatch[1]!;
    ext = sizedMatch[3]!;
  } else {
    const extMatch = cleaned.match(EXT_RE);
    if (extMatch) {
      stem = extMatch[1]!;
      ext = extMatch[2]!;
    } else {
      stem = cleaned;
      ext = '.webp';
    }
  }

  return {
    w480: `${stem}-480${ext}`,
    w960: `${stem}-960${ext}`,
    w1600: `${stem}-1600${ext}`,
  };
}

export function deriveOgMediaKey(r2KeyBase: string): string {
  const { w960 } = deriveMediaVariantKeys(r2KeyBase);
  return w960.replace(/-960(\.[a-z0-9]+)$/i, '-og$1');
}

export interface MediaImgOptions {
  r2KeyBase: string;
  width: number;
  height: number;
  priority?: boolean;
  sizes?: string;
}

export interface MediaImgProps {
  src: string;
  srcset: string;
  sizes: string;
  width: number;
  height: number;
  loading: 'eager' | 'lazy';
  decoding: 'sync' | 'async';
  fetchpriority: 'high' | undefined;
}

export const DEFAULT_CARD_SIZES =
  '(max-width: 639px) calc(100vw - 32px), (max-width: 1023px) 50vw, 640px';

export function buildMediaImgProps(options: MediaImgOptions): MediaImgProps {
  const { r2KeyBase, width, height, priority = false, sizes = DEFAULT_CARD_SIZES } = options;
  const variants = deriveMediaVariantKeys(r2KeyBase);

  const isPortrait = width > 0 && height > 0 && height > width;
  const ratio = isPortrait ? width / height : 1;
  const w480Desc = isPortrait ? Math.max(1, Math.round(480 * ratio)) : 480;
  const w960Desc = isPortrait ? Math.max(1, Math.round(960 * ratio)) : 960;
  const w1600Desc = isPortrait ? Math.max(1, Math.round(1600 * ratio)) : 1600;

  return {
    src: isPortrait ? `/media/${variants.w1600}` : `/media/${variants.w960}`,
    srcset: `/media/${variants.w480} ${w480Desc}w, /media/${variants.w960} ${w960Desc}w, /media/${variants.w1600} ${w1600Desc}w`,
    sizes,
    width,
    height,
    loading: priority ? 'eager' : 'lazy',
    decoding: priority ? 'sync' : 'async',
    fetchpriority: priority ? 'high' : undefined,
  };
}
