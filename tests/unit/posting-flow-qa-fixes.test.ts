import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import type { Database } from '@/db';
import * as schema from '@/db/schema';
import { listActivePublicListings } from '@/db/public-listings';
import { buildDemoSeedSql } from '@/db/seed-demo';
import {
  formatPhoneDisplay,
  phoneToTelHref,
  phoneToZaloHref,
  resolveListingContact,
} from '@/lib/contact-routing';
import { sanitizeReturnTo, DEFAULT_RETURN_TO } from '@/lib/return-to';
import { PHOTO_DECODE_ERROR_MESSAGE } from '@/lib/photo-client';
import { isUntouchedEmptyDraft, shouldReuseExistingDraft } from '@/server/post-drafts';
import { buildSubmittedMessage } from '@/server/notify';

describe('contact routing (QA fix A)', () => {
  it('partner listings always route to the hotline', () => {
    const contact = resolveListingContact({ owner_kind: 'partner' });
    expect(contact.phone_display).toBe('0976 701 703');
    expect(contact.phone_href).toBe('tel:+84976701703');
    expect(contact.is_managed).toBe(true);
    expect(contact.label).toBe('Nhân — phongtrohcm.com');
  });

  it('self listings use the landlord profile phone and name', () => {
    const contact = resolveListingContact({
      owner_kind: 'self',
      landlord: {
        public_name: 'Minh Trung',
        call_phone: '+84987654321',
        zalo_phone: '0987654321',
      },
    });
    expect(contact.phone_display).toBe(formatPhoneDisplay('+84987654321'));
    expect(contact.phone_href).toBe(phoneToTelHref('+84987654321'));
    expect(contact.zalo_href).toBe(phoneToZaloHref('0987654321'));
    expect(contact.label).toBe('Minh Trung');
    expect(contact.is_managed).toBe(false);
  });

  it('self listings fall back to the verified user phone when profile has no call_phone', () => {
    const contact = resolveListingContact({
      owner_kind: 'self',
      landlord: {
        public_name: null,
        call_phone: null,
        zalo_phone: null,
        user_phone_e164: '+84912345678',
        user_display_name: 'Nguyễn Văn A',
      },
    });
    expect(contact.phone_display).toBe('0912 345 678');
    expect(contact.phone_href).toBe('tel:+84912345678');
    expect(contact.zalo_href).toBe('https://zalo.me/0912345678');
    expect(contact.label).toBe('Nguyễn Văn A');
    expect(contact.is_managed).toBe(false);
  });

  it('legacy fallback: no profile phone and no user phone → hotline but unmanaged', () => {
    const contact = resolveListingContact({ owner_kind: 'self', landlord: null });
    expect(contact.phone_display).toBe('0976 701 703');
    expect(contact.is_managed).toBe(false);
  });
});

describe('return_to sanitizer (QA fix C)', () => {
  it('accepts same-origin relative paths', () => {
    expect(sanitizeReturnTo('/chu-nha/dang-tin')).toBe('/chu-nha/dang-tin');
    expect(sanitizeReturnTo('/chu-nha/dang-tin?new=1')).toBe('/chu-nha/dang-tin?new=1');
  });

  it('rejects protocol-relative and backslash paths, non-relative values, and control chars', () => {
    expect(sanitizeReturnTo('//evil.example.com')).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo('/\\evil')).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo('https://evil.example.com')).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo('chu-nha')).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo('/chu\r\nLocation: /x')).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo(null)).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo('')).toBe(DEFAULT_RETURN_TO);
  });

  it('honours a custom fallback', () => {
    expect(sanitizeReturnTo('//evil', '/chu-nha')).toBe('/chu-nha');
  });
});

describe('untouched empty draft reuse (QA fix F3)', () => {
  const base = {
    title: '',
    owner_kind: 'self' as const,
    partner_id: null,
  };

  it('reuses a fresh self draft with no title', () => {
    expect(isUntouchedEmptyDraft(base)).toBe(true);
  });

  it('does not reuse drafts with a title or partner-bound drafts', () => {
    expect(isUntouchedEmptyDraft({ ...base, title: 'Phòng đẹp Q.7' })).toBe(false);
    expect(isUntouchedEmptyDraft({ ...base, owner_kind: 'partner' })).toBe(false);
    expect(isUntouchedEmptyDraft({ ...base, partner_id: 'ptn_1' })).toBe(false);
  });
});

describe('shouldReuseExistingDraft (review follow-up 1)', () => {
  const emptyDraft = { title: '', owner_kind: 'self' as const, partner_id: null };
  const inProgress = { title: 'Phòng đang soạn Q.7', owner_kind: 'self' as const, partner_id: null };

  it('resumes the latest in-progress draft without new=1', () => {
    expect(
      shouldReuseExistingDraft({ forceNew: false, latestDraft: inProgress, latestDraftPhotoCount: 2 })
    ).toBe(true);
  });

  it('new=1 reuses only an untouched empty draft with zero photos', () => {
    expect(
      shouldReuseExistingDraft({ forceNew: true, latestDraft: emptyDraft, latestDraftPhotoCount: 0 })
    ).toBe(true);
    expect(
      shouldReuseExistingDraft({ forceNew: true, latestDraft: emptyDraft, latestDraftPhotoCount: 1 })
    ).toBe(false);
    expect(
      shouldReuseExistingDraft({ forceNew: true, latestDraft: inProgress, latestDraftPhotoCount: 0 })
    ).toBe(false);
  });

  it('never reuses with partner_id or without a draft', () => {
    expect(
      shouldReuseExistingDraft({
        forceNew: false,
        partnerId: 'ptn_1',
        latestDraft: emptyDraft,
        latestDraftPhotoCount: 0,
      })
    ).toBe(false);
    expect(
      shouldReuseExistingDraft({ forceNew: false, latestDraft: null, latestDraftPhotoCount: 0 })
    ).toBe(false);
  });
});

describe('photo decode error (QA fix F1)', () => {
  it('mentions HEIC and the iOS camera compatibility setting', () => {
    expect(PHOTO_DECODE_ERROR_MESSAGE).toContain('HEIC');
    expect(PHOTO_DECODE_ERROR_MESSAGE).toContain('Tương thích nhất');
  });
});

describe('list/search payload has no phone for self listings (QA fix A.6)', () => {
  it('listActivePublicListings omits any phone fields even when the landlord has a verified phone', () => {
    const sqlite = new BetterSqlite3(':memory:');
    const dir = resolve('drizzle');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      const sqlText = readFileSync(resolve(dir, file), 'utf8');
      for (const stmt of sqlText.split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean)) {
        sqlite.exec(stmt);
      }
    }
    sqlite.exec(buildDemoSeedSql(1_700_000_000_000));
    const db = drizzle(sqlite, { schema }) as unknown as Database;
    const rows = listActivePublicListings(db, { includeDemo: true });
    return rows.then((listings) => {
      expect(listings.length).toBeGreaterThan(0);
      const flat = JSON.stringify(listings);
      expect(flat).not.toContain('phone');
      expect(flat).not.toMatch(/84976701703/);
    });
  });
});

describe('submit notification message (QA fix E)', () => {
  it('formats the Vietnamese message with masked phone and admin link', () => {
    const msg = buildSubmittedMessage({
      publicId: 'AB12CD',
      title: 'Phòng trọ gần trường ĐH',
      priceMonth: 3_500_000,
      wardName: 'P. Tân Phong',
      areaName: 'Quận 7',
      phoneMasked: '+84 98 765 43xx',
      hasOtherListings: false,
      origin: 'https://phongtrohcm.com',
    });
    expect(msg).toContain('#AB12CD');
    expect(msg).toContain('3,5 triệu/tháng');
    expect(msg).toContain('+84 98 765 43xx');
    expect(msg).toContain('mới');
    expect(msg).toContain('https://phongtrohcm.com/admin/duyet');
    // never leaks the full phone
    expect(msg).not.toContain('9876543');
  });
});
