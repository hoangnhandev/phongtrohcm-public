import { describe, expect, it } from 'vitest';
import { isValidPublicMediaKey } from '@/lib/media';
import { evaluateAutoFlags } from '@/lib/moderation-flags';
import {
  buildPrivateVerificationKey,
  isVerificationUploadType,
} from '@/server/verifications';

describe('T20 auto-flags moderation stub', () => {
  const now = 1_764_500_000;
  const oldUser = now - 30 * 24 * 60 * 60;
  const freshPhoto = { is_cover: true, captured_at: now - 2 * 24 * 60 * 60 };

  it('returns 0 riskScore for a clean, established listing', () => {
    const res = evaluateAutoFlags({
      nowSec: now,
      userCreatedAtSec: oldUser,
      recentSubmissions24h: 1,
      title: 'Phòng gác lửng 22 m², cửa sổ thoáng, gần Hutech',
      description: 'Giờ giấc tự do, không chung chủ, xem phòng trực tiếp.',
      geoMismatchM: 350,
      photos: [
        freshPhoto,
        { is_cover: false, captured_at: now - 3 * 24 * 60 * 60 },
        { is_cover: false, captured_at: now - 4 * 24 * 60 * 60 },
      ],
    });
    expect(res.flags).toEqual([]);
    expect(res.riskScore).toBe(0);
  });

  it('flags NEW_ACCOUNT, PHOTO_OLD, BANNED_PHRASE, CONTACT_IN_TEXT, BURST, and GEO_MISMATCH', () => {
    const res = evaluateAutoFlags({
      nowSec: now,
      userCreatedAtSec: now - 2 * 24 * 60 * 60, // < 7 days -> +10
      recentSubmissions24h: 6, // > 5 -> +20
      title: 'Phòng chính chủ giá rẻ liên hệ 0912345678', // BANNED_PHRASE +20, CONTACT_IN_TEXT +15
      description: 'Cọc giữ chỗ qua zalo.me/0912345678',
      geoMismatchM: 2500, // > 2000m -> +15
      photos: [
        { is_cover: true, captured_at: now - 45 * 24 * 60 * 60 }, // old cover -> +10
        { is_cover: false, captured_at: now - 2 * 24 * 60 * 60 },
      ],
    });

    const codes = res.flags.map((f) => f.code);
    expect(codes).toContain('NEW_ACCOUNT');
    expect(codes).toContain('PHOTO_OLD');
    expect(codes).toContain('BANNED_PHRASE');
    expect(codes).toContain('CONTACT_IN_TEXT');
    expect(codes).toContain('BURST');
    expect(codes).toContain('GEO_MISMATCH');
    expect(res.riskScore).toBe(10 + 10 + 20 + 15 + 20 + 15);
  });
});

describe('T20 private verification keys', () => {
  it('validates allowed verification upload types', () => {
    expect(isVerificationUploadType('cccd')).toBe(true);
    expect(isVerificationUploadType('ownership')).toBe(true);
    expect(isVerificationUploadType('deposit_account')).toBe(true);
    expect(isVerificationUploadType('site_visit')).toBe(false);
    expect(isVerificationUploadType('invalid')).toBe(false);
  });

  it('generates private R2 keys that are rejected by public /media/* guard', () => {
    const key = buildPrivateVerificationKey('usr_123', 'ver_456', 'jpg');
    expect(key).toBe('private/v/usr_123/ver_456.jpg');
    expect(isValidPublicMediaKey(key)).toBe(false);
  });
});
