import { describe, expect, it } from 'vitest';
import {
  computeListingBadges,
  evaluateOwnerVerification,
  evaluateSiteVisit,
  SITE_VISIT_EXPIRY_DAYS,
  SITE_VISIT_TOGGLE_MAX_AGE_DAYS,
  type VerificationRecord,
} from '@/lib/badges';
import { isValidPublicMediaKey } from '@/lib/media';
import {
  buildSignedVerificationUrl,
  signPrivateDocToken,
  verifyPrivateDocToken,
} from '@/lib/signed-url';

const NOW = 1_760_000_000;
const DAY = 86_400;

function fullApprovedOwnerDocs(): VerificationRecord[] {
  return [
    { type: 'cccd', status: 'approved', checked_at: NOW - 5 * DAY, account_name_matches: null },
    {
      type: 'ownership',
      status: 'approved',
      checked_at: NOW - 4 * DAY,
      account_name_matches: null,
    },
    {
      type: 'deposit_account',
      status: 'approved',
      checked_at: NOW - 3 * DAY,
      account_name_matches: true,
    },
  ];
}

describe('T24 badge logic — evaluateOwnerVerification', () => {
  it('grants owner badge when CCCD, ownership, and deposit_account with matching name are approved', () => {
    const res = evaluateOwnerVerification(fullApprovedOwnerDocs(), 'active');
    expect(res.verified).toBe(true);
    expect(res.verifiedLevel).toBe('owner');
    expect(res.missing).toEqual([]);
    expect(res.checkedAt).toBe(NOW - 3 * DAY);
  });

  it('denies owner badge if deposit_account name does not match', () => {
    const docs = fullApprovedOwnerDocs();
    docs[2]!.account_name_matches = false;
    const res = evaluateOwnerVerification(docs, 'active');
    expect(res.verified).toBe(false);
    expect(res.verifiedLevel).toBe('none');
    expect(res.missing).toContain('account_name_matches');
  });

  it('denies owner badge if any required doc is pending or missing', () => {
    const docs = fullApprovedOwnerDocs();
    docs[1]!.status = 'pending';
    const res = evaluateOwnerVerification(docs, 'active');
    expect(res.verified).toBe(false);
    expect(res.missing).toContain('ownership');
  });

  it('denies owner badge if landlord account is suspended or banned', () => {
    const suspended = evaluateOwnerVerification(fullApprovedOwnerDocs(), 'suspended');
    expect(suspended.verified).toBe(false);
    expect(suspended.missing).toContain('account_not_active');

    const banned = evaluateOwnerVerification(fullApprovedOwnerDocs(), 'banned');
    expect(banned.verified).toBe(false);
    expect(banned.missing).toContain('account_not_active');
  });
});

describe('T24 badge logic — evaluateSiteVisit & expiry', () => {
  it('allows toggle within 30 days and keeps badge valid up to 90 days', () => {
    const fresh: VerificationRecord[] = [
      {
        type: 'site_visit',
        status: 'approved',
        checked_at: NOW - SITE_VISIT_TOGGLE_MAX_AGE_DAYS * DAY,
        account_name_matches: null,
      },
    ];
    const resFresh = evaluateSiteVisit(fresh, NOW);
    expect(resFresh.hasApproved).toBe(true);
    expect(resFresh.eligibleForToggle).toBe(true);
    expect(resFresh.isExpired).toBe(false);

    const day45: VerificationRecord[] = [
      {
        type: 'site_visit',
        status: 'approved',
        checked_at: NOW - 45 * DAY,
        account_name_matches: null,
      },
    ];
    const res45 = evaluateSiteVisit(day45, NOW);
    expect(res45.eligibleForToggle).toBe(false);
    expect(res45.isExpired).toBe(false);
  });

  it('expires site_visit after 90 days', () => {
    const expired: VerificationRecord[] = [
      {
        type: 'site_visit',
        status: 'approved',
        checked_at: NOW - (SITE_VISIT_EXPIRY_DAYS + 1) * DAY,
        account_name_matches: null,
      },
    ];
    const res = evaluateSiteVisit(expired, NOW);
    expect(res.hasApproved).toBe(true);
    expect(res.isExpired).toBe(true);
    expect(res.eligibleForToggle).toBe(false);
  });
});

describe('T24 badge logic — computeListingBadges', () => {
  it('shows managed badge for partner listings unless blocked by PHOTO_OLD', () => {
    const normal = computeListingBadges({ ownerKind: 'partner', isManaged: true });
    expect(normal.showManaged).toBe(true);
    expect(normal.showVerifiedOwner).toBe(false);

    const oldPhoto = computeListingBadges({
      ownerKind: 'partner',
      isManaged: true,
      hasPhotoOldFlag: true,
    });
    expect(oldPhoto.showManaged).toBe(false);
    expect(oldPhoto.photoOldBlocked).toBe(true);
  });

  it('removes managed badge on self listing when site_visit expires (>90 days)', () => {
    const docs: VerificationRecord[] = [
      ...fullApprovedOwnerDocs(),
      {
        type: 'site_visit',
        status: 'approved',
        checked_at: NOW - 91 * DAY,
        account_name_matches: null,
      },
    ];
    const res = computeListingBadges({
      ownerKind: 'self',
      isManaged: true,
      userStatus: 'active',
      verifications: docs,
      nowSec: NOW,
    });
    expect(res.showManaged).toBe(false);
    expect(res.managedExpired).toBe(true);
    expect(res.showVerifiedOwner).toBe(true);
  });

  it('blocks both verified and managed badges on self listing when PHOTO_OLD is active', () => {
    const docs: VerificationRecord[] = [
      ...fullApprovedOwnerDocs(),
      {
        type: 'site_visit',
        status: 'approved',
        checked_at: NOW - 5 * DAY,
        account_name_matches: null,
      },
    ];
    const res = computeListingBadges({
      ownerKind: 'self',
      isManaged: true,
      userStatus: 'active',
      verifications: docs,
      hasPhotoOldFlag: true,
      nowSec: NOW,
    });
    expect(res.showManaged).toBe(false);
    expect(res.showVerifiedOwner).toBe(false);
    expect(res.photoOldBlocked).toBe(true);
  });
});

describe('T24 signed URLs & private doc guard', () => {
  const secret = 'test-signing-secret-t24';

  it('signs and verifies a private doc token, and rejects expired or tampered tokens', async () => {
    const { token, expiresAt } = await signPrivateDocToken({
      verificationId: 'ver_123',
      fileKey: 'private/v/u1/ver_123.jpg',
      secret,
      nowSec: NOW,
      ttlSec: 60,
    });

    expect(expiresAt).toBe(NOW + 60);
    expect(buildSignedVerificationUrl('ver_123', token)).toContain(
      '/api/v1/admin/verifications/ver_123/file?token='
    );

    const valid = await verifyPrivateDocToken(token, secret, NOW + 30);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.payload.vid).toBe('ver_123');
      expect(valid.payload.key).toBe('private/v/u1/ver_123.jpg');
    }

    const expired = await verifyPrivateDocToken(token, secret, NOW + 61);
    expect(expired).toEqual({ ok: false, reason: 'expired' });

    const tampered = await verifyPrivateDocToken(`${token}x`, secret, NOW + 10);
    expect(tampered).toEqual({ ok: false, reason: 'invalid' });

    const wrongSecret = await verifyPrivateDocToken(token, 'other-secret', NOW + 10);
    expect(wrongSecret).toEqual({ ok: false, reason: 'invalid' });
  });

  it('ensures private/ keys are never considered valid public media keys', () => {
    expect(isValidPublicMediaKey('private/v/u1/ver_123.jpg')).toBe(false);
    expect(isValidPublicMediaKey('private/doc.pdf')).toBe(false);
  });
});
