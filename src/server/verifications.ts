import { desc, eq } from 'drizzle-orm';
import type { Database } from '@/db';
import { verifications } from '@/db/schema';
import { newId } from '@/lib/id';

export const VERIFICATION_TYPES = ['cccd', 'ownership', 'deposit_account'] as const;
export type VerificationUploadType = (typeof VERIFICATION_TYPES)[number];

export const VERIFICATION_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export interface VerificationSummaryItem {
  id: string;
  type: VerificationUploadType | 'site_visit';
  status: 'pending' | 'approved' | 'rejected';
  created_at: number;
}

export class VerificationError extends Error {
  status: number;
  code: string;
  message_vi: string;

  constructor(status: number, code: string, message_vi: string) {
    super(message_vi);
    this.status = status;
    this.code = code;
    this.message_vi = message_vi;
  }
}

export function isVerificationUploadType(raw: unknown): raw is VerificationUploadType {
  return typeof raw === 'string' && (VERIFICATION_TYPES as readonly string[]).includes(raw);
}

export function buildPrivateVerificationKey(
  userId: string,
  verificationId: string,
  ext: string
): string {
  return `private/v/${userId}/${verificationId}.${ext}`;
}

export async function listUserVerifications(
  db: Database,
  userId: string
): Promise<VerificationSummaryItem[]> {
  const rows = await db
    .select({
      id: verifications.id,
      type: verifications.type,
      status: verifications.status,
      created_at: verifications.created_at,
    })
    .from(verifications)
    .where(eq(verifications.user_id, userId))
    .orderBy(desc(verifications.created_at));

  return rows;
}

export async function uploadVerificationDoc(params: {
  db: Database;
  bucket: R2Bucket | undefined;
  userId: string;
  type: unknown;
  file: File | null;
}): Promise<VerificationSummaryItem> {
  const { db, bucket, userId, type, file } = params;

  if (!isVerificationUploadType(type)) {
    throw new VerificationError(
      400,
      'INVALID_VERIFICATION_TYPE',
      'Loại giấy tờ xác minh không hợp lệ.'
    );
  }

  if (!file || typeof file.arrayBuffer !== 'function' || file.size <= 0) {
    throw new VerificationError(400, 'MISSING_FILE', 'Vui lòng chọn tệp giấy tờ để tải lên.');
  }

  if (file.size > VERIFICATION_MAX_BYTES) {
    throw new VerificationError(
      400,
      'FILE_TOO_LARGE',
      'Tệp giấy tờ vượt quá 10 MB. Vui lòng chọn tệp nhỏ hơn.'
    );
  }

  const contentType = (file.type || '').toLowerCase().trim();
  const ext = ALLOWED_MIME_EXT[contentType];
  if (!ext) {
    throw new VerificationError(
      400,
      'UNSUPPORTED_FILE_TYPE',
      'Chỉ hỗ trợ ảnh JPG, PNG, WebP hoặc tệp PDF.'
    );
  }

  const id = newId();
  const fileKey = buildPrivateVerificationKey(userId, id, ext);
  const now = Math.floor(Date.now() / 1000);

  if (bucket) {
    const bytes = await file.arrayBuffer();
    await bucket.put(fileKey, bytes, {
      httpMetadata: {
        contentType,
      },
      customMetadata: {
        userId,
        type,
      },
    });
  }

  await db.insert(verifications).values({
    id,
    user_id: userId,
    type,
    status: 'pending',
    file_key: fileKey,
    created_at: now,
    updated_at: now,
  });

  return {
    id,
    type,
    status: 'pending',
    created_at: now,
  };
}
