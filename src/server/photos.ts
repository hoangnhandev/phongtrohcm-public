import { and, asc, eq } from 'drizzle-orm';
import type { Database } from '@/db';
import { areas, listings, photos, settings } from '@/db/schema';
import { bumpCacheVersion } from '@/lib/cache-version';
import { newId } from '@/lib/id';
import {
  buildPhotoUrls,
  PHOTO_MAX_COUNT,
  PHOTO_MAX_UPLOAD_BYTES,
  PHOTO_VARIANTS,
  type CapturedAtSource,
  type DraftPhotoDto,
  type PhotoVariant,
} from '@/lib/photo-pipeline';
import type { SessionUser } from '@/server/auth';
import { DraftError, ensureEditableAndDemoteIfLive } from '@/server/post-drafts';

export const R2_STORAGE_SETTINGS_KEY = 'r2_storage_bytes';
export const UPLOAD_TOKEN_TTL_SEC = 300; // 5 minutes
const DEV_FALLBACK_UPLOAD_SECRET = 'phongtrohcm-local-upload-signing-secret';

export class PhotoError extends Error {
  readonly code: string;
  readonly status: 400 | 401 | 403 | 404 | 409 | 413;
  readonly message_vi: string;

  constructor(code: string, status: 400 | 401 | 403 | 404 | 409 | 413, message_vi: string) {
    super(message_vi);
    this.code = code;
    this.status = status;
    this.message_vi = message_vi;
  }
}

export interface UploadTokenPayload {
  lid: string;
  pid: string;
  variant: PhotoVariant;
  uid: string;
  exp: number;
}

export interface SignedUploadTarget {
  variant: PhotoVariant;
  token: string;
  url: string;
  key: string;
  expires_at: number;
}

export interface SignUploadResult {
  photo_id: string;
  r2_key_base: string;
  uploads: Record<PhotoVariant, SignedUploadTarget>;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function signHmacSha256(data: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return toBase64Url(new Uint8Array(sig));
}

export function resolveUploadSigningSecret(envSecret?: string): string {
  return envSecret?.trim() || DEV_FALLBACK_UPLOAD_SECRET;
}

export async function signUploadToken(
  payload: UploadTokenPayload,
  secret: string
): Promise<string> {
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await signHmacSha256(encoded, secret);
  return `${encoded}.${sig}`;
}

export async function verifyUploadToken(
  token: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<UploadTokenPayload> {
  const parts = token.split('.');
  const encoded = parts[0];
  const sig = parts[1];
  if (parts.length !== 2 || !encoded || !sig) {
    throw new PhotoError('INVALID_TOKEN', 401, 'Mã tải ảnh không hợp lệ.');
  }
  const expectedSig = await signHmacSha256(encoded, secret);
  if (sig !== expectedSig) {
    throw new PhotoError('INVALID_TOKEN', 401, 'Chữ ký tải ảnh không hợp lệ.');
  }
  let payload: UploadTokenPayload;
  try {
    const raw = new TextDecoder().decode(fromBase64Url(encoded));
    payload = JSON.parse(raw) as UploadTokenPayload;
  } catch {
    throw new PhotoError('INVALID_TOKEN', 401, 'Mã tải ảnh bị hỏng.');
  }
  if (
    !payload ||
    typeof payload.lid !== 'string' ||
    typeof payload.pid !== 'string' ||
    typeof payload.uid !== 'string' ||
    typeof payload.exp !== 'number' ||
    !PHOTO_VARIANTS.includes(payload.variant)
  ) {
    throw new PhotoError('INVALID_TOKEN', 401, 'Thông tin tải ảnh không hợp lệ.');
  }
  if (payload.exp < nowSec) {
    throw new PhotoError('TOKEN_EXPIRED', 401, 'Phiên tải ảnh đã hết hạn. Vui lòng thử lại.');
  }
  return payload;
}

function canManageListing(
  row: { landlord_id: string | null; created_by: string },
  user: SessionUser
): boolean {
  if (user.role === 'admin') return true;
  return row.landlord_id === user.id || row.created_by === user.id;
}

async function getOwnedListing(db: Database, listingId: string, user: SessionUser) {
  const rows = await db
    .select({
      id: listings.id,
      status: listings.status,
      area_id: listings.area_id,
      landlord_id: listings.landlord_id,
      created_by: listings.created_by,
      owner_kind: listings.owner_kind,
    })
    .from(listings)
    .where(eq(listings.id, listingId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new PhotoError('NOT_FOUND', 404, 'Không tìm thấy tin đăng.');
  }
  if (!canManageListing(row, user)) {
    throw new PhotoError('FORBIDDEN', 403, 'Anh chị không có quyền thao tác với tin này.');
  }
  return row;
}

async function ensurePhotoListingEditable(
  db: Database,
  listing: { id: string; status: string; area_id: string },
  user: SessionUser,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<void> {
  try {
    await ensureEditableAndDemoteIfLive(db, listing, user, nowSec);
  } catch (err) {
    if (err instanceof DraftError) {
      throw new PhotoError(err.code, err.status, err.message_vi);
    }
    throw err;
  }
}

async function maybeBumpCacheForLiveListing(
  db: Database,
  listing: { status: string; area_id: string }
): Promise<void> {
  if (listing.status !== 'active') return;
  const areaRows = await db
    .select({ slug: areas.slug })
    .from(areas)
    .where(eq(areas.id, listing.area_id))
    .limit(1);
  await bumpCacheVersion(db, { areaId: areaRows[0]?.slug });
}

export async function getR2StorageBytes(db: Database): Promise<number> {
  const rows = await db
    .select({ value_json: settings.value_json })
    .from(settings)
    .where(eq(settings.key, R2_STORAGE_SETTINGS_KEY))
    .limit(1);
  const raw = rows[0]?.value_json;
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw) as { total_bytes?: unknown };
    return typeof parsed.total_bytes === 'number' && Number.isFinite(parsed.total_bytes)
      ? Math.max(0, Math.floor(parsed.total_bytes))
      : 0;
  } catch {
    return 0;
  }
}

export async function adjustR2StorageBytes(db: Database, deltaBytes: number): Promise<number> {
  const current = await getR2StorageBytes(db);
  const next = Math.max(0, current + Math.trunc(deltaBytes));
  const now = Math.floor(Date.now() / 1000);
  const valueJson = JSON.stringify({ total_bytes: next, updated_at: now });

  await db
    .insert(settings)
    .values({
      key: R2_STORAGE_SETTINGS_KEY,
      value_json: valueJson,
      created_at: now,
      updated_at: now,
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: {
        value_json: valueJson,
        updated_at: now,
      },
    });

  return next;
}

function toPhotoDto(row: typeof photos.$inferSelect): DraftPhotoDto {
  const urls = buildPhotoUrls(row.r2_key_base);
  return {
    id: row.id,
    listing_id: row.listing_id,
    r2_key_base: row.r2_key_base,
    ...urls,
    width: row.width,
    height: row.height,
    sort: row.sort,
    captured_at: row.captured_at,
    captured_at_source: row.captured_at_source as CapturedAtSource,
    dhash: row.dhash,
    is_cover: Boolean(row.is_cover),
    alt: row.alt ?? null,
  };
}

export async function listListingPhotos(db: Database, listingId: string): Promise<DraftPhotoDto[]> {
  const rows = await db
    .select()
    .from(photos)
    .where(eq(photos.listing_id, listingId))
    .orderBy(asc(photos.sort), asc(photos.created_at));
  return rows.map(toPhotoDto);
}

export async function createUploadTokens(
  db: Database,
  listingId: string,
  user: SessionUser,
  options: { photo_id?: string; variants?: readonly PhotoVariant[]; secret: string }
): Promise<SignUploadResult> {
  await getOwnedListing(db, listingId, user);

  const existing = await db
    .select({ id: photos.id })
    .from(photos)
    .where(eq(photos.listing_id, listingId));
  if (existing.length >= PHOTO_MAX_COUNT) {
    throw new PhotoError(
      'PHOTO_LIMIT_REACHED',
      400,
      `Mỗi tin đăng chỉ được tải tối đa ${PHOTO_MAX_COUNT} ảnh.`
    );
  }

  const photoId = options.photo_id?.trim() || newId();
  const r2KeyBase = `l/${listingId}/${photoId}`;
  const variants = options.variants?.length ? options.variants : PHOTO_VARIANTS;
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + UPLOAD_TOKEN_TTL_SEC;

  const uploads = {} as Record<PhotoVariant, SignedUploadTarget>;
  for (const variant of variants) {
    const token = await signUploadToken(
      {
        lid: listingId,
        pid: photoId,
        variant,
        uid: user.id,
        exp: expiresAt,
      },
      options.secret
    );
    uploads[variant] = {
      variant,
      token,
      url: `/api/v1/uploads/${token}`,
      key: `${r2KeyBase}-${variant}.webp`,
      expires_at: expiresAt,
    };
  }

  return {
    photo_id: photoId,
    r2_key_base: r2KeyBase,
    uploads,
  };
}

export async function handleR2Upload(
  db: Database,
  bucket: R2Bucket | undefined,
  token: string,
  user: SessionUser,
  contentType: string,
  bodyBytes: Uint8Array,
  secret: string
): Promise<{ key: string; size_bytes: number; total_storage_bytes: number }> {
  const payload = await verifyUploadToken(token, secret);
  if (payload.uid !== user.id && user.role !== 'admin') {
    throw new PhotoError('FORBIDDEN', 403, 'Không thể sử dụng mã tải ảnh của người dùng khác.');
  }
  const normalizedType = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (normalizedType !== 'image/webp') {
    throw new PhotoError('INVALID_CONTENT_TYPE', 400, 'Chỉ chấp nhận ảnh định dạng WebP.');
  }
  if (bodyBytes.byteLength === 0) {
    throw new PhotoError('EMPTY_FILE', 400, 'Tệp ảnh rỗng.');
  }
  if (bodyBytes.byteLength > PHOTO_MAX_UPLOAD_BYTES) {
    throw new PhotoError('FILE_TOO_LARGE', 413, 'Kích thước ảnh vượt quá giới hạn 8 MB.');
  }

  const key = `l/${payload.lid}/${payload.pid}-${payload.variant}.webp`;
  if (bucket) {
    await bucket.put(key, bodyBytes, {
      httpMetadata: {
        contentType: 'image/webp',
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });
  }

  const totalStorageBytes = await adjustR2StorageBytes(db, bodyBytes.byteLength);
  return {
    key,
    size_bytes: bodyBytes.byteLength,
    total_storage_bytes: totalStorageBytes,
  };
}

export async function registerListingPhoto(
  db: Database,
  listingId: string,
  user: SessionUser,
  input: {
    photo_id: string;
    r2_key_base: string;
    width: number;
    height: number;
    captured_at: number;
    captured_at_source: CapturedAtSource;
    dhash: string;
    is_cover?: boolean;
    alt?: string | null;
  }
): Promise<{ photo: DraftPhotoDto; photos: DraftPhotoDto[] }> {
  const listing = await getOwnedListing(db, listingId, user);
  await ensurePhotoListingEditable(db, listing, user);
  const expectedBase = `l/${listingId}/${input.photo_id}`;
  if (input.r2_key_base !== expectedBase) {
    throw new PhotoError('INVALID_KEY', 400, 'Khóa lưu trữ ảnh không khớp với tin đăng.');
  }

  const existing = await listListingPhotos(db, listingId);
  if (existing.length >= PHOTO_MAX_COUNT) {
    throw new PhotoError(
      'PHOTO_LIMIT_REACHED',
      400,
      `Mỗi tin đăng chỉ được tải tối đa ${PHOTO_MAX_COUNT} ảnh.`
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const isCover = input.is_cover === true || existing.length === 0;
  const nextSort = existing.length;

  if (isCover && existing.length > 0) {
    await db
      .update(photos)
      .set({ is_cover: false, updated_at: now })
      .where(eq(photos.listing_id, listingId));
  }

  const source: CapturedAtSource =
    user.role === 'admin' && listing.owner_kind === 'partner' && input.captured_at_source !== 'exif'
      ? 'admin'
      : input.captured_at_source;

  await db.insert(photos).values({
    id: input.photo_id,
    listing_id: listingId,
    r2_key_base: input.r2_key_base,
    width: input.width,
    height: input.height,
    sort: nextSort,
    captured_at: input.captured_at,
    captured_at_source: source,
    uploaded_by: user.id,
    dhash: input.dhash.toLowerCase(),
    is_cover: isCover,
    alt: input.alt ?? null,
    created_at: now,
    updated_at: now,
  });

  await db
    .update(listings)
    .set({ updated_at: now })
    .where(eq(listings.id, listingId));

  await maybeBumpCacheForLiveListing(db, listing);

  const allPhotos = await listListingPhotos(db, listingId);
  const created = allPhotos.find((p) => p.id === input.photo_id) ?? allPhotos[allPhotos.length - 1];
  if (!created) {
    throw new PhotoError('NOT_FOUND', 404, 'Không tìm thấy ảnh vừa lưu.');
  }
  return { photo: created, photos: allPhotos };
}

export async function updateListingPhoto(
  db: Database,
  listingId: string,
  photoId: string,
  user: SessionUser,
  input: {
    captured_at?: number;
    captured_at_source?: CapturedAtSource;
    is_cover?: boolean;
    alt?: string | null;
  }
): Promise<{ photo: DraftPhotoDto; photos: DraftPhotoDto[] }> {
  const listing = await getOwnedListing(db, listingId, user);
  await ensurePhotoListingEditable(db, listing, user);
  const existingRows = await db
    .select()
    .from(photos)
    .where(and(eq(photos.id, photoId), eq(photos.listing_id, listingId)))
    .limit(1);

  if (!existingRows[0]) {
    throw new PhotoError('NOT_FOUND', 404, 'Không tìm thấy ảnh.');
  }

  const now = Math.floor(Date.now() / 1000);
  if (input.is_cover === true) {
    await db
      .update(photos)
      .set({ is_cover: false, updated_at: now })
      .where(eq(photos.listing_id, listingId));
  }

  await db
    .update(photos)
    .set({
      captured_at: input.captured_at ?? existingRows[0].captured_at,
      captured_at_source: input.captured_at_source ?? existingRows[0].captured_at_source,
      is_cover: input.is_cover ?? existingRows[0].is_cover,
      alt: input.alt !== undefined ? input.alt : existingRows[0].alt,
      updated_at: now,
    })
    .where(and(eq(photos.id, photoId), eq(photos.listing_id, listingId)));

  await db.update(listings).set({ updated_at: now }).where(eq(listings.id, listingId));
  await maybeBumpCacheForLiveListing(db, listing);

  const allPhotos = await listListingPhotos(db, listingId);
  const updated = allPhotos.find((p) => p.id === photoId)!;
  return { photo: updated, photos: allPhotos };
}

export async function reorderListingPhotos(
  db: Database,
  listingId: string,
  user: SessionUser,
  input: { photo_ids?: string[]; cover_photo_id?: string }
): Promise<{ photos: DraftPhotoDto[] }> {
  const listing = await getOwnedListing(db, listingId, user);
  await ensurePhotoListingEditable(db, listing, user);
  const existing = await listListingPhotos(db, listingId);
  if (existing.length === 0) {
    return { photos: [] };
  }

  const now = Math.floor(Date.now() / 1000);
  const existingIds = new Set(existing.map((p) => p.id));

  if (input.photo_ids && input.photo_ids.length > 0) {
    const validIds = input.photo_ids.filter((id) => existingIds.has(id));
    const remaining = existing.map((p) => p.id).filter((id) => !validIds.includes(id));
    const ordered = [...validIds, ...remaining];
    for (let i = 0; i < ordered.length; i++) {
      const pid = ordered[i];
      if (!pid) continue;
      await db
        .update(photos)
        .set({ sort: i, updated_at: now })
        .where(and(eq(photos.id, pid), eq(photos.listing_id, listingId)));
    }
  }

  if (input.cover_photo_id && existingIds.has(input.cover_photo_id)) {
    await db
      .update(photos)
      .set({ is_cover: false, updated_at: now })
      .where(eq(photos.listing_id, listingId));
    await db
      .update(photos)
      .set({ is_cover: true, updated_at: now })
      .where(and(eq(photos.id, input.cover_photo_id), eq(photos.listing_id, listingId)));
  }

  await db.update(listings).set({ updated_at: now }).where(eq(listings.id, listingId));
  await maybeBumpCacheForLiveListing(db, listing);

  return { photos: await listListingPhotos(db, listingId) };
}

export async function deleteListingPhoto(
  db: Database,
  listingId: string,
  photoId: string,
  user: SessionUser,
  bucket: R2Bucket | undefined
): Promise<{ deleted_id: string; photos: DraftPhotoDto[] }> {
  const listing = await getOwnedListing(db, listingId, user);
  await ensurePhotoListingEditable(db, listing, user);
  const existingRows = await db
    .select()
    .from(photos)
    .where(and(eq(photos.id, photoId), eq(photos.listing_id, listingId)))
    .limit(1);

  const target = existingRows[0];
  if (!target) {
    throw new PhotoError('NOT_FOUND', 404, 'Không tìm thấy ảnh cần xóa.');
  }

  // Delete R2 objects and sum freed bytes
  let freedBytes = 0;
  if (bucket) {
    const keys = PHOTO_VARIANTS.map((v) => `${target.r2_key_base}-${v}.webp`);
    for (const key of keys) {
      try {
        const head = await bucket.head(key);
        if (head?.size) freedBytes += head.size;
        await bucket.delete(key);
      } catch {
        // Best-effort cleanup
      }
    }
  }

  await db
    .delete(photos)
    .where(and(eq(photos.id, photoId), eq(photos.listing_id, listingId)));

  if (freedBytes > 0) {
    await adjustR2StorageBytes(db, -freedBytes);
  }

  const remaining = await listListingPhotos(db, listingId);
  const now = Math.floor(Date.now() / 1000);

  // Re-index sort and ensure one cover remains
  for (let i = 0; i < remaining.length; i++) {
    const p = remaining[i];
    if (!p) continue;
    const shouldBeCover = target.is_cover ? i === 0 : p.is_cover;
    if (p.sort !== i || p.is_cover !== shouldBeCover) {
      await db
        .update(photos)
        .set({ sort: i, is_cover: shouldBeCover, updated_at: now })
        .where(and(eq(photos.id, p.id), eq(photos.listing_id, listingId)));
    }
  }

  await db.update(listings).set({ updated_at: now }).where(eq(listings.id, listingId));
  await maybeBumpCacheForLiveListing(db, listing);

  return {
    deleted_id: photoId,
    photos: await listListingPhotos(db, listingId),
  };
}
