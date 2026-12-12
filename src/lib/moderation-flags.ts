export type AutoFlagCode =
  | 'NEW_ACCOUNT'
  | 'PRICE_LOW'
  | 'PHOTO_REUSE'
  | 'PHOTO_OLD'
  | 'BANNED_PHRASE'
  | 'CONTACT_IN_TEXT'
  | 'BURST'
  | 'BLOCKLIST_PHONE'
  | 'BLOCKLIST_ACCOUNT'
  | 'GEO_MISMATCH';

export interface AutoFlagResult {
  code: AutoFlagCode;
  severity: 1 | 2 | 3;
  score: number;
  detail: string;
}

export interface PhotoFlagCandidate {
  id?: string;
  is_cover: boolean;
  captured_at: number | null;
  dhash?: string | null;
}

export interface ExistingDhashCandidate {
  dhash: string;
  listingPublicId?: string | null;
  source: 'listing' | 'blocklist';
}

export interface AutoFlagInput {
  nowSec: number;
  userCreatedAtSec: number;
  recentSubmissions24h: number;
  title: string;
  description: string | null;
  priceMonth?: number | null;
  /** Comparable active listing prices for the same type in the ward (or area fallback). */
  comparablePrices?: readonly number[];
  /** Area/ward label for PRICE_LOW detail copy. */
  priceAreaLabel?: string | null;
  geoMismatchM: number | null;
  photos: readonly PhotoFlagCandidate[];
  /** dHashes from other landlords' listings and blocklist(kind='dhash'). */
  otherDhashes?: readonly ExistingDhashCandidate[];
  /** Landlord phone in E.164 (or normalized) to check against blocklist(kind='phone'). */
  userPhoneE164?: string | null;
  /** Optional bank account / user identifier to check against blocklist(kind='bank_account'). */
  userBankAccount?: string | null;
  blocklistPhones?: readonly string[];
  blocklistAccounts?: readonly string[];
  bannedPhrases?: readonly string[];
}

export interface AutoFlagEvaluation {
  flags: AutoFlagResult[];
  riskScore: number;
  autoReject: boolean;
  sanitizedTitle: string;
  sanitizedDescription: string;
  notices: string[];
  matchedReusePublicIds: string[];
}

export const DEFAULT_BANNED_PHRASES = [
  'chính chủ',
  'cọc giữ chỗ',
  'chuyển khoản trước',
  'cọc online',
  'giữ phòng qua mạng',
] as const;

const SEVEN_DAYS_SEC = 7 * 24 * 60 * 60;
const THIRTY_DAYS_SEC = 30 * 24 * 60 * 60;
const PRICE_LOW_MIN_SAMPLES = 5;
const PRICE_LOW_RATIO = 0.6;
const DHASH_HAMMING_THRESHOLD = 6;

const PHONE_IN_TEXT_RE = /(?:\+84|0)(?:[\s.-]*\d){9,10}\b/g;
const URL_IN_TEXT_RE = /(?:https?:\/\/\S+|(?:zalo\.me|fb\.com|facebook\.com)\/\S+)/gi;
const ZALO_ID_RE = /\bzalo\s*[:-]?\s*(?:\+84|0)(?:[\s.-]*\d){8,10}\b/gi;
const CHINH_CHU_RE = /chính\s+chủ/gi;

/**
 * Compute Hamming distance between two hex-encoded 64-bit dHash strings.
 * Returns Infinity if either string is invalid or lengths differ.
 */
export function hammingDistanceHex(a: string, b: string): number {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (!cleanA || !cleanB || cleanA.length !== cleanB.length) return Number.POSITIVE_INFINITY;
  if (!/^[0-9a-f]+$/.test(cleanA) || !/^[0-9a-f]+$/.test(cleanB)) {
    return Number.POSITIVE_INFINITY;
  }

  let dist = 0;
  for (let i = 0; i < cleanA.length; i++) {
    const chA = cleanA.charAt(i);
    const chB = cleanB.charAt(i);
    let xor = parseInt(chA, 16) ^ parseInt(chB, 16);
    while (xor > 0) {
      dist += xor & 1;
      xor >>= 1;
    }
  }
  return dist;
}

export function computeMedian(values: readonly number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) return valid[mid] ?? null;
  const lo = valid[mid - 1];
  const hi = valid[mid];
  if (lo == null || hi == null) return null;
  return Math.round((lo + hi) / 2);
}

export function sanitizeListingText(text: string): {
  sanitized: string;
  strippedChinhChu: boolean;
  strippedContacts: boolean;
} {
  let out = text;
  let strippedChinhChu = false;
  let strippedContacts = false;

  if (CHINH_CHU_RE.test(out)) {
    strippedChinhChu = true;
    out = out.replace(CHINH_CHU_RE, '');
  }
  CHINH_CHU_RE.lastIndex = 0;

  if (ZALO_ID_RE.test(out)) {
    strippedContacts = true;
    out = out.replace(ZALO_ID_RE, '[đã ẩn liên hệ]');
  }
  ZALO_ID_RE.lastIndex = 0;

  if (PHONE_IN_TEXT_RE.test(out)) {
    strippedContacts = true;
    out = out.replace(PHONE_IN_TEXT_RE, '[đã ẩn SĐT]');
  }
  PHONE_IN_TEXT_RE.lastIndex = 0;

  if (URL_IN_TEXT_RE.test(out)) {
    strippedContacts = true;
    out = out.replace(URL_IN_TEXT_RE, '[đã ẩn liên kết]');
  }
  URL_IN_TEXT_RE.lastIndex = 0;

  out = out.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return { sanitized: out, strippedChinhChu, strippedContacts };
}

export function classifyRiskLevel(riskScore: number): 'high' | 'medium' | 'low' {
  if (riskScore >= 40) return 'high';
  if (riskScore >= 15) return 'medium';
  return 'low';
}

function normalizePhoneCompare(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length >= 10) return `+${digits}`;
  if (digits.startsWith('0') && digits.length >= 10) return `+84${digits.slice(1)}`;
  return phone.trim().toLowerCase();
}

/**
 * Pure auto-flag evaluator implementing all SPEC-P1 §10.2 rules.
 */
export function evaluateAutoFlags(input: AutoFlagInput): AutoFlagEvaluation {
  const flags: AutoFlagResult[] = [];
  const notices: string[] = [];
  const matchedReuseSet = new Set<string>();

  // 1. NEW_ACCOUNT (< 7 days): +10
  if (input.nowSec - input.userCreatedAtSec < SEVEN_DAYS_SEC) {
    flags.push({
      code: 'NEW_ACCOUNT',
      severity: 1,
      score: 10,
      detail: 'Tài khoản mới tạo dưới 7 ngày',
    });
  }

  // 2. PRICE_LOW (< 60% of ward/area median for that type with >= 5 samples): +25
  if (
    input.priceMonth != null &&
    input.priceMonth > 0 &&
    input.comparablePrices &&
    input.comparablePrices.length >= PRICE_LOW_MIN_SAMPLES
  ) {
    const median = computeMedian(input.comparablePrices);
    if (median != null && median > 0 && input.priceMonth < median * PRICE_LOW_RATIO) {
      const pctBelow = Math.round((1 - input.priceMonth / median) * 100);
      const areaNote = input.priceAreaLabel ? ` ở ${input.priceAreaLabel}` : '';
      const medianTr = (median / 1_000_000).toFixed(1).replace('.', ',');
      flags.push({
        code: 'PRICE_LOW',
        severity: 2,
        score: 25,
        detail: `Giá thấp hơn ${pctBelow}% so với giá phổ biến ${medianTr} triệu${areaNote}`,
      });
    }
  }

  // 3. PHOTO_REUSE (dHash Hamming distance <= 6 of another landlord's photo or blocklist): +40
  if (input.photos.length > 0 && input.otherDhashes && input.otherDhashes.length > 0) {
    let reusedPhotoCount = 0;
    let matchedBlocklist = false;

    for (const photo of input.photos) {
      if (!photo.dhash) continue;
      let photoMatched = false;
      for (const candidate of input.otherDhashes) {
        if (hammingDistanceHex(photo.dhash, candidate.dhash) <= DHASH_HAMMING_THRESHOLD) {
          photoMatched = true;
          if (candidate.source === 'blocklist') {
            matchedBlocklist = true;
          } else if (candidate.listingPublicId) {
            matchedReuseSet.add(candidate.listingPublicId);
          }
        }
      }
      if (photoMatched) reusedPhotoCount += 1;
    }

    if (reusedPhotoCount > 0) {
      const refs = [...matchedReuseSet].map((id) => `#${id}`);
      const refText =
        refs.length > 0
          ? ` với tin ${refs.slice(0, 3).join(', ')}`
          : matchedBlocklist
            ? ' với ảnh trong danh sách chặn'
            : '';
      flags.push({
        code: 'PHOTO_REUSE',
        severity: 3,
        score: 40,
        detail: `${reusedPhotoCount} ảnh trùng${refText}`,
      });
    }
  }

  // 4. PHOTO_OLD (cover or > 50% of photos captured > 30 days ago): +10
  if (input.photos.length > 0) {
    const cutoff = input.nowSec - THIRTY_DAYS_SEC;
    const oldCount = input.photos.filter(
      (p) => p.captured_at == null || p.captured_at < cutoff
    ).length;
    const cover = input.photos.find((p) => p.is_cover) ?? input.photos[0];
    const coverIsOld = cover != null && (cover.captured_at == null || cover.captured_at < cutoff);

    if (coverIsOld || oldCount > input.photos.length / 2) {
      flags.push({
        code: 'PHOTO_OLD',
        severity: 1,
        score: 10,
        detail: `Có ${oldCount}/${input.photos.length} ảnh chụp quá 30 ngày hoặc thiếu ngày chụp`,
      });
    }
  }

  // 5. BANNED_PHRASE (+20) & 6. CONTACT_IN_TEXT (+15)
  const combinedText = `${input.title}\n${input.description ?? ''}`;
  const lowerText = combinedText.toLowerCase();
  const phrases = input.bannedPhrases ?? DEFAULT_BANNED_PHRASES;
  const matchedPhrases = phrases.filter((p) => p.trim() && lowerText.includes(p.toLowerCase()));
  if (matchedPhrases.length > 0) {
    flags.push({
      code: 'BANNED_PHRASE',
      severity: 2,
      score: 20,
      detail: `Chứa cụm từ hạn chế: ${matchedPhrases.join(', ')}`,
    });
  }

  const titleSan = sanitizeListingText(input.title);
  const descSan = sanitizeListingText(input.description ?? '');

  if (titleSan.strippedChinhChu || descSan.strippedChinhChu) {
    notices.push('Cụm từ "chính chủ" đã được tự động gỡ khỏi nội dung tin.');
  }

  if (titleSan.strippedContacts || descSan.strippedContacts) {
    flags.push({
      code: 'CONTACT_IN_TEXT',
      severity: 2,
      score: 15,
      detail: 'Phát hiện số điện thoại hoặc liên kết trong tiêu đề/mô tả (đã tự động ẩn)',
    });
    notices.push('Số điện thoại hoặc liên kết trong nội dung đã được tự động ẩn.');
  }

  // 7. BURST (> 5 submissions per 24h by one account): +20
  if (input.recentSubmissions24h > 5) {
    flags.push({
      code: 'BURST',
      severity: 2,
      score: 20,
      detail: `Gửi ${input.recentSubmissions24h} tin trong 24 giờ`,
    });
  }

  // 8. BLOCKLIST_PHONE / BLOCKLIST_ACCOUNT: +100, auto-reject pending human confirm
  let autoReject = false;
  if (input.userPhoneE164 && input.blocklistPhones && input.blocklistPhones.length > 0) {
    const normalizedUserPhone = normalizePhoneCompare(input.userPhoneE164);
    const phoneBlocked = input.blocklistPhones.some(
      (b) => normalizePhoneCompare(b) === normalizedUserPhone
    );
    if (phoneBlocked) {
      autoReject = true;
      flags.push({
        code: 'BLOCKLIST_PHONE',
        severity: 3,
        score: 100,
        detail: 'Số điện thoại nằm trong danh sách chặn',
      });
    }
  }

  if (input.userBankAccount && input.blocklistAccounts && input.blocklistAccounts.length > 0) {
    const normalizedAcct = input.userBankAccount.trim().toLowerCase();
    const acctBlocked = input.blocklistAccounts.some(
      (b) => b.trim().toLowerCase() === normalizedAcct
    );
    if (acctBlocked) {
      autoReject = true;
      flags.push({
        code: 'BLOCKLIST_ACCOUNT',
        severity: 3,
        score: 100,
        detail: 'Tài khoản ngân hàng nằm trong danh sách chặn',
      });
    }
  }

  // 9. GEO_MISMATCH (pin > 2 km from ward centroid): +15
  if (input.geoMismatchM != null && input.geoMismatchM > 2000) {
    flags.push({
      code: 'GEO_MISMATCH',
      severity: 2,
      score: 15,
      detail: `Ghim bản đồ lệch ${Math.round(input.geoMismatchM)} m so với tâm phường`,
    });
  }

  const riskScore = flags.reduce((sum, f) => sum + f.score, 0);
  return {
    flags,
    riskScore,
    autoReject,
    sanitizedTitle: titleSan.sanitized || input.title,
    sanitizedDescription: descSan.sanitized,
    notices,
    matchedReusePublicIds: [...matchedReuseSet],
  };
}
