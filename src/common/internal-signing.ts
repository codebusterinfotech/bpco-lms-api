// src/common/internal-signing.ts
//
// Signed internal calls between the LMS and the marketing API (BP-2.1, DEC-15).
// Same scheme in both directions; the marketing API gets a copy when it switches.
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto';

export const INTERNAL_HEADERS = {
  keyId: 'x-elevity-key-id',
  timestamp: 'x-elevity-timestamp',
  requestId: 'x-elevity-request-id',
  signature: 'x-elevity-signature',
} as const;

/** Allowed clock difference (DEC-15: 5 minutes). */
export const INTERNAL_WINDOW_SEC = 300;

/** The exact text that is signed. `path` is the full path with query, e.g. /api/v1/internal/ping?x=1. */
export function canonicalRequest(method: string, path: string, timestamp: string, requestId: string, body: Buffer | string): string {
  const bodyHash = createHash('sha256').update(body ?? '').digest('hex');
  return [method.toUpperCase(), path, timestamp, requestId, bodyHash].join('\n');
}

export function signCanonical(secret: string, canonical: string): string {
  return createHmac('sha256', secret).update(canonical).digest('hex');
}

/** Timing-safe comparison of two hex signatures. */
export function signaturesMatch(a: string, b: string): boolean {
  const x = Buffer.from(a ?? '', 'hex');
  const y = Buffer.from(b ?? '', 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** Headers for a signed internal request (the caller sends `body` byte-for-byte as signed). */
export function signInternalRequest(input: {
  method: string;
  path: string;
  body?: string;
  keyId: string;
  secret: string;
  now?: number;
  requestId?: string;
}): Record<string, string> {
  const timestamp = String(Math.floor((input.now ?? Date.now()) / 1000));
  const requestId = input.requestId ?? randomUUID();
  const signature = signCanonical(input.secret, canonicalRequest(input.method, input.path, timestamp, requestId, input.body ?? ''));
  return {
    [INTERNAL_HEADERS.keyId]: input.keyId,
    [INTERNAL_HEADERS.timestamp]: timestamp,
    [INTERNAL_HEADERS.requestId]: requestId,
    [INTERNAL_HEADERS.signature]: signature,
  };
}

/** "id1:secret1,id2:secret2" → Map (two active keys for rotation). */
export function parseKeys(raw: string | undefined): Map<string, string> {
  const keys = new Map<string, string>();
  for (const part of (raw ?? '').split(',')) {
    const i = part.indexOf(':');
    if (i <= 0) continue;
    const id = part.slice(0, i).trim();
    const secret = part.slice(i + 1).trim();
    if (id && secret) keys.set(id, secret);
  }
  return keys;
}

// ---- One-time jump tokens (BP-3.7) --------------------------------------------
// A short-lived token the LMS puts in a browser link to the portal ("Billing"),
// signed with an LMS → marketing key. Format: <keyId>.<payload base64url>.<hmac hex>.

export interface JumpPayload {
  /** LMS workspace id. */
  w: string;
  /** Email of the admin who clicked. */
  e: string;
  /** SEC95: LMS login (identity) id of the admin who clicked; the portal matches it to the stored owner. */
  i?: string;
  /** Expiry, unix seconds. */
  x: number;
  /** One-time id (the receiver refuses a second use). */
  n: string;
}

export function signJumpToken(keyId: string, secret: string, payload: JumpPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${keyId}.${body}.${signCanonical(secret, `jump\n${keyId}\n${body}`)}`;
}

/** The payload when the signature (any active key) and expiry are right; otherwise the reason. */
export function verifyJumpToken(token: string, keys: Map<string, string>, nowSec = Math.floor(Date.now() / 1000)):
  | { ok: true; payload: JumpPayload }
  | { ok: false; reason: 'malformed' | 'unknown_key' | 'bad_signature' | 'expired' } {
  const [keyId, body, sig] = (token ?? '').split('.');
  if (!keyId || !body || !sig) return { ok: false, reason: 'malformed' };
  const secret = keys.get(keyId);
  if (!secret) return { ok: false, reason: 'unknown_key' };
  if (!signaturesMatch(sig, signCanonical(secret, `jump\n${keyId}\n${body}`))) return { ok: false, reason: 'bad_signature' };
  let payload: JumpPayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as JumpPayload;
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (typeof payload.x !== 'number' || payload.x < nowSec) return { ok: false, reason: 'expired' };
  return { ok: true, payload };
}
