import { z } from 'zod';

export const PHOTO_VARIANTS = ['480', '960', '1600', 'og'] as const;
export type PhotoVariant = (typeof PHOTO_VARIANTS)[number];

export const PHOTO_MIN_COUNT = 5;
export const PHOTO_MAX_COUNT = 20;
export const PHOTO_MAX_ORIGINAL_BYTES = 8 * 1024 * 1024; // 8 MB
export const PHOTO_MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB per WebP variant
export const PHOTO_RECENT_DAYS = 30;
export const PHOTO_OG_WIDTH = 1200;
export const PHOTO_OG_HEIGHT = 630;
export const PHOTO_WEBP_QUALITY = 0.8;

export const CAPTURED_AT_SOURCES = ['exif', 'manual', 'admin'] as const;
export type CapturedAtSource = (typeof CAPTURED_AT_SOURCES)[number];

export interface DraftPhotoDto {
  id: string;
  listing_id: string;
  r2_key_base: string;
  url_480: string;
  url_960: string;
  url_1600: string;
  url_og: string;
  width: number;
  height: number;
  sort: number;
  captured_at: number;
  captured_at_source: CapturedAtSource;
  dhash: string;
  is_cover: boolean;
  alt: string | null;
}

export const signUploadSchema = z.object({
  listing_id: z.string().min(1, 'Thiếu mã tin đăng.'),
  photo_id: z.string().min(1).max(64).optional(),
  variants: z.array(z.enum(PHOTO_VARIANTS)).min(1).max(4).optional(),
});

export const registerPhotoSchema = z.object({
  photo_id: z.string().min(1, 'Thiếu mã ảnh.').max(64),
  r2_key_base: z.string().min(1, 'Thiếu khóa lưu trữ ảnh.').max(255),
  width: z.number().int().min(1).max(12000),
  height: z.number().int().min(1).max(12000),
  captured_at: z.number().int().min(946684800), // >= 2000-01-01
  captured_at_source: z.enum(CAPTURED_AT_SOURCES),
  dhash: z.string().regex(/^[0-9a-f]{16}$/i, 'dHash phải là chuỗi hex 16 ký tự.'),
  is_cover: z.boolean().optional(),
  alt: z.string().max(200).nullable().optional(),
});

export const updatePhotoSchema = z.object({
  captured_at: z.number().int().min(946684800).optional(),
  captured_at_source: z.enum(CAPTURED_AT_SOURCES).optional(),
  is_cover: z.boolean().optional(),
  alt: z.string().max(200).nullable().optional(),
});

export const reorderPhotosSchema = z.object({
  photo_ids: z.array(z.string().min(1)).min(1).max(PHOTO_MAX_COUNT).optional(),
  cover_photo_id: z.string().min(1).optional(),
});

/**
 * Parse EXIF DateTimeOriginal (0x9003), DateTimeDigitized (0x9004), or DateTime (0x0132)
 * from a JPEG byte buffer. Returns Unix timestamp in seconds (UTC-normalized from EXIF
 * local wall clock as ICT +07:00), or null if no valid EXIF date is present.
 */
export function parseExifDateTimeOriginal(bytes: Uint8Array): number | null {
  if (bytes.length < 12) return null;
  // JPEG SOI marker: 0xFF 0xD8
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;

  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    // Skip padding 0xFF bytes
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) break;
    const marker = bytes[offset] ?? 0;
    offset += 1;

    // SOS (0xDA) or EOI (0xD9) -> stop scanning
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;

    if (offset + 2 > bytes.length) break;
    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;

    // APP1 marker (0xE1) with "Exif\0\0"
    if (marker === 0xe1 && segmentLength >= 14) {
      const app1Start = offset + 2;
      if (
        bytes[app1Start] === 0x45 && // 'E'
        bytes[app1Start + 1] === 0x78 && // 'x'
        bytes[app1Start + 2] === 0x69 && // 'i'
        bytes[app1Start + 3] === 0x66 && // 'f'
        bytes[app1Start + 4] === 0x00 &&
        bytes[app1Start + 5] === 0x00
      ) {
        const tiffStart = app1Start + 6;
        const tiffEnd = offset + segmentLength;
        const parsed = parseTiffExifDate(bytes, view, tiffStart, tiffEnd);
        if (parsed !== null) return parsed;
      }
    }

    offset += segmentLength;
  }

  return null;
}

function parseTiffExifDate(
  bytes: Uint8Array,
  view: DataView,
  tiffStart: number,
  tiffEnd: number
): number | null {
  if (tiffStart + 8 > tiffEnd) return null;
  const byteOrder0 = bytes[tiffStart];
  const byteOrder1 = bytes[tiffStart + 1];
  let littleEndian: boolean;
  if (byteOrder0 === 0x49 && byteOrder1 === 0x49) {
    littleEndian = true; // 'II'
  } else if (byteOrder0 === 0x4d && byteOrder1 === 0x4d) {
    littleEndian = false; // 'MM'
  } else {
    return null;
  }

  const magic = view.getUint16(tiffStart + 2, littleEndian);
  if (magic !== 42) return null;

  const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0Pos = tiffStart + ifd0Offset;
  if (ifd0Pos + 2 > tiffEnd) return null;

  const ifd0Entries = view.getUint16(ifd0Pos, littleEndian);
  let exifIfdOffset: number | null = null;
  let ifd0DateTime: string | null = null;

  for (let i = 0; i < ifd0Entries; i++) {
    const entryPos = ifd0Pos + 2 + i * 12;
    if (entryPos + 12 > tiffEnd) break;
    const tag = view.getUint16(entryPos, littleEndian);
    if (tag === 0x8769) {
      exifIfdOffset = view.getUint32(entryPos + 8, littleEndian);
    } else if (tag === 0x0132) {
      ifd0DateTime = readAsciiTag(bytes, view, tiffStart, tiffEnd, entryPos, littleEndian);
    }
  }

  let dateTimeOriginal: string | null = null;
  let dateTimeDigitized: string | null = null;

  if (exifIfdOffset !== null) {
    const exifPos = tiffStart + exifIfdOffset;
    if (exifPos + 2 <= tiffEnd) {
      const exifEntries = view.getUint16(exifPos, littleEndian);
      for (let i = 0; i < exifEntries; i++) {
        const entryPos = exifPos + 2 + i * 12;
        if (entryPos + 12 > tiffEnd) break;
        const tag = view.getUint16(entryPos, littleEndian);
        if (tag === 0x9003) {
          dateTimeOriginal = readAsciiTag(bytes, view, tiffStart, tiffEnd, entryPos, littleEndian);
        } else if (tag === 0x9004) {
          dateTimeDigitized = readAsciiTag(bytes, view, tiffStart, tiffEnd, entryPos, littleEndian);
        }
      }
    }
  }

  const rawDate = dateTimeOriginal ?? dateTimeDigitized ?? ifd0DateTime;
  if (!rawDate) return null;
  return parseExifDateString(rawDate);
}

function readAsciiTag(
  bytes: Uint8Array,
  view: DataView,
  tiffStart: number,
  tiffEnd: number,
  entryPos: number,
  littleEndian: boolean
): string | null {
  const type = view.getUint16(entryPos + 2, littleEndian);
  const count = view.getUint32(entryPos + 4, littleEndian);
  if (type !== 2 || count === 0 || count > 64) return null;

  const valueStart =
    count <= 4 ? entryPos + 8 : tiffStart + view.getUint32(entryPos + 8, littleEndian);
  const valueEnd = valueStart + count;
  if (valueStart < tiffStart || valueEnd > tiffEnd) return null;

  let out = '';
  for (let i = valueStart; i < valueEnd; i++) {
    const code = bytes[i] ?? 0;
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out.trim() || null;
}

/**
 * Parse EXIF date string "YYYY:MM:DD HH:MM:SS" into Unix seconds (assuming ICT +07:00).
 */
export function parseExifDateString(raw: string): number | null {
  const match = /^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  // Treat EXIF local wall-clock as ICT (+07:00)
  const ms = Date.UTC(year, month - 1, day, hour - 7, minute, second);
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000);
}

/**
 * Compute 64-bit dHash from 9x8 grayscale luminance values (72 bytes, row-major).
 * For each of 8 rows and 8 adjacent horizontal pairs (x vs x+1), bit is 1 if left > right.
 * Returns a 16-character lowercase hex string.
 */
export function computeDHashFromGrayscale(pixels9x8: Uint8Array | Uint8ClampedArray): string {
  if (pixels9x8.length < 72) {
    throw new Error('Expected 72 grayscale pixels (9x8) for dHash.');
  }
  let hex = '';
  for (let row = 0; row < 8; row++) {
    let byte = 0;
    const rowOffset = row * 9;
    for (let col = 0; col < 8; col++) {
      const left = pixels9x8[rowOffset + col] ?? 0;
      const right = pixels9x8[rowOffset + col + 1] ?? 0;
      byte = (byte << 1) | (left > right ? 1 : 0);
    }
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Compute Hamming distance between two 16-char 64-bit hex dHashes.
 */
export function hammingDistanceHex64(a: string, b: string): number {
  if (a.length !== 16 || b.length !== 16) return 64;
  let dist = 0;
  for (let i = 0; i < 16; i += 2) {
    const x = parseInt(a.slice(i, i + 2), 16) ^ parseInt(b.slice(i, i + 2), 16);
    let n = x;
    while (n) {
      dist += n & 1;
      n >>= 1;
    }
  }
  return dist;
}

/**
 * Compute aspect-preserving target dimensions for a width variant.
 * Never upscales if source is already narrower than targetWidth.
 */
export function computeTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  targetWidth: number
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  const width = Math.min(safeW, targetWidth);
  const height = Math.max(1, Math.round((safeH * width) / safeW));
  return { width, height };
}

/**
 * Compute center-crop rectangle for 1200x630 Open Graph cover image.
 */
export function computeOgCropRect(
  srcWidth: number,
  srcHeight: number
): { sx: number; sy: number; sw: number; sh: number; dw: number; dh: number } {
  const targetRatio = PHOTO_OG_WIDTH / PHOTO_OG_HEIGHT;
  const srcRatio = srcWidth / Math.max(1, srcHeight);
  let sx = 0;
  let sy = 0;
  let sw = srcWidth;
  let sh = srcHeight;

  if (srcRatio > targetRatio) {
    sw = Math.round(srcHeight * targetRatio);
    sx = Math.round((srcWidth - sw) / 2);
  } else {
    sh = Math.round(srcWidth / targetRatio);
    sy = Math.round((srcHeight - sh) / 2);
  }

  return {
    sx: Math.max(0, sx),
    sy: Math.max(0, sy),
    sw: Math.max(1, sw),
    sh: Math.max(1, sh),
    dw: PHOTO_OG_WIDTH,
    dh: PHOTO_OG_HEIGHT,
  };
}

export function isPhotoCapturedWithinDays(
  capturedAtSec: number,
  days = PHOTO_RECENT_DAYS,
  nowSec = Math.floor(Date.now() / 1000)
): boolean {
  return capturedAtSec >= nowSec - days * 86400;
}

export function buildPhotoUrls(r2KeyBase: string): {
  url_480: string;
  url_960: string;
  url_1600: string;
  url_og: string;
} {
  const base = r2KeyBase.replace(/^\/+/, '');
  return {
    url_480: `/media/${base}-480.webp`,
    url_960: `/media/${base}-960.webp`,
    url_1600: `/media/${base}-1600.webp`,
    url_og: `/media/${base}-og.webp`,
  };
}
