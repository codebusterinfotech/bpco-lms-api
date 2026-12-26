// src/common/sso-token.ts
//
// SW26 (client copy): the sign-in token of the client's own apps, read here the way those apps
// read it. Their main app sends a person's browser to "/sso?t=<token>"; the code that receives
// it there does this:
//   - base64 to bytes; AES-CBC with the shared key, the first 16 bytes of the key as IV;
//   - the text is split at ";": part 1 is the person number, part 3 the time (unix seconds);
//     the time keeps only its digits, so whatever fills the last block does not matter;
//   - a token older than 120 seconds is refused.
// Two things are stricter here than there, and no sender that works there breaks on them:
//   - a time more than 120 seconds ahead is refused (such a token would not end);
//   - every token ends after 120 seconds, with no exception.
// The scheme has no check that the text was not changed on the way, so everything that does
// not read as a whole, well-formed token is refused, and the caller counts those per address.
import { createCipheriv, createDecipheriv } from 'crypto';
import { SSO_TOKEN_MAX_AGE_SEC, SSO_TOKEN_MAX_AHEAD_SEC } from './sso';

export type SsoTokenProblem = 'invalid' | 'expired';

/** Why a token was refused. "expired" is a real token that is too old; everything else is "invalid". */
export class SsoTokenError extends Error {
  constructor(readonly problem: SsoTokenProblem) {
    super(`SSO token ${problem}`);
  }
}

const CIPHERS: Record<number, string> = { 16: 'aes-128-cbc', 24: 'aes-192-cbc', 32: 'aes-256-cbc' };
const BLOCK = 16;
/** A real token is a few blocks long. */
const MAX_TOKEN_LENGTH = 1024;
/** A person number: letters, digits, dot, dash, underscore. The client's numbers are digits. */
const PERSON_NUMBER = /^[A-Za-z0-9._-]{1,50}$/;

const invalid = (): SsoTokenError => new SsoTokenError('invalid');

/** The person number and the time inside a token, or SsoTokenError. `key` is 16, 24 or 32 bytes (ssoEncKey). */
export function readSsoToken(token: string, key: Buffer, nowSec: number): { personNumber: string; issuedAt: number } {
  // In an address a "+" that was not escaped arrives as a space; "-" and "_" are the URL kind of base64.
  const b64 = String(token ?? '').trim().replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
  if (!b64 || b64.length > MAX_TOKEN_LENGTH || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw invalid();
  const data = Buffer.from(b64, 'base64');
  if (data.length === 0 || data.length % BLOCK !== 0) throw invalid();

  let text: string;
  try {
    const decipher = createDecipheriv(CIPHERS[key.length], key, key.subarray(0, BLOCK));
    decipher.setAutoPadding(false); // the filling is not checked; the digits rule below deals with it
    // A wrong key gives bytes that are not text: refused here, as the client's code refuses them.
    text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat([decipher.update(data), decipher.final()]));
  } catch {
    throw invalid();
  }

  const parts = text.split(';');
  if (parts.length < 3) throw invalid();
  const personNumber = parts[0].trim();
  const digits = parts[2].replace(/\D/g, '');
  if (!PERSON_NUMBER.test(personNumber) || !/^\d{1,12}$/.test(digits)) throw invalid();

  const issuedAt = Number(digits);
  if (issuedAt - nowSec > SSO_TOKEN_MAX_AHEAD_SEC) throw invalid();
  if (nowSec - issuedAt > SSO_TOKEN_MAX_AGE_SEC) throw new SsoTokenError('expired');
  return { personNumber, issuedAt };
}

/**
 * A token as the client's app makes it: "<person number>;<middle>;<unix seconds>". Used by the
 * test page, which stands in for that app, and by the tests. The middle part is not read by anyone.
 */
export function makeSsoToken(personNumber: string, key: Buffer, nowSec: number, middle = ''): string {
  const cipher = createCipheriv(CIPHERS[key.length], key, key.subarray(0, BLOCK));
  return Buffer.concat([cipher.update(`${personNumber};${middle};${nowSec}`, 'utf8'), cipher.final()]).toString('base64');
}
