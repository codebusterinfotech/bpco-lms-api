// src/common/crypto/email-crypto.ts
//
// Email at rest (security hardening): a user's address is never stored in
// plaintext. Every row keeps two derived values instead:
//
//   email_hash — HMAC-SHA256(normalised email, EMAIL_HASH_KEY), hex. Deterministic,
//                so it is the ONLY thing we can look up / index / unique-constrain on.
//   email_enc  — AES-256-GCM(normalised email, EMAIL_ENCRYPTION_KEY). Non-deterministic
//                (fresh IV per write), so it is display/send-only and can never be
//                compared in SQL.
//
// IMPORTANT: because email_enc is non-deterministic, `where: { email: '…' }` on an
// entity that uses `emailTransformer` will NEVER match — the transformer encrypts the
// operand with a fresh IV. Always look users up by `emailHash: emailHash(input)`.
import { createHmac } from 'crypto';
import { ValueTransformer } from 'typeorm';
import {
  decryptSecret,
  decryptSecretSafe,
  encryptSecret,
  resetSecretBoxKey,
} from './secret-box';

let cachedHashKey: Buffer | null = null;

/** HMAC key from EMAIL_HASH_KEY. Any secret ≥32 chars. */
function hashKey(): Buffer {
  if (cachedHashKey) return cachedHashKey;
  const raw = process.env.EMAIL_HASH_KEY ?? '';
  if (raw.length < 32) {
    throw new Error(
      'EMAIL_HASH_KEY must be at least 32 characters. Generate one with: openssl rand -hex 32',
    );
  }
  cachedHashKey = Buffer.from(raw, 'utf8');
  return cachedHashKey;
}

/** Test/CLI hook — re-read the keys after process.env changes. */
export function resetEmailCryptoKeys(): void {
  cachedHashKey = null;
  resetSecretBoxKey();
}

/** Canonical form every hash and ciphertext is derived from. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Deterministic lookup key. Safe to index and unique-constrain. */
export function emailHash(email: string): string {
  return createHmac('sha256', hashKey()).update(normalizeEmail(email)).digest('hex');
}

/** AES-256-GCM ciphertext of the normalised address. */
export function encryptEmail(email: string): string {
  return encryptSecret(normalizeEmail(email));
}

/** Inverse of encryptEmail. Throws on a tampered or wrong-key payload. */
export function decryptEmail(payload: string): string {
  return decryptSecret(payload);
}

/**
 * Decrypt for display. Never throws — a row written under a rotated/lost key
 * degrades to a placeholder instead of breaking the whole user list.
 */
export function decryptEmailSafe(payload: string | null | undefined): string {
  if (!payload) return '';
  return decryptSecretSafe(payload, '(unavailable)');
}

/** `jo•••@example.com` — for logs and any surface that shouldn't carry the full address. */
export function maskEmail(email: string): string {
  const [local, domain] = normalizeEmail(email).split('@');
  if (!domain) return '•••';
  const head = local.slice(0, 2);
  return `${head}${'•'.repeat(Math.max(3, local.length - 2))}@${domain}`;
}

/**
 * TypeORM column transformer for the `email_enc` column: entities keep a plain
 * `email: string` property and never see ciphertext. Read the IMPORTANT note at
 * the top of this file before writing a query that filters on it.
 */
export const emailTransformer: ValueTransformer = {
  to: (value: string | null): string | null => (value == null ? null : encryptEmail(value)),
  from: (value: string | null): string | null => (value == null ? null : decryptEmailSafe(value)),
};

/** A search term of this shape is treated as a full address and matched by hash. */
export function isEmailLike(term: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(term.trim());
}

/**
 * WHERE fragment for a "name or email" search box over a table whose email is
 * encrypted. ILIKE can't touch ciphertext, so a term that looks like a full
 * address is matched exactly against email_hash; anything else searches name
 * only. Appends its own $n params to `params` and returns the SQL.
 */
export function nameOrEmailSearchSql(
  alias: string,
  term: string,
  params: unknown[],
): string {
  params.push(`%${term}%`);
  const clauses = [`${alias}.name ILIKE $${params.length}`];
  if (isEmailLike(term)) {
    params.push(emailHash(term));
    clauses.push(`${alias}.email_hash = $${params.length}`);
  }
  return `(${clauses.join(' OR ')})`;
}
