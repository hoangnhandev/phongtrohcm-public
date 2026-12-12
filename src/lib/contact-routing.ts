export const DEFAULT_HOTLINE_DISPLAY = '0976 701 703';
export const DEFAULT_HOTLINE_E164 = '+84976701703';
export const DEFAULT_HOTLINE_ZALO_URL = 'https://zalo.me/0976701703';

export interface ResolvedListingContact {
  label: string;
  phone_display: string;
  phone_href: string;
  zalo_href: string;
  is_managed: boolean;
}

export interface ContactRoutingInput {
  owner_kind: 'partner' | 'self';
  landlord?: {
    public_name?: string | null;
    call_phone?: string | null;
    zalo_phone?: string | null;
    /** Fallback: the auth user's verified phone (users.phone_e164 with phone_verified_at). */
    user_phone_e164?: string | null;
    /** Fallback display name when the profile has none. */
    user_display_name?: string | null;
  } | null;
  hotline?: string | null;
}

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

export function phoneToZaloHref(phone: string): string {
  const digits = normalizePhoneDigits(phone);
  if (!digits) return DEFAULT_HOTLINE_ZALO_URL;
  if (digits.startsWith('84')) {
    return `https://zalo.me/0${digits.slice(2)}`;
  }
  return `https://zalo.me/${digits}`;
}

export function phoneToTelHref(phone: string): string {
  const trimmed = phone.trim();
  const digits = normalizePhoneDigits(trimmed);
  if (!digits) return `tel:${DEFAULT_HOTLINE_E164}`;
  if (digits.startsWith('0') && digits.length === 10) {
    return `tel:+84${digits.slice(1)}`;
  }
  if (digits.startsWith('84') && digits.length >= 10) {
    return `tel:+${digits}`;
  }
  return `tel:${trimmed.replace(/\s+/g, '')}`;
}

export function formatPhoneDisplay(phone: string): string {
  const digits = normalizePhoneDigits(phone);
  const local = digits.startsWith('84') ? `0${digits.slice(2)}` : digits;
  if (local.length === 10) {
    return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
  }
  return phone.trim();
}

/**
 * Resolve public contact routing for a listing.
 * Hard rule: owner_kind === 'partner' ALWAYS routes to phongtrohcm.com hotline;
 * partner private contact info is never accepted or exposed.
 */
export function resolveListingContact(input: ContactRoutingInput): ResolvedListingContact {
  const hotlineRaw = input.hotline?.trim() || DEFAULT_HOTLINE_DISPLAY;
  const hotlineContact: ResolvedListingContact = {
    label: 'Nhân — phongtrohcm.com',
    phone_display: formatPhoneDisplay(hotlineRaw),
    phone_href: phoneToTelHref(hotlineRaw),
    zalo_href: phoneToZaloHref(hotlineRaw),
    is_managed: true,
  };

  if (input.owner_kind === 'partner') {
    return hotlineContact;
  }

  const callPhone =
    input.landlord?.call_phone?.trim() || input.landlord?.user_phone_e164?.trim();
  if (!callPhone) {
    return {
      ...hotlineContact,
      is_managed: false,
    };
  }

  const zaloPhone = input.landlord?.zalo_phone?.trim() || callPhone;
  return {
    label:
      input.landlord?.public_name?.trim() ||
      input.landlord?.user_display_name?.trim() ||
      'Chủ nhà',
    phone_display: formatPhoneDisplay(callPhone),
    phone_href: phoneToTelHref(callPhone),
    zalo_href: phoneToZaloHref(zaloPhone),
    is_managed: false,
  };
}
