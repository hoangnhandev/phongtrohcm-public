export const SITE_VISIT_TOGGLE_MAX_AGE_DAYS = 30;
export const SITE_VISIT_EXPIRY_DAYS = 90;

const SECONDS_PER_DAY = 86_400;

export type VerificationType = 'cccd' | 'ownership' | 'deposit_account' | 'site_visit';
export type VerificationStatus = 'pending' | 'approved' | 'rejected';
export type UserAccountStatus = 'active' | 'suspended' | 'banned';

export interface VerificationRecord {
  id?: string;
  type: VerificationType;
  status: VerificationStatus;
  checked_at: number | null;
  account_name_matches: boolean | null;
}

export type OwnerVerificationMissing =
  | 'account_not_active'
  | 'cccd'
  | 'ownership'
  | 'deposit_account'
  | 'account_name_matches';

export interface OwnerVerificationResult {
  verified: boolean;
  verifiedLevel: 'owner' | 'none';
  checkedAt: number | null;
  missing: OwnerVerificationMissing[];
}

export interface SiteVisitStatus {
  hasApproved: boolean;
  checkedAt: number | null;
  expiresAt: number | null;
  isExpired: boolean;
  eligibleForToggle: boolean;
}

export interface ListingBadgeInput {
  ownerKind: 'partner' | 'self';
  isManaged: boolean;
  userStatus?: UserAccountStatus;
  verifications?: VerificationRecord[];
  hasPhotoOldFlag?: boolean;
  nowSec?: number;
}

export interface ListingBadgeResult {
  showManaged: boolean;
  showVerifiedOwner: boolean;
  managedExpired: boolean;
  photoOldBlocked: boolean;
  ownerCheckedAt: number | null;
  siteVisitCheckedAt: number | null;
}

function latestApprovedByType(
  records: VerificationRecord[],
  type: VerificationType
): VerificationRecord | null {
  let latest: VerificationRecord | null = null;
  for (const row of records) {
    if (row.type !== type || row.status !== 'approved') continue;
    const rowTime = row.checked_at ?? 0;
    const latestTime = latest?.checked_at ?? -1;
    if (!latest || rowTime >= latestTime) {
      latest = row;
    }
  }
  return latest;
}

/**
 * Evaluates whether a self-posting landlord qualifies for "Đã xác minh chủ" (spec §10.4):
 * - Account must be active (not suspended/banned)
 * - Approved CCCD
 * - Approved ownership/permission proof
 * - Approved deposit_account with account_name_matches = true
 */
export function evaluateOwnerVerification(
  records: VerificationRecord[],
  userStatus: UserAccountStatus = 'active'
): OwnerVerificationResult {
  const missing: OwnerVerificationMissing[] = [];

  if (userStatus !== 'active') {
    missing.push('account_not_active');
  }

  const cccd = latestApprovedByType(records, 'cccd');
  if (!cccd) missing.push('cccd');

  const ownership = latestApprovedByType(records, 'ownership');
  if (!ownership) missing.push('ownership');

  const deposit = latestApprovedByType(records, 'deposit_account');
  if (!deposit) {
    missing.push('deposit_account');
  } else if (deposit.account_name_matches !== true) {
    missing.push('account_name_matches');
  }

  const verified = missing.length === 0;
  const checkedTimes = [cccd?.checked_at, ownership?.checked_at, deposit?.checked_at].filter(
    (t): t is number => typeof t === 'number' && t > 0
  );
  const checkedAt = verified && checkedTimes.length > 0 ? Math.max(...checkedTimes) : null;

  return {
    verified,
    verifiedLevel: verified ? 'owner' : 'none',
    checkedAt,
    missing,
  };
}

/**
 * Evaluates site_visit verification freshness:
 * - Eligible to toggle `is_managed` on a self listing: approved within ≤ 30 days
 * - Active badge validity: expires automatically after 90 days unless renewed
 */
export function evaluateSiteVisit(
  records: VerificationRecord[],
  nowSec: number = Math.floor(Date.now() / 1000)
): SiteVisitStatus {
  const visit = latestApprovedByType(records, 'site_visit');
  if (!visit || typeof visit.checked_at !== 'number' || visit.checked_at <= 0) {
    return {
      hasApproved: false,
      checkedAt: null,
      expiresAt: null,
      isExpired: false,
      eligibleForToggle: false,
    };
  }

  const ageSec = Math.max(0, nowSec - visit.checked_at);
  const expiresAt = visit.checked_at + SITE_VISIT_EXPIRY_DAYS * SECONDS_PER_DAY;
  const isExpired = ageSec > SITE_VISIT_EXPIRY_DAYS * SECONDS_PER_DAY;
  const eligibleForToggle = ageSec <= SITE_VISIT_TOGGLE_MAX_AGE_DAYS * SECONDS_PER_DAY;

  return {
    hasApproved: true,
    checkedAt: visit.checked_at,
    expiresAt,
    isExpired,
    eligibleForToggle,
  };
}

/**
 * Computes which trust badges should be displayed on a listing (spec §10.2 & §10.4).
 */
export function computeListingBadges(input: ListingBadgeInput): ListingBadgeResult {
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  const records = input.verifications ?? [];
  const userStatus = input.userStatus ?? 'active';
  const photoOldBlocked = Boolean(input.hasPhotoOldFlag);

  if (input.ownerKind === 'partner') {
    // Partner listings always carry "Do phongtrohcm.com quản lý" unless blocked by PHOTO_OLD
    return {
      showManaged: !photoOldBlocked,
      showVerifiedOwner: false,
      managedExpired: false,
      photoOldBlocked,
      ownerCheckedAt: null,
      siteVisitCheckedAt: null,
    };
  }

  const ownerResult = evaluateOwnerVerification(records, userStatus);
  const siteVisit = evaluateSiteVisit(records, nowSec);

  const managedExpired = Boolean(input.isManaged && (!siteVisit.hasApproved || siteVisit.isExpired));
  const showManaged = Boolean(
    input.isManaged &&
      userStatus === 'active' &&
      siteVisit.hasApproved &&
      !siteVisit.isExpired &&
      !photoOldBlocked
  );
  const showVerifiedOwner = Boolean(ownerResult.verified && !photoOldBlocked);

  return {
    showManaged,
    showVerifiedOwner,
    managedExpired,
    photoOldBlocked,
    ownerCheckedAt: ownerResult.checkedAt,
    siteVisitCheckedAt: siteVisit.checkedAt,
  };
}

/**
 * Unified predicate for whether a listing is managed by phongtrohcm.com:
 * true when `owner_kind === 'partner'` or `is_managed` is true.
 */
export function isListingManaged(ownerKind: string, isManaged: boolean): boolean {
  return ownerKind === 'partner' || Boolean(isManaged);
}
