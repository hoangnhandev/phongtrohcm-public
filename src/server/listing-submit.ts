import { and, count, eq, gte, inArray, isNull } from 'drizzle-orm';
import type { Database } from '@/db';
import { landlordProfiles, listings, moderationFlags, users } from '@/db/schema';
import { bumpCacheVersion } from '@/lib/cache-version';
import type { AutoFlagResult } from '@/lib/moderation-flags';
import { PHOTO_MIN_COUNT } from '@/lib/photo-pipeline';
import { listingSlugFromTitle } from '@/lib/slug';
import type { SessionUser } from '@/server/auth';
import { recordAuditLog, runAutoModerationForListing } from '@/server/moderation';
import { listListingPhotos } from '@/server/photos';
import { DraftError, getDraftById } from '@/server/post-drafts';

export interface SubmitListingResult {
  listing: {
    id: string;
    public_id: string;
    status: 'pending' | 'rejected';
    risk_score: number;
  };
  flags: AutoFlagResult[];
  notices: string[];
}

export async function submitListingDraft(params: {
  db: Database;
  listingId: string;
  user: SessionUser;
  committed: boolean;
}): Promise<SubmitListingResult> {
  const { db, listingId, user, committed } = params;

  if (!committed) {
    throw new DraftError(
      'COMMITMENT_REQUIRED',
      400,
      'Vui lòng tick xác nhận cam kết thông tin và ảnh là thật trước khi gửi duyệt.'
    );
  }

  if (!user.phone_verified_at && user.role !== 'admin') {
    throw new DraftError(
      'PHONE_VERIFICATION_REQUIRED',
      403,
      'Vui lòng xác minh số điện thoại một lần trước khi gửi duyệt tin.'
    );
  }

  const draft = await getDraftById(db, listingId, user);
  if (!draft) {
    throw new DraftError('DRAFT_NOT_FOUND', 404, 'Không tìm thấy tin nháp.');
  }

  if (draft.status === 'admin_hidden') {
    throw new DraftError(
      'ADMIN_HIDDEN',
      403,
      'Tin đã bị quản trị viên ẩn. Liên hệ quản trị viên để được xem lại.'
    );
  }

  // Validate all required steps (steps 1..4)
  if (!draft.title || draft.title.trim().length < 10) {
    throw new DraftError(
      'STEP1_INCOMPLETE',
      400,
      'Bước 1 (Thông tin) chưa đầy đủ: tiêu đề cần ít nhất 10 ký tự.'
    );
  }
  if (!draft.area_m2 || draft.area_m2 <= 0) {
    throw new DraftError(
      'STEP1_INCOMPLETE',
      400,
      'Bước 1 (Thông tin) chưa đầy đủ: vui lòng nhập diện tích phòng.'
    );
  }
  if (!draft.area_id || !draft.ward_id || !draft.street?.trim()) {
    throw new DraftError(
      'STEP2_INCOMPLETE',
      400,
      'Bước 2 (Vị trí) chưa đầy đủ: vui lòng chọn phường/quận và nhập tên đường.'
    );
  }
  if (!draft.price_month || draft.price_month <= 0 || !draft.costs) {
    throw new DraftError(
      'STEP3_INCOMPLETE',
      400,
      'Bước 3 (Chi phí) chưa đầy đủ: vui lòng nhập giá thuê và đủ 5 khoản chi phí.'
    );
  }

  const photos = await listListingPhotos(db, draft.id);
  if (photos.length < PHOTO_MIN_COUNT) {
    throw new DraftError(
      'STEP4_INCOMPLETE',
      400,
      `Bước 4 (Ảnh) cần tối thiểu ${PHOTO_MIN_COUNT} ảnh trước khi gửi duyệt.`
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const oneDayAgo = now - 24 * 60 * 60;

  const [userRow] = await db
    .select({ created_at: users.created_at, phone_e164: users.phone_e164 })
    .from(users)
    .where(eq(users.id, user.id))
    .limit(1);

  const [burstRow] = await db
    .select({ total: count() })
    .from(listings)
    .where(
      and(
        eq(listings.landlord_id, user.id),
        inArray(listings.status, ['pending', 'active']),
        gte(listings.updated_at, oneDayAgo)
      )
    );

  const evaluation = await runAutoModerationForListing(db, {
    listingId: draft.id,
    landlordId: user.id,
    userCreatedAtSec: userRow?.created_at ?? now,
    userPhoneE164: userRow?.phone_e164 ?? null,
    recentSubmissions24h: Number(burstRow?.total ?? 0) + 1,
    title: draft.title,
    description: draft.description,
    type: draft.type,
    priceMonth: draft.price_month,
    wardId: draft.ward_id,
    areaId: draft.area_id,
    geoMismatchM: draft.geo_mismatch ? 2500 : 0,
    listingPhotos: photos.map((p) => ({
      id: p.id,
      is_cover: p.is_cover,
      captured_at: p.captured_at,
      dhash: p.dhash,
    })),
  });

  const wasActive = draft.status === 'active';
  const nextStatus: 'pending' | 'rejected' = evaluation.autoReject ? 'rejected' : 'pending';

  await db
    .update(listings)
    .set({
      title: evaluation.sanitizedTitle,
      slug: listingSlugFromTitle(evaluation.sanitizedTitle, draft.public_id),
      description: evaluation.sanitizedDescription,
      status: nextStatus,
      risk_score: evaluation.riskScore,
      available_confirmed_at: now,
      updated_at: now,
    })
    .where(eq(listings.id, draft.id));

  // Clear any prior open CHANGES_REQUESTED flags now that the landlord resubmitted
  await db
    .update(moderationFlags)
    .set({ resolved_at: now, updated_at: now })
    .where(
      and(
        eq(moderationFlags.listing_id, draft.id),
        eq(moderationFlags.code, 'CHANGES_REQUESTED'),
        isNull(moderationFlags.resolved_at)
      )
    );

  // Ensure the landlord profile exists so public pages route contacts to the
  // landlord's own verified phone (D15). Never overwrite a call_phone the
  // landlord set themselves.
  if (user.phone_e164 && user.phone_verified_at) {
    const nowProfile = Math.floor(Date.now() / 1000);
    const existingProfile = await db
      .select({ user_id: landlordProfiles.user_id })
      .from(landlordProfiles)
      .where(eq(landlordProfiles.user_id, user.id))
      .get();
    if (!existingProfile) {
      await db.insert(landlordProfiles).values({
        user_id: user.id,
        public_name: user.display_name?.trim() || 'Chủ nhà',
        call_phone: user.phone_e164,
        zalo_phone: user.phone_e164,
        verified_level: 'none',
        is_demo: false,
        created_at: nowProfile,
        updated_at: nowProfile,
      });
    }
  }

  await recordAuditLog(db, {
    actorUserId: user.id,
    action: evaluation.autoReject ? 'listing.auto_reject_blocklist' : 'listing.submit',
    entity: 'listing',
    entityId: draft.id,
    diff: {
      from_status: draft.status,
      to_status: nextStatus,
      risk_score: evaluation.riskScore,
      flag_codes: evaluation.flags.map((f) => f.code),
    },
  });

  if (wasActive) {
    await bumpCacheVersion(db, { areaId: draft.area_id });
  }

  return {
    listing: {
      id: draft.id,
      public_id: draft.public_id,
      status: nextStatus,
      risk_score: evaluation.riskScore,
    },
    flags: evaluation.flags,
    notices: evaluation.notices,
  };
}
