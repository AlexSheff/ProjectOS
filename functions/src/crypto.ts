import * as crypto from 'node:crypto';
import {getAuth} from 'firebase-admin/auth';
import {Firestore, Timestamp} from 'firebase-admin/firestore';

export interface VerifiedCaller {
  uid: string;
  email: string;
}

export interface SecretKeyEntry {
  kid: string;
  rawKey: string;
}

export interface DecryptedSecretResult<T extends object> {
  payload: T;
  keyVersion: string;
  needsReencrypt: boolean;
}

export function deriveKey(masterKey: string, salt = 'projectos-cf-v2'): Buffer {
  if (!masterKey || masterKey.trim().length < 16) {
    throw new Error('Server secret ENCRYPTION_MASTER_KEY is missing or too short (min 16 chars).');
  }
  return crypto.scryptSync(masterKey, salt, 32);
}

function deriveLegacySha256Key(masterKey: string): Buffer {
  if (!masterKey || masterKey.trim().length < 16) {
    throw new Error('Server secret ENCRYPTION_MASTER_KEY is missing or too short (min 16 chars).');
  }
  return crypto.createHash('sha256').update(masterKey, 'utf8').digest();
}

export function parseKeyRing(
  primaryKey: string,
  previousKeysRaw = ''
): {primary: SecretKeyEntry; fallbacks: SecretKeyEntry[]} {
  const primary: SecretKeyEntry = {kid: 'v2_primary', rawKey: primaryKey};
  const fallbacks: SecretKeyEntry[] = [];
  if (previousKeysRaw.trim()) {
    const entries = previousKeysRaw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length >= 16);
    entries.forEach((entry, idx) => {
      const colonIdx = entry.indexOf(':');
      if (colonIdx > 0 && colonIdx < 24) {
        const kid = entry.slice(0, colonIdx).trim();
        const rawKey = entry.slice(colonIdx + 1).trim();
        if (rawKey.length >= 16) {
          fallbacks.push({kid, rawKey});
        }
      } else {
        fallbacks.push({kid: `prev_${idx + 1}`, rawKey: entry});
      }
    });
  }
  return {primary, fallbacks};
}

/**
 * Encrypts a JSON payload using AES-256-GCM with a fresh 96-bit CSPRNG nonce,
 * scrypt-derived 256-bit key, and optional AAD (e.g., `channel:<id>:<uid>`) so
 * ciphertexts cannot be transplanted across documents or owners.
 */
export function encryptJsonSecret(
  payload: Record<string, unknown>,
  masterKey: string,
  aad?: string,
  kid = 'v2_primary'
): string {
  const key = deriveKey(masterKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) {
    cipher.setAAD(Buffer.from(aad, 'utf8'));
  }
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const packed = Buffer.concat([iv, tag, encrypted]).toString('base64');
  return `v2:${kid}:${packed}`;
}

function tryDecryptV2Blob<T extends object>(
  packedBase64: string,
  rawKey: string,
  aad?: string
): T {
  const raw = Buffer.from(packedBase64, 'base64');
  if (raw.length < 29) {
    throw new Error('Encrypted secret payload is malformed.');
  }
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const key = deriveKey(rawKey);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  if (aad) {
    decipher.setAAD(Buffer.from(aad, 'utf8'));
  }
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

function tryDecryptLegacyV1Blob<T extends object>(encoded: string, rawKey: string): T {
  const raw = Buffer.from(encoded, 'base64');
  if (raw.length < 29) {
    throw new Error('Encrypted secret payload is malformed.');
  }
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const key = deriveLegacySha256Key(rawKey);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

/**
 * Decrypts using primary key first, then falls back cleanly through `previousKeysRaw`
 * (for zero-downtime key rotation and recovery) and legacy v1 payloads.
 */
export function decryptJsonSecretWithKeyRing<T extends object>(
  encoded: string,
  primaryKey: string,
  options?: {previousKeysRaw?: string; aad?: string}
): DecryptedSecretResult<T> {
  const {primary, fallbacks} = parseKeyRing(primaryKey, options?.previousKeysRaw || '');
  const aad = options?.aad;

  if (encoded.startsWith('v2:')) {
    const firstColon = encoded.indexOf(':', 3);
    if (firstColon < 0) {
      throw new Error('Malformed v2 secret envelope.');
    }
    const kid = encoded.slice(3, firstColon);
    const packed = encoded.slice(firstColon + 1);

    try {
      const payload = tryDecryptV2Blob<T>(packed, primary.rawKey, aad);
      return {payload, keyVersion: kid, needsReencrypt: kid !== primary.kid};
    } catch (primaryErr) {
      for (const fb of fallbacks) {
        try {
          const payload = tryDecryptV2Blob<T>(packed, fb.rawKey, aad);
          return {payload, keyVersion: fb.kid, needsReencrypt: true};
        } catch {
          // Try next fallback key
        }
      }
      throw primaryErr;
    }
  }

  // Legacy v1 (no AAD, sha256 key)
  try {
    const payload = tryDecryptLegacyV1Blob<T>(encoded, primary.rawKey);
    return {payload, keyVersion: 'v1_legacy', needsReencrypt: true};
  } catch (v1Err) {
    for (const fb of fallbacks) {
      try {
        const payload = tryDecryptLegacyV1Blob<T>(encoded, fb.rawKey);
        return {payload, keyVersion: fb.kid, needsReencrypt: true};
      } catch {
        // Try next fallback key
      }
    }
    throw v1Err;
  }
}

export function decryptJsonSecret<T extends object>(
  encoded: string,
  masterKey: string,
  options?: {previousKeysRaw?: string; aad?: string}
): T {
  return decryptJsonSecretWithKeyRing<T>(encoded, masterKey, options).payload;
}

export function signOAuthState(payload: Record<string, unknown>, signingSecret: string): string {
  const key = deriveLegacySha256Key(signingSecret);
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', key).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyOAuthState<T extends Record<string, unknown>>(
  stateToken: string,
  signingSecret: string,
  previousKeysRaw = ''
): T {
  const parts = stateToken.split('.');
  if (parts.length !== 2) {
    throw new Error('Invalid OAuth state format.');
  }
  const [body, sig] = parts;
  const {primary, fallbacks} = parseKeyRing(signingSecret, previousKeysRaw);
  const candidates = [primary, ...fallbacks];
  let matched = false;
  for (const candidate of candidates) {
    const key = deriveLegacySha256Key(candidate.rawKey);
    const expectedSig = crypto.createHmac('sha256', key).update(body).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      matched = true;
      break;
    }
  }
  if (!matched) {
    throw new Error('OAuth state signature verification failed.');
  }
  const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & {
    exp?: number;
  };
  if (typeof decoded.exp === 'number' && Date.now() > decoded.exp) {
    throw new Error('OAuth state token expired.');
  }
  return decoded;
}

export function generatePkcePair(): {codeVerifier: string; codeChallenge: string} {
  const codeVerifier = crypto.randomBytes(48).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return {codeVerifier, codeChallenge};
}

export function generateRandomNonce(bytes = 18): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function assertSafeExternalHttpsUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS URLs are permitted for external integrations.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URL authority are forbidden.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^0x/i.test(host) ||
    /^\d+$/.test(host) ||
    host === '::1' ||
    /^fe80:/i.test(host) ||
    /^fc00:/i.test(host) ||
    /^fd[0-9a-f]{2}:/i.test(host) ||
    host.includes('metadata.google')
  ) {
    throw new Error('Blocked private, metadata, or loopback hostname for SSRF protection.');
  }
  return parsed;
}

export async function verifyCallerToken(authHeader: string | undefined): Promise<VerifiedCaller> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing Bearer authorization header.');
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  const decoded = await getAuth().verifyIdToken(idToken, true);
  if (!decoded.email_verified) {
    throw new Error('Verified email address is required.');
  }
  return {
    uid: decoded.uid,
    email: decoded.email || '',
  };
}

export async function enforceRateLimit(
  db: Firestore,
  uid: string,
  action: string,
  maxPerWindow: number,
  windowMs = 60_000
): Promise<void> {
  const bucketKey = `${uid}_${action}_${windowMs}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const ref = db.collection('rateLimits').doc(bucketKey);
  const now = Date.now();
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() as {windowStartMs?: number; count?: number} | undefined;
    const windowStart = data?.windowStartMs ?? 0;
    const withinWindow = now - windowStart < windowMs;
    const nextCount = withinWindow ? (data?.count ?? 0) + 1 : 1;
    if (nextCount > maxPerWindow) {
      throw new Error(`Rate limit exceeded for ${action}. Try again shortly.`);
    }
    tx.set(ref, {
      ownerId: uid,
      windowStartMs: withinWindow ? windowStart : now,
      count: nextCount,
      updatedAt: Timestamp.now(),
    });
  });
}
