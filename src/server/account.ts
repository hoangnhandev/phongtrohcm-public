import { and, count, eq, ne } from 'drizzle-orm';
import type { Database } from '@/db';
import { landlordProfiles, leads, listings, users, verifications } from '@/db/schema';
import { validateProfileUpdateInput } from '@/lib/account';
import type { SessionUser } from '@/server/auth';

export interface AccountProfile {
  display_name: string;
  zalo_phone: string | null;
  bio: string | null;
  verified_level: 'none' | 'owner';
}

export interface AccountSummary {
  profile: AccountProfile;
  listing_count: number;
  new_leads_count: number;
  approved_verifications: number;
}

export class AccountError extends Error {
  status: number;
  message_vi: string;

  constructor(status: number, messageVi: string) {
    super(messageVi);
    this.status = status;
    this.message_vi = messageVi;
  }
}

export async function getAccountSummary(
  db: Database,
  user: SessionUser
): Promise<AccountSummary> {
  const [profileRow, listingCountRows, newLeadRows, verificationRows] = await Promise.all([
    db
      .select()
      .from(landlordProfiles)
      .where(eq(landlordProfiles.user_id, user.id))
      .get(),
    db
      .select({ value: count() })
      .from(listings)
      .where(and(eq(listings.landlord_id, user.id), ne(listings.status, 'deleted'))),
    db
      .select({ value: count() })
      .from(leads)
      .innerJoin(listings, eq(leads.listing_id, listings.id))
      .where(and(eq(listings.landlord_id, user.id), eq(leads.stage, 'new'))),
    db
      .select({ value: count() })
      .from(verifications)
      .where(and(eq(verifications.user_id, user.id), eq(verifications.status, 'approved'))),
  ]);

  const displayName =
    profileRow?.public_name?.trim() || user.display_name?.trim() || 'Chủ nhà';

  return {
    profile: {
      display_name: displayName,
      zalo_phone: profileRow?.zalo_phone ?? user.phone_e164 ?? null,
      bio: profileRow?.bio ?? null,
      verified_level: profileRow?.verified_level ?? 'none',
    },
    listing_count: Number(listingCountRows[0]?.value ?? 0),
    new_leads_count: Number(newLeadRows[0]?.value ?? 0),
    approved_verifications: Math.min(3, Number(verificationRows[0]?.value ?? 0)),
  };
}

export async function updateAccountProfile(
  db: Database,
  user: SessionUser,
  rawInput: unknown
): Promise<AccountProfile> {
  const validated = validateProfileUpdateInput(rawInput);
  if (!validated.ok) {
    throw new AccountError(400, validated.error);
  }

  const now = Math.floor(Date.now() / 1000);
  const { display_name, zalo_phone, bio } = validated.data;

  await db
    .update(users)
    .set({
      display_name,
      updated_at: now,
    })
    .where(eq(users.id, user.id));

  const existing = await db
    .select()
    .from(landlordProfiles)
    .where(eq(landlordProfiles.user_id, user.id))
    .get();

  if (existing) {
    await db
      .update(landlordProfiles)
      .set({
        public_name: display_name,
        zalo_phone,
        bio,
        updated_at: now,
      })
      .where(eq(landlordProfiles.user_id, user.id));

    return {
      display_name,
      zalo_phone,
      bio,
      verified_level: existing.verified_level,
    };
  }

  await db.insert(landlordProfiles).values({
    user_id: user.id,
    public_name: display_name,
    zalo_phone,
    call_phone: user.phone_e164 ?? null,
    bio,
    verified_level: 'none',
    is_demo: false,
    created_at: now,
    updated_at: now,
  });

  return {
    display_name,
    zalo_phone,
    bio,
    verified_level: 'none',
  };
}
