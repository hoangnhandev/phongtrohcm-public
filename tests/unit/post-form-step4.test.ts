import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import { getCacheVersionState } from '@/lib/cache-version';
import {
  computeDHashFromGrayscale,
  computeOgCropRect,
  computeTargetDimensions,
  hammingDistanceHex64,
  parseExifDateString,
  parseExifDateTimeOriginal,
  PHOTO_MAX_UPLOAD_BYTES,
  PHOTO_VARIANTS,
} from '@/lib/photo-pipeline';
import type { SessionUser } from '@/server/auth';
import {
  createUploadTokens,
  deleteListingPhoto,
  getR2StorageBytes,
  handleR2Upload,
  listListingPhotos,
  PhotoError,
  registerListingPhoto,
  reorderListingPhotos,
  signUploadToken,
  updateListingPhoto,
  verifyUploadToken,
} from '@/server/photos';

/**
 * Build a minimal valid JPEG byte buffer containing an APP1 EXIF segment
 * with DateTimeOriginal (0x9003) in either little-endian ('II') or big-endian ('MM').
 */
function buildFixtureJpegWithExif(dateStr: string, littleEndian = true): Uint8Array {
  const ascii = `${dateStr}\0`;
  const asciiBytes = new TextEncoder().encode(ascii);

  // TIFF layout:
  // 0..7: TIFF header (II/MM, 42, ifd0Offset=8)
  // 8..25: IFD0 (1 entry: ExifIFDPointer 0x8769 -> offset 26, nextIFD=0)
  // 26..43: ExifIFD (1 entry: DateTimeOriginal 0x9003 -> offset 44, nextIFD=0)
  // 44..: ASCII date string
  const tiffLen = 44 + asciiBytes.length;
  const tiff = new Uint8Array(tiffLen);
  const tv = new DataView(tiff.buffer);

  tiff[0] = littleEndian ? 0x49 : 0x4d;
  tiff[1] = littleEndian ? 0x49 : 0x4d;
  tv.setUint16(2, 42, littleEndian);
  tv.setUint32(4, 8, littleEndian);

  // IFD0 at 8
  tv.setUint16(8, 1, littleEndian);
  tv.setUint16(10, 0x8769, littleEndian); // ExifIFDPointer
  tv.setUint16(12, 4, littleEndian); // LONG
  tv.setUint32(14, 1, littleEndian);
  tv.setUint32(18, 26, littleEndian); // ExifIFD offset
  tv.setUint32(22, 0, littleEndian); // next IFD

  // ExifIFD at 26
  tv.setUint16(26, 1, littleEndian);
  tv.setUint16(28, 0x9003, littleEndian); // DateTimeOriginal
  tv.setUint16(30, 2, littleEndian); // ASCII
  tv.setUint32(32, asciiBytes.length, littleEndian);
  tv.setUint32(36, 44, littleEndian); // value offset
  tv.setUint32(40, 0, littleEndian); // next IFD

  tiff.set(asciiBytes, 44);

  // APP1 segment: FF E1 <len:2> "Exif\0\0" <tiff>
  const app1PayloadLen = 6 + tiff.length;
  const app1LenField = 2 + app1PayloadLen;
  const jpeg = new Uint8Array(2 + 2 + app1LenField + 2);
  let pos = 0;
  jpeg[pos++] = 0xff;
  jpeg[pos++] = 0xd8; // SOI
  jpeg[pos++] = 0xff;
  jpeg[pos++] = 0xe1; // APP1
  jpeg[pos++] = (app1LenField >> 8) & 0xff;
  jpeg[pos++] = app1LenField & 0xff;
  jpeg.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], pos);
  pos += 6;
  jpeg.set(tiff, pos);
  pos += tiff.length;
  jpeg[pos++] = 0xff;
  jpeg[pos++] = 0xd9; // EOI
  return jpeg;
}

function createTestDb() {
  const sqlite = new Database(':memory:');
  sqlite.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL DEFAULT 'landlord',
      phone_e164 TEXT UNIQUE,
      phone_verified_at INTEGER,
      zalo_id TEXT UNIQUE,
      zalo_name TEXT,
      zalo_avatar TEXT,
      name TEXT,
      verified_tier INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE areas (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name_vi TEXT NOT NULL,
      type TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      seo_intro TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE wards (
      id TEXT PRIMARY KEY,
      area_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      name_vi TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE listings (
      id TEXT PRIMARY KEY,
      public_id TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      owner_kind TEXT NOT NULL,
      partner_id TEXT,
      landlord_id TEXT,
      created_by TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      type TEXT NOT NULL DEFAULT 'phong-tro',
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      area_m2 REAL NOT NULL,
      max_occupants INTEGER NOT NULL DEFAULT 2,
      furniture TEXT NOT NULL DEFAULT 'basic',
      price_month INTEGER NOT NULL,
      deposit_months INTEGER,
      deposit_amount INTEGER,
      available_from INTEGER,
      ward_id TEXT NOT NULL,
      area_id TEXT NOT NULL,
      street TEXT NOT NULL,
      house_number TEXT,
      hide_house_number INTEGER NOT NULL DEFAULT 1,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      public_lat REAL NOT NULL,
      public_lng REAL NOT NULL,
      is_managed INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      risk_score INTEGER NOT NULL DEFAULT 0,
      published_at INTEGER,
      available_confirmed_at INTEGER,
      expires_at INTEGER,
      deleted_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE photos (
      id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL,
      r2_key_base TEXT NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      sort INTEGER NOT NULL DEFAULT 0,
      captured_at INTEGER NOT NULL,
      captured_at_source TEXT NOT NULL,
      uploaded_by TEXT NOT NULL,
      dhash TEXT NOT NULL,
      is_cover INTEGER NOT NULL DEFAULT 0,
      alt TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE audit_log (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT,
      actor_ip_hash TEXT NOT NULL,
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      diff_json TEXT,
      at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  const now = Math.floor(Date.now() / 1000);
  sqlite
    .prepare(
      `INSERT INTO users (id, role, name, created_at, updated_at) VALUES ('u1', 'landlord', 'Chủ nhà', ?, ?)`
    )
    .run(now, now);
  sqlite
    .prepare(
      `INSERT INTO areas (id, slug, name_vi, type, lat, lng, created_at, updated_at) VALUES ('a1', 'quan-binh-thanh', 'Quận Bình Thạnh', 'district', 10.8, 106.7, ?, ?)`
    )
    .run(now, now);
  sqlite
    .prepare(
      `INSERT INTO wards (id, area_id, slug, name_vi, lat, lng, created_at, updated_at) VALUES ('w1', 'a1', 'phuong-25', 'Phường 25', 10.8, 106.7, ?, ?)`
    )
    .run(now, now);
  sqlite
    .prepare(
      `INSERT INTO listings (id, public_id, slug, owner_kind, landlord_id, created_by, status, title, description, area_m2, price_month, ward_id, area_id, street, lat, lng, public_lat, public_lng, created_at, updated_at)
       VALUES ('l1', 'PUB1', 'slug-1', 'self', 'u1', 'u1', 'draft', 'Phòng test', 'Mô tả', 22, 4000000, 'w1', 'a1', 'Điện Biên Phủ', 10.8, 106.7, 10.8, 106.7, ?, ?)`
    )
    .run(now, now);

  const db = drizzle(sqlite, { schema }) as unknown as import('@/db').Database;
  return { db, sqlite };
}

function createMockR2Bucket() {
  const store = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const bucket = {
    async put(key: string, value: ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }) {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      store.set(key, { bytes, contentType: opts?.httpMetadata?.contentType });
      return { key, size: bytes.byteLength };
    },
    async head(key: string) {
      const item = store.get(key);
      return item ? { key, size: item.bytes.byteLength } : null;
    },
    async delete(key: string) {
      store.delete(key);
    },
  } as unknown as R2Bucket;
  return { bucket, store };
}

const landlordUser: SessionUser = {
  id: 'u1',
  role: 'landlord',
  phone_e164: '+84901234567',
  phone_verified_at: 1700000000,
  display_name: 'Chủ nhà',
  status: 'active',
  firebase_uid: null,
  zalo_id: null,
};

describe('T19 photo pipeline unit tests', () => {
  it('extracts EXIF DateTimeOriginal from little-endian and big-endian JPEG fixtures', () => {
    const leJpeg = buildFixtureJpegWithExif('2026:11:20 14:30:00', true);
    const beJpeg = buildFixtureJpegWithExif('2026:11:20 14:30:00', false);
    const expected = parseExifDateString('2026:11:20 14:30:00');
    expect(expected).not.toBeNull();
    expect(parseExifDateTimeOriginal(leJpeg)).toBe(expected);
    expect(parseExifDateTimeOriginal(beJpeg)).toBe(expected);

    // Non-EXIF JPEG returns null
    const plainJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    expect(parseExifDateTimeOriginal(plainJpeg)).toBeNull();
  });

  it('computes 64-bit dHash and Hamming distance', () => {
    const gradient = new Uint8Array(72);
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 9; c++) {
        gradient[r * 9 + c] = 255 - c * 20; // strictly decreasing -> all 1s
      }
    }
    const h1 = computeDHashFromGrayscale(gradient);
    expect(h1).toBe('ffffffffffffffff');
    expect(hammingDistanceHex64(h1, h1)).toBe(0);

    const flat = new Uint8Array(72).fill(128);
    const h2 = computeDHashFromGrayscale(flat);
    expect(h2).toBe('0000000000000000');
    expect(hammingDistanceHex64(h1, h2)).toBe(64);
  });

  it('computes target resize dimensions and 1200x630 OG center crop', () => {
    expect(computeTargetDimensions(2400, 1800, 480)).toEqual({ width: 480, height: 360 });
    expect(computeTargetDimensions(2400, 1800, 960)).toEqual({ width: 960, height: 720 });
    expect(computeTargetDimensions(2400, 1800, 1600)).toEqual({ width: 1600, height: 1200 });
    // Never upscales
    expect(computeTargetDimensions(800, 600, 1600)).toEqual({ width: 800, height: 600 });

    const og = computeOgCropRect(1600, 1200);
    expect(og.dw).toBe(1200);
    expect(og.dh).toBe(630);
    expect(og.sw).toBe(1600);
    expect(og.sh).toBe(840);
    expect(og.sy).toBe(180);
  });

  it('signs and verifies upload tokens, rejecting tampered and expired tokens', async () => {
    const secret = 'test-secret';
    const now = Math.floor(Date.now() / 1000);
    const token = await signUploadToken(
      { lid: 'l1', pid: 'p1', variant: '960', uid: 'u1', exp: now + 60 },
      secret
    );
    const verified = await verifyUploadToken(token, secret, now);
    expect(verified.lid).toBe('l1');
    expect(verified.variant).toBe('960');

    await expect(verifyUploadToken(`${token}x`, secret, now)).rejects.toThrow(PhotoError);
    await expect(verifyUploadToken(token, secret, now + 120)).rejects.toThrow(PhotoError);
  });

  it('uploads 4 WebP variants to R2, tracks storage counter, registers/reorders/deletes, and bumps cache for active listings', async () => {
    const { db, sqlite } = createTestDb();
    const { bucket, store } = createMockR2Bucket();
    const secret = 'test-secret';

    const signed = await createUploadTokens(db, 'l1', landlordUser, { secret });
    expect(Object.keys(signed.uploads)).toEqual([...PHOTO_VARIANTS]);

    // Reject non-WebP and oversized uploads
    await expect(
      handleR2Upload(db, bucket, signed.uploads['480'].token, landlordUser, 'image/jpeg', new Uint8Array([1, 2]), secret)
    ).rejects.toThrow(PhotoError);
    await expect(
      handleR2Upload(
        db,
        bucket,
        signed.uploads['480'].token,
        landlordUser,
        'image/webp',
        new Uint8Array(PHOTO_MAX_UPLOAD_BYTES + 1),
        secret
      )
    ).rejects.toThrow(PhotoError);

    // Upload all 4 variants
    const sampleBytes = new Uint8Array(1000).fill(7);
    for (const v of PHOTO_VARIANTS) {
      await handleR2Upload(db, bucket, signed.uploads[v].token, landlordUser, 'image/webp', sampleBytes, secret);
    }
    expect(store.size).toBe(4);
    expect(await getR2StorageBytes(db)).toBe(4000);

    // Register photo 1 (auto-cover)
    const now = Math.floor(Date.now() / 1000);
    const reg1 = await registerListingPhoto(db, 'l1', landlordUser, {
      photo_id: signed.photo_id,
      r2_key_base: signed.r2_key_base,
      width: 1600,
      height: 1200,
      captured_at: now - 3600,
      captured_at_source: 'exif',
      dhash: '0123456789abcdef',
    });
    expect(reg1.photo.is_cover).toBe(true);

    // Draft mutation should NOT bump cache_version
    expect((await getCacheVersionState(db)).global).toBe(1);

    // Register photo 2
    const signed2 = await createUploadTokens(db, 'l1', landlordUser, { secret });
    const reg2 = await registerListingPhoto(db, 'l1', landlordUser, {
      photo_id: signed2.photo_id,
      r2_key_base: signed2.r2_key_base,
      width: 1200,
      height: 900,
      captured_at: now - 7200,
      captured_at_source: 'manual',
      dhash: 'fedcba9876543210',
    });
    expect(reg2.photo.is_cover).toBe(false);

    // Update manual captured_at
    const updated = await updateListingPhoto(db, 'l1', signed2.photo_id, landlordUser, {
      captured_at: now - 1000,
      captured_at_source: 'manual',
    });
    expect(updated.photo.captured_at).toBe(now - 1000);

    // Reorder & set photo 2 as cover
    const reordered = await reorderListingPhotos(db, 'l1', landlordUser, {
      photo_ids: [signed2.photo_id, signed.photo_id],
      cover_photo_id: signed2.photo_id,
    });
    expect(reordered.photos[0]?.id).toBe(signed2.photo_id);
    expect(reordered.photos[0]?.is_cover).toBe(true);

    // Mark listing active -> deleting photo 1 should bump cache_version & free 4000 bytes
    sqlite.prepare(`UPDATE listings SET status = 'active' WHERE id = 'l1'`).run();
    await deleteListingPhoto(db, 'l1', signed.photo_id, landlordUser, bucket);
    expect(store.size).toBe(0);
    expect(await getR2StorageBytes(db)).toBe(0);
    expect((await listListingPhotos(db, 'l1')).length).toBe(1);

    const cacheAfter = await getCacheVersionState(db);
    expect(cacheAfter.global).toBeGreaterThanOrEqual(2);
    expect(cacheAfter.areas['binh-thanh']).toBeGreaterThanOrEqual(1);
  });
});
