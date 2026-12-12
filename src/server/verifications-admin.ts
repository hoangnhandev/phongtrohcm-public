import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import type { Database } from '@/db';
import {
  auditLog,
  blocklist,
  landlordProfiles,
  listings,
  photos,
  sessions,
  users,
  verifications,
} from '@/db/schema';
import {
  evaluateOwnerVerification,
  evaluateSiteVisit,
  type OwnerVerificationResult,
  type SiteVisitStatus,
  type UserAccountStatus,
  type VerificationRecord,
} from '@/lib/badges';
import { bumpCacheVersion } from '@/lib/cache-version';
import { newId } from '@/lib/id';
import { guessMediaContentType } from '@/lib/media';
import {
  buildSignedVerificationUrl,
  signPrivateDocToken,
  verifyPrivateDocToken,
} from '@/lib/signed-url';
import type { SessionUser } from '@/server/auth';

export class AdminVerificationError extends Error {
  status: 400 | 403 | 404 | 410;
  code: string;
  message_vi: string;

  constructor(status: 400 | 403 | 404 | 410, code: string, message_vi: string) {
    super(message_vi);
    this.status = status;
    this.code = code;
    this.message_vi = message_vi;
  }
}

async function writeAudit(
  db: Database,
  params: {
    actorUserId: string;
    actorIpHash: string;
    action: string;
    entity: string;
    entityId: string;
    diff: Record<string, unknown>;
    now: number;
  }
): Promise<void> {
  await db.insert(auditLog).values({
    id: `aud_${newId()}`,
    actor_user_id: params.actorUserId,
    actor_ip_hash: params.actorIpHash,
    action: params.action,
    entity: params.entity,
    entity_id: params.entityId,
    diff_json: JSON.stringify(params.diff),
    at: params.now,
    created_at: params.now,
    updated_at: params.now,
  });
}

async function getUserVerificationRecords(
  db: Database,
  userId: string
): Promise<VerificationRecord[]> {
  const rows = await db
    .select({
      id: verifications.id,
      type: verifications.type,
      status: verifications.status,
      checked_at: verifications.checked_at,
      account_name_matches: verifications.account_name_matches,
    })
    .from(verifications)
    .where(eq(verifications.user_id, userId))
    .orderBy(desc(verifications.created_at));
  return rows;
}

export async function recomputeLandlordVerifiedLevel(
  db: Database,
  userId: string,
  userStatus: UserAccountStatus,
  now: number
): Promise<OwnerVerificationResult> {
  const records = await getUserVerificationRecords(db, userId);
  const result = evaluateOwnerVerification(records, userStatus);

  const existingProfile = await db
    .select({ user_id: landlordProfiles.user_id })
    .from(landlordProfiles)
    .where(eq(landlordProfiles.user_id, userId))
    .get();

  if (existingProfile) {
    await db
      .update(landlordProfiles)
      .set({
        verified_level: result.verifiedLevel,
        updated_at: now,
      })
      .where(eq(landlordProfiles.user_id, userId));
  }

  return result;
}

export interface AdminLandlordListItem {
  id: string;
  display_name: string | null;
  public_name: string | null;
  phone_e164: string | null;
  status: UserAccountStatus;
  verified_level: 'none' | 'owner';
  pending_verifications: number;
  total_verifications: number;
  active_listings: number;
  total_listings: number;
  created_at: number;
}

export async function listAdminLandlords(
  db: Database,
  filters: { status?: string; verified?: string; q?: string } = {}
): Promise<{ items: AdminLandlordListItem[]; counts: { total: number; pending: number; verified: number; banned: number } }> {
  const userRows = await db
    .select({
      id: users.id,
      display_name: users.display_name,
      phone_e164: users.phone_e164,
      status: users.status,
      created_at: users.created_at,
    })
    .from(users)
    .where(eq(users.role, 'landlord'))
    .orderBy(desc(users.created_at));

  const profileRows = await db
    .select({
      user_id: landlordProfiles.user_id,
      public_name: landlordProfiles.public_name,
      verified_level: landlordProfiles.verified_level,
    })
    .from(landlordProfiles);
  const profileMap = new Map(profileRows.map((p) => [p.user_id, p]));

  const verifRows = await db
    .select({
      user_id: verifications.user_id,
      status: verifications.status,
    })
    .from(verifications);

  const verifCounts = new Map<string, { pending: number; total: number }>();
  for (const v of verifRows) {
    const entry = verifCounts.get(v.user_id) ?? { pending: 0, total: 0 };
    entry.total += 1;
    if (v.status === 'pending') entry.pending += 1;
    verifCounts.set(v.user_id, entry);
  }

  const listingRows = await db
    .select({
      landlord_id: listings.landlord_id,
      status: listings.status,
    })
    .from(listings)
    .where(eq(listings.owner_kind, 'self'));

  const listingCounts = new Map<string, { active: number; total: number }>();
  for (const l of listingRows) {
    if (!l.landlord_id) continue;
    const entry = listingCounts.get(l.landlord_id) ?? { active: 0, total: 0 };
    entry.total += 1;
    if (l.status === 'active') entry.active += 1;
    listingCounts.set(l.landlord_id, entry);
  }

  const allItems: AdminLandlordListItem[] = userRows.map((u) => {
    const profile = profileMap.get(u.id);
    const vc = verifCounts.get(u.id) ?? { pending: 0, total: 0 };
    const lc = listingCounts.get(u.id) ?? { active: 0, total: 0 };
    return {
      id: u.id,
      display_name: u.display_name,
      public_name: profile?.public_name ?? null,
      phone_e164: u.phone_e164,
      status: u.status,
      verified_level: profile?.verified_level ?? 'none',
      pending_verifications: vc.pending,
      total_verifications: vc.total,
      active_listings: lc.active,
      total_listings: lc.total,
      created_at: u.created_at,
    };
  });

  const counts = {
    total: allItems.length,
    pending: allItems.filter((i) => i.pending_verifications > 0).length,
    verified: allItems.filter((i) => i.verified_level === 'owner').length,
    banned: allItems.filter((i) => i.status === 'banned' || i.status === 'suspended').length,
  };

  let filtered = allItems;
  if (filters.status && ['active', 'suspended', 'banned'].includes(filters.status)) {
    filtered = filtered.filter((i) => i.status === filters.status);
  }
  if (filters.verified === 'owner') {
    filtered = filtered.filter((i) => i.verified_level === 'owner');
  } else if (filters.verified === 'pending') {
    filtered = filtered.filter((i) => i.pending_verifications > 0);
  }
  if (filters.q?.trim()) {
    const needle = filters.q.trim().toLowerCase();
    filtered = filtered.filter(
      (i) =>
        (i.display_name ?? '').toLowerCase().includes(needle) ||
        (i.public_name ?? '').toLowerCase().includes(needle) ||
        (i.phone_e164 ?? '').toLowerCase().includes(needle) ||
        i.id.toLowerCase().includes(needle)
    );
  }

  return { items: filtered, counts };
}

export async function getAdminLandlordDetail(
  db: Database,
  userId: string,
  signingSecret: string
) {
  const user = await db
    .select({
      id: users.id,
      display_name: users.display_name,
      phone_e164: users.phone_e164,
      phone_verified_at: users.phone_verified_at,
      role: users.role,
      status: users.status,
      zalo_id: users.zalo_id,
      last_login_at: users.last_login_at,
      created_at: users.created_at,
    })
    .from(users)
    .where(eq(users.id, userId))
    .get();

  if (!user) {
    throw new AdminVerificationError(404, 'NOT_FOUND', 'Không tìm thấy chủ nhà.');
  }

  const profile = await db
    .select()
    .from(landlordProfiles)
    .where(eq(landlordProfiles.user_id, userId))
    .get();

  const verifRows = await db
    .select()
    .from(verifications)
    .where(eq(verifications.user_id, userId))
    .orderBy(desc(verifications.created_at));

  const now = Math.floor(Date.now() / 1000);
  const verificationsWithUrls = await Promise.all(
    verifRows.map(async (v) => {
      const { token, expiresAt } = await signPrivateDocToken({
        verificationId: v.id,
        fileKey: v.file_key,
        secret: signingSecret,
        nowSec: now,
      });
      return {
        ...v,
        signed_url: buildSignedVerificationUrl(v.id, token),
        signed_expires_at: expiresAt,
      };
    })
  );

  const ownerVerification = evaluateOwnerVerification(verifRows, user.status);
  const siteVisit: SiteVisitStatus = evaluateSiteVisit(verifRows, now);

  const userListings = await db
    .select({
      id: listings.id,
      public_id: listings.public_id,
      slug: listings.slug,
      title: listings.title,
      status: listings.status,
      price_month: listings.price_month,
      is_managed: listings.is_managed,
      created_at: listings.created_at,
    })
    .from(listings)
    .where(eq(listings.landlord_id, userId))
    .orderBy(desc(listings.created_at));

  return {
    user,
    profile: profile ?? null,
    owner_verification: ownerVerification,
    site_visit: siteVisit,
    verifications: verificationsWithUrls,
    listings: userListings,
  };
}

export async function getAdminVerificationDetail(
  db: Database,
  verificationId: string,
  signingSecret: string,
  ttlSec?: number
) {
  const row = await db
    .select()
    .from(verifications)
    .where(eq(verifications.id, verificationId))
    .get();

  if (!row) {
    throw new AdminVerificationError(404, 'NOT_FOUND', 'Không tìm thấy giấy tờ xác minh.');
  }

  const { token, expiresAt } = await signPrivateDocToken({
    verificationId: row.id,
    fileKey: row.file_key,
    secret: signingSecret,
    ttlSec,
  });

  return {
    verification: row,
    signed_url: buildSignedVerificationUrl(row.id, token),
    signed_expires_at: expiresAt,
  };
}

export async function serveSignedVerificationFile(params: {
  db: Database;
  bucket: R2Bucket | undefined;
  verificationId: string;
  token: string;
  signingSecret: string;
  nowSec?: number;
}): Promise<Response> {
  const verified = await verifyPrivateDocToken(params.token, params.signingSecret, params.nowSec);
  if (!verified.ok) {
    if (verified.reason === 'expired') {
      throw new AdminVerificationError(
        410,
        'SIGNED_URL_EXPIRED',
        'Liên kết xem giấy tờ đã hết hạn. Vui lòng tải lại trang.'
      );
    }
    throw new AdminVerificationError(403, 'INVALID_SIGNATURE', 'Liên kết xem giấy tờ không hợp lệ.');
  }

  if (verified.payload.vid !== params.verificationId) {
    throw new AdminVerificationError(403, 'INVALID_SIGNATURE', 'Liên kết không khớp với giấy tờ.');
  }

  const row = await params.db
    .select({ id: verifications.id, file_key: verifications.file_key })
    .from(verifications)
    .where(eq(verifications.id, params.verificationId))
    .get();

  if (!row || row.file_key !== verified.payload.key) {
    throw new AdminVerificationError(404, 'NOT_FOUND', 'Không tìm thấy tệp giấy tờ.');
  }

  const headers = new Headers();
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Robots-Tag', 'noindex, nofollow');

  if (params.bucket) {
    const object = await params.bucket.get(row.file_key);
    if (object) {
      headers.set(
        'Content-Type',
        object.httpMetadata?.contentType ?? guessMediaContentType(row.file_key)
      );
      return new Response(object.body, { status: 200, headers });
    }
  }

  // Fallback for local/test environments when R2 object was not uploaded
  headers.set('Content-Type', 'text/plain; charset=utf-8');
  return new Response(`Private verification document (${row.id})`, { status: 200, headers });
}

export async function reviewAdminVerification(
  db: Database,
  params: {
    verificationId: string;
    admin: SessionUser;
    status: 'approved' | 'rejected';
    note?: string;
    accountNameMatches?: boolean;
    actorIpHash: string;
  }
) {
  const row = await db
    .select()
    .from(verifications)
    .where(eq(verifications.id, params.verificationId))
    .get();

  if (!row) {
    throw new AdminVerificationError(404, 'NOT_FOUND', 'Không tìm thấy giấy tờ xác minh.');
  }

  const user = await db
    .select({ id: users.id, status: users.status })
    .from(users)
    .where(eq(users.id, row.user_id))
    .get();

  if (!user) {
    throw new AdminVerificationError(404, 'NOT_FOUND', 'Không tìm thấy chủ nhà.');
  }

  const now = Math.floor(Date.now() / 1000);
  const nextAccountNameMatches =
    row.type === 'deposit_account'
      ? typeof params.accountNameMatches === 'boolean'
        ? params.accountNameMatches
        : row.account_name_matches
      : row.account_name_matches;

  await db
    .update(verifications)
    .set({
      status: params.status,
      checked_by: params.admin.id,
      checked_at: now,
      note: params.note?.trim() ? params.note.trim().slice(0, 500) : null,
      account_name_matches: nextAccountNameMatches,
      updated_at: now,
    })
    .where(eq(verifications.id, row.id));

  const ownerResult = await recomputeLandlordVerifiedLevel(db, user.id, user.status, now);

  await writeAudit(db, {
    actorUserId: params.admin.id,
    actorIpHash: params.actorIpHash,
    action: `verification_${params.status}`,
    entity: 'verification',
    entityId: row.id,
    diff: {
      user_id: user.id,
      type: row.type,
      from: row.status,
      to: params.status,
      account_name_matches: nextAccountNameMatches,
      verified_level: ownerResult.verifiedLevel,
      note: params.note?.trim() || null,
    },
    now,
  });

  await bumpCacheVersion(db);

  return {
    verification_id: row.id,
    status: params.status,
    checked_at: now,
    account_name_matches: nextAccountNameMatches,
    owner_verification: ownerResult,
  };
}

export async function recordAdminSiteVisit(
  db: Database,
  params: {
    userId: string;
    admin: SessionUser;
    note?: string;
    actorIpHash: string;
  }
) {
  const user = await db
    .select({ id: users.id, status: users.status })
    .from(users)
    .where(eq(users.id, params.userId))
    .get();

  if (!user) {
    throw new AdminVerificationError(404, 'NOT_FOUND', 'Không tìm thấy chủ nhà.');
  }

  const now = Math.floor(Date.now() / 1000);
  const id = `ver_${newId()}`;
  const fileKey = `private/v/${user.id}/site-visit-${id}.txt`;

  await db.insert(verifications).values({
    id,
    user_id: user.id,
    type: 'site_visit',
    status: 'approved',
    file_key: fileKey,
    checked_by: params.admin.id,
    checked_at: now,
    note: params.note?.trim() ? params.note.trim().slice(0, 500) : 'Đã khảo sát thực tế',
    account_name_matches: null,
    created_at: now,
    updated_at: now,
  });

  await writeAudit(db, {
    actorUserId: params.admin.id,
    actorIpHash: params.actorIpHash,
    action: 'site_visit_recorded',
    entity: 'verification',
    entityId: id,
    diff: { user_id: user.id, note: params.note?.trim() || null },
    now,
  });

  return {
    id,
    type: 'site_visit' as const,
    status: 'approved' as const,
    checked_at: now,
  };
}

export async function toggleAdminListingManaged(
  db: Database,
  params: {
    listingId: string;
    admin: SessionUser;
    isManaged: boolean;
    actorIpHash: string;
    nowSec?: number;
  }
) {
  const listing = await db
    .select({
      id: listings.id,
      owner_kind: listings.owner_kind,
      landlord_id: listings.landlord_id,
      is_managed: listings.is_managed,
      area_id: listings.area_id,
    })
    .from(listings)
    .where(eq(listings.id, params.listingId))
    .get();

  if (!listing) {
    throw new AdminVerificationError(404, 'NOT_FOUND', 'Không tìm thấy tin đăng.');
  }

  const now = params.nowSec ?? Math.floor(Date.now() / 1000);

  if (listing.owner_kind === 'self' && params.isManaged) {
    if (!listing.landlord_id) {
      throw new AdminVerificationError(
        400,
        'SITE_VISIT_REQUIRED',
        'Tin đăng không có thông tin chủ nhà để kiểm tra khảo sát thực tế.'
      );
    }
    const records = await getUserVerificationRecords(db, listing.landlord_id);
    const siteVisit = evaluateSiteVisit(records, now);
    if (!siteVisit.eligibleForToggle) {
      throw new AdminVerificationError(
        400,
        'SITE_VISIT_REQUIRED',
        'Cần có xác minh khảo sát thực tế (site_visit) được duyệt trong vòng 30 ngày gần đây.'
      );
    }
  }

  await db
    .update(listings)
    .set({
      is_managed: params.isManaged,
      updated_at: now,
    })
    .where(eq(listings.id, listing.id));

  await writeAudit(db, {
    actorUserId: params.admin.id,
    actorIpHash: params.actorIpHash,
    action: params.isManaged ? 'listing_managed_on' : 'listing_managed_off',
    entity: 'listing',
    entityId: listing.id,
    diff: { from: listing.is_managed, to: params.isManaged },
    now,
  });

  await bumpCacheVersion(db, { areaId: listing.area_id });

  return {
    listing_id: listing.id,
    is_managed: params.isManaged,
  };
}

async function addBlocklistIfMissing(
  db: Database,
  kind: 'phone' | 'bank_account' | 'dhash',
  value: string,
  reason: string,
  now: number
): Promise<boolean> {
  const trimmed = value.trim();
  if (!trimmed) return false;

  const existing = await db
    .select({ id: blocklist.id })
    .from(blocklist)
    .where(and(eq(blocklist.kind, kind), eq(blocklist.value, trimmed)))
    .get();

  if (existing) return false;

  await db.insert(blocklist).values({
    id: `blk_${newId()}`,
    kind,
    value: trimmed,
    reason: reason.slice(0, 300),
    created_at: now,
    updated_at: now,
  });
  return true;
}

export async function updateAdminLandlordStatus(
  db: Database,
  params: {
    userId: string;
    admin: SessionUser;
    status: UserAccountStatus;
    reason?: string;
    blockPhone?: boolean;
    blockBankAccount?: string;
    blockDhashes?: boolean;
    actorIpHash: string;
  }
) {
  const user = await db
    .select({
      id: users.id,
      phone_e164: users.phone_e164,
      role: users.role,
      status: users.status,
    })
    .from(users)
    .where(eq(users.id, params.userId))
    .get();

  if (!user) {
    throw new AdminVerificationError(404, 'NOT_FOUND', 'Không tìm thấy chủ nhà.');
  }

  if (user.role === 'admin') {
    throw new AdminVerificationError(
      403,
      'CANNOT_BAN_ADMIN',
      'Không thể khóa tài khoản quản trị viên.'
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const reason = params.reason?.trim() || `Admin cập nhật trạng thái: ${params.status}`;

  await db
    .update(users)
    .set({
      status: params.status,
      updated_at: now,
    })
    .where(eq(users.id, user.id));

  let archivedListings = 0;
  let blockedEntries = 0;

  if (params.status === 'banned' || params.status === 'suspended') {
    await db.delete(sessions).where(eq(sessions.user_id, user.id));
  }

  if (params.status === 'banned') {
    const userListings = await db
      .select({ id: listings.id, status: listings.status })
      .from(listings)
      .where(and(eq(listings.landlord_id, user.id), ne(listings.status, 'deleted')));

    const listingIds = userListings.map((l) => l.id);
    if (listingIds.length > 0) {
      await db
        .update(listings)
        .set({ status: 'archived', updated_at: now })
        .where(inArray(listings.id, listingIds));
      archivedListings = listingIds.length;

      if (params.blockDhashes !== false) {
        const photoRows = await db
          .select({ dhash: photos.dhash })
          .from(photos)
          .where(inArray(photos.listing_id, listingIds));
        for (const p of photoRows) {
          if (p.dhash) {
            const added = await addBlocklistIfMissing(db, 'dhash', p.dhash, reason, now);
            if (added) blockedEntries += 1;
          }
        }
      }
    }

    if (params.blockPhone !== false && user.phone_e164) {
      const added = await addBlocklistIfMissing(db, 'phone', user.phone_e164, reason, now);
      if (added) blockedEntries += 1;
    }

    if (params.blockBankAccount?.trim()) {
      const added = await addBlocklistIfMissing(
        db,
        'bank_account',
        params.blockBankAccount.trim(),
        reason,
        now
      );
      if (added) blockedEntries += 1;
    }
  }

  const ownerResult = await recomputeLandlordVerifiedLevel(db, user.id, params.status, now);

  await writeAudit(db, {
    actorUserId: params.admin.id,
    actorIpHash: params.actorIpHash,
    action: `landlord_status_${params.status}`,
    entity: 'user',
    entityId: user.id,
    diff: {
      from: user.status,
      to: params.status,
      reason,
      archived_listings: archivedListings,
      blocked_entries: blockedEntries,
      verified_level: ownerResult.verifiedLevel,
    },
    now,
  });

  if (archivedListings > 0) {
    await bumpCacheVersion(db);
  }

  return {
    user_id: user.id,
    status: params.status,
    verified_level: ownerResult.verifiedLevel,
    archived_listings: archivedListings,
    blocked_entries: blockedEntries,
  };
}
