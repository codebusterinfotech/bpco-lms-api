// src/common/crypto/secret-box.ts
//
// AES-256-GCM for secrets the app must be able to read back: email addresses,
// TOTP seeds, and anything else that is sensitive at rest but not a password
// (passwords stay one-way bcrypt hashes — never encrypt those).
//
// Key: EMAIL_ENCRYPTION_KEY (64 hex chars). It is named for its first use; it is
// the application's single data-at-rest key. Rotating it invalidates every
// ciphertext, so re-encrypt with scripts/encrypt-emails.ts and re-enrol TOTP.
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12; // GCM standard
const VERSION = 'v1'; // lets us rotate the scheme later without ambiguity

let cachedKey: Buffer | null = null;

function key(): Buffer {
  if (cachedKey) return cachedKey;
  const raw = process.env.EMAIL_ENCRYPTION_KEY ?? '';
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new Error(
      'EMAIL_ENCRYPTION_KEY must be 64 hex characters (32 bytes). Generate one with: openssl rand -hex 32',
    );
  }
  cachedKey = Buffer.from(raw, 'hex');
  return cachedKey;
}

/** Test/CLI hook — re-read the key after process.env changes. */
export function resetSecretBoxKey(): void {
  cachedKey = null;
}

/** `v1:<iv>:<authTag>:<ciphertext>`, all base64. */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [VERSION, iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

/** Inverse of encryptSecret. Throws on a tampered or wrong-key payload. */
export function decryptSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error('Unrecognised encrypted payload.');
  }
  const [, iv, tag, ct] = parts;
  const decipher = createDecipheriv(ALGORITHM, key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
}

/** Decrypt for display — never throws; unreadable ciphertext degrades to a fallback. */
export function decryptSecretSafe(payload: string | null | undefined, fallback = ''): string {
  if (!payload) return fallback;
  try {
    return decryptSecret(payload);
  } catch {
    return fallback;
  }
}
