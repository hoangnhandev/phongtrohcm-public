import { describe, expect, it } from 'vitest';
import {
  classifyRiskLevel,
  computeMedian,
  evaluateAutoFlags,
  hammingDistanceHex,
  sanitizeListingText,
  type AutoFlagInput,
} from '@/lib/moderation-flags';

const NOW = 1_764_500_000;
const BASE_INPUT: AutoFlagInput = {
  nowSec: NOW,
  userCreatedAtSec: NOW - 30 * 86400, // 30 days old (not new)
  recentSubmissions24h: 1,
  title: 'Phòng trọ 24m2 có ban công thoáng mát quận Bình Thạnh',
  description: 'Phòng sạch sẽ, giờ giấc tự do, gần trường đại học, đầy đủ tiện nghi.',
  priceMonth: 4_000_000,
  comparablePrices: [3_800_000, 4_000_000, 4_200_000, 4_500_000, 4_100_000],
  priceAreaLabel: 'P. Gia Định',
  geoMismatchM: 250,
  photos: [
    { is_cover: true, captured_at: NOW - 2 * 86400, dhash: '0000000000000000' },
    { is_cover: false, captured_at: NOW - 3 * 86400, dhash: 'ffffffffffffffff' },
    { is_cover: false, captured_at: NOW - 4 * 86400, dhash: '0f0f0f0f0f0f0f0f' },
  ],
  otherDhashes: [],
  userPhoneE164: '+84901234567',
  blocklistPhones: [],
  blocklistAccounts: [],
};

describe('moderation-flags (T23 — SPEC-P1 §10.2)', () => {
  it('returns 0 flags and riskScore 0 for a clean listing', () => {
    const res = evaluateAutoFlags(BASE_INPUT);
    expect(res.flags).toEqual([]);
    expect(res.riskScore).toBe(0);
    expect(res.autoReject).toBe(false);
    expect(classifyRiskLevel(res.riskScore)).toBe('low');
  });

  it('flags NEW_ACCOUNT (+10) when account is < 7 days old', () => {
    const res = evaluateAutoFlags({
      ...BASE_INPUT,
      userCreatedAtSec: NOW - 2 * 86400,
    });
    expect(res.flags.map((f) => f.code)).toContain('NEW_ACCOUNT');
    expect(res.riskScore).toBe(10);
  });

  it('flags PRICE_LOW (+25) when price < 60% of median with >= 5 samples', () => {
    const res = evaluateAutoFlags({
      ...BASE_INPUT,
      priceMonth: 2_200_000, // median is 4_100_000, 60% = 2_460_000
    });
    const flag = res.flags.find((f) => f.code === 'PRICE_LOW');
    expect(flag).toBeDefined();
    expect(flag?.score).toBe(25);
    expect(flag?.detail).toContain('P. Gia Định');
  });

  it('does not flag PRICE_LOW when fewer than 5 comparable samples', () => {
    const res = evaluateAutoFlags({
      ...BASE_INPUT,
      priceMonth: 2_000_000,
      comparablePrices: [4_000_000, 4_200_000, 4_500_000, 4_100_000],
    });
    expect(res.flags.map((f) => f.code)).not.toContain('PRICE_LOW');
  });

  it('flags PHOTO_REUSE (+40) when dHash Hamming distance <= 6', () => {
    expect(hammingDistanceHex('0000000000000000', '000000000000000f')).toBe(4);
    const res = evaluateAutoFlags({
      ...BASE_INPUT,
      otherDhashes: [
        { dhash: '000000000000000f', listingPublicId: 'P-1042', source: 'listing' },
      ],
    });
    const flag = res.flags.find((f) => f.code === 'PHOTO_REUSE');
    expect(flag).toBeDefined();
    expect(flag?.score).toBe(40);
    expect(flag?.detail).toContain('#P-1042');
    expect(res.matchedReusePublicIds).toContain('P-1042');
    expect(classifyRiskLevel(res.riskScore)).toBe('high');
  });

  it('flags PHOTO_OLD (+10) when cover or > 50% of photos are > 30 days old', () => {
    const res = evaluateAutoFlags({
      ...BASE_INPUT,
      photos: [
        { is_cover: true, captured_at: NOW - 45 * 86400, dhash: '0000000000000000' },
        { is_cover: false, captured_at: NOW - 2 * 86400, dhash: 'ffffffffffffffff' },
      ],
    });
    expect(res.flags.map((f) => f.code)).toContain('PHOTO_OLD');
    expect(res.riskScore).toBe(10);
  });

  it('flags BANNED_PHRASE (+20) and auto-strips "chính chủ" with a notice', () => {
    const res = evaluateAutoFlags({
      ...BASE_INPUT,
      title: 'Cho thuê phòng trọ chính chủ Bình Thạnh',
      description: 'Vui lòng cọc giữ chỗ trước khi xem.',
    });
    expect(res.flags.map((f) => f.code)).toContain('BANNED_PHRASE');
    expect(res.sanitizedTitle.toLowerCase()).not.toContain('chính chủ');
    expect(res.notices.some((n) => n.includes('chính chủ'))).toBe(true);
  });

  it('flags CONTACT_IN_TEXT (+15) and strips phone numbers and links', () => {
    const res = evaluateAutoFlags({
      ...BASE_INPUT,
      description: 'Liên hệ 0912 345 678 hoặc https://zalo.me/0912345678 ngay nhé.',
    });
    expect(res.flags.map((f) => f.code)).toContain('CONTACT_IN_TEXT');
    expect(res.sanitizedDescription).not.toContain('0912 345 678');
    expect(res.sanitizedDescription).not.toContain('https://zalo.me');
  });

  it('flags BURST (+20) when > 5 submissions in 24h', () => {
    const res = evaluateAutoFlags({
      ...BASE_INPUT,
      recentSubmissions24h: 6,
    });
    expect(res.flags.map((f) => f.code)).toContain('BURST');
    expect(res.riskScore).toBe(20);
  });

  it('flags BLOCKLIST_PHONE (+100) and sets autoReject=true', () => {
    const res = evaluateAutoFlags({
      ...BASE_INPUT,
      userPhoneE164: '+84901234567',
      blocklistPhones: ['0901234567'],
    });
    expect(res.flags.map((f) => f.code)).toContain('BLOCKLIST_PHONE');
    expect(res.riskScore).toBe(100);
    expect(res.autoReject).toBe(true);
  });

  it('flags BLOCKLIST_ACCOUNT (+100) and sets autoReject=true', () => {
    const res = evaluateAutoFlags({
      ...BASE_INPUT,
      userBankAccount: '1903555666777',
      blocklistAccounts: ['1903555666777'],
    });
    expect(res.flags.map((f) => f.code)).toContain('BLOCKLIST_ACCOUNT');
    expect(res.riskScore).toBe(100);
    expect(res.autoReject).toBe(true);
  });

  it('flags GEO_MISMATCH (+15) when pin > 2000m from ward centroid', () => {
    const res = evaluateAutoFlags({
      ...BASE_INPUT,
      geoMismatchM: 2500,
    });
    expect(res.flags.map((f) => f.code)).toContain('GEO_MISMATCH');
    expect(res.riskScore).toBe(15);
  });

  it('computes median and sanitizes text cleanly', () => {
    expect(computeMedian([3, 1, 2])).toBe(2);
    expect(computeMedian([1, 2, 3, 4])).toBe(3);
    expect(computeMedian([])).toBeNull();

    const san = sanitizeListingText('Phòng chính chủ 0987654321');
    expect(san.strippedChinhChu).toBe(true);
    expect(san.strippedContacts).toBe(true);
    expect(san.sanitized).not.toContain('0987654321');
  });
});
