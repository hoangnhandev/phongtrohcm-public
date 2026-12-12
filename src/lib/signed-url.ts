export const SIGNED_DOC_DEFAULT_TTL_SEC = 300; // 5 minutes

export interface SignedDocPayload {
  v: 1;
  vid: string;
  key: string;
  exp: number;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function hmacSha256(secret: string, data: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return new Uint8Array(sig);
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export async function signPrivateDocToken(params: {
  verificationId: string;
  fileKey: string;
  secret: string;
  nowSec?: number;
  ttlSec?: number;
}): Promise<{ token: string; expiresAt: number }> {
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const ttlSec = params.ttlSec ?? SIGNED_DOC_DEFAULT_TTL_SEC;
  const expiresAt = nowSec + ttlSec;

  const payload: SignedDocPayload = {
    v: 1,
    vid: params.verificationId,
    key: params.fileKey,
    exp: expiresAt,
  };

  const enc = new TextEncoder();
  const payloadB64 = toBase64Url(enc.encode(JSON.stringify(payload)));
  const sigBytes = await hmacSha256(params.secret, payloadB64);
  const sigB64 = toBase64Url(sigBytes);

  return {
    token: `${payloadB64}.${sigB64}`,
    expiresAt,
  };
}

export type VerifyPrivateDocResult =
  | { ok: true; payload: SignedDocPayload }
  | { ok: false; reason: 'invalid' | 'expired' };

export async function verifyPrivateDocToken(
  token: string,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<VerifyPrivateDocResult> {
  if (!token || typeof token !== 'string') {
    return { ok: false, reason: 'invalid' };
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, reason: 'invalid' };
  }

  const [payloadB64, sigB64] = parts;
  const sigBytes = fromBase64Url(sigB64);
  if (!sigBytes) return { ok: false, reason: 'invalid' };

  const expectedSig = await hmacSha256(secret, payloadB64);
  if (!timingSafeEqual(sigBytes, expectedSig)) {
    return { ok: false, reason: 'invalid' };
  }

  const payloadBytes = fromBase64Url(payloadB64);
  if (!payloadBytes) return { ok: false, reason: 'invalid' };

  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as Partial<SignedDocPayload>;
    if (
      parsed.v !== 1 ||
      typeof parsed.vid !== 'string' ||
      typeof parsed.key !== 'string' ||
      !parsed.key.startsWith('private/') ||
      typeof parsed.exp !== 'number'
    ) {
      return { ok: false, reason: 'invalid' };
    }

    if (nowSec > parsed.exp) {
      return { ok: false, reason: 'expired' };
    }

    return {
      ok: true,
      payload: parsed as SignedDocPayload,
    };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

export function buildSignedVerificationUrl(verificationId: string, token: string): string {
  return `/api/v1/admin/verifications/${encodeURIComponent(verificationId)}/file?token=${encodeURIComponent(token)}`;
}
