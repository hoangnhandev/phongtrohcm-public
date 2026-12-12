import { ulid } from 'ulid';

const CROCKFORD_BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Generate a lexicographically sortable ULID string. */
export function newId(): string {
  return ulid();
}

/** Generate a 6-character Crockford base32 public_id for listings. */
export function newPublicId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += CROCKFORD_BASE32[(bytes[i] ?? 0) & 31];
  }
  return out;
}
