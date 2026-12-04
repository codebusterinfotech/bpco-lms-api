// src/modules/learner/link-click-token.ts
//
// OP182 (DEC-222 answer 3a): the address an External link lesson's button opens. It goes through our
// server, which records the click before sending the browser on to the site. The address is signed
// for one workspace, enrolment, lesson and learner, and lasts 12 hours (each lesson load gives a new
// one), so it needs no sign-in cookie: it works however long the page was open, and another site
// cannot make a learner's browser complete a lesson. Signed with JWT_ACCESS_SECRET under its own
// purpose, so it can never be used as, or made from, a sign-in token.
import { createHmac, timingSafeEqual } from 'crypto';

const PURPOSE = 'op182-link-click';
export const LINK_CLICK_TTL_MS = 12 * 3600_000;

/** s = workspace schema, e = enrolment, l = lesson, u = learner, x = expiry (ms since 1970). */
export interface LinkClick {
  s: string;
  e: string;
  l: string;
  u: string;
  x: number;
}

function secret(): string {
  const key = process.env.JWT_ACCESS_SECRET;
  if (!key) throw new Error('JWT_ACCESS_SECRET is not set');
  return key;
}
const mac = (body: string) => createHmac('sha256', secret()).update(`${PURPOSE}.${body}`).digest('base64url');

/** "<body>.<signature>", both base64url. */
export function signLinkClick(c: Omit<LinkClick, 'x'>, nowMs = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...c, x: nowMs + LINK_CLICK_TTL_MS })).toString('base64url');
  return `${body}.${mac(body)}`;
}

/**
 * The claims of a link we signed, or null when the signature is wrong or the shape is not ours.
 * `expired` is true past its 12 hours (the claims are still ours, so the caller can send the
 * learner back to the lesson page for a fresh link).
 */
export function readLinkClick(token: string, nowMs = Date.now()): { claims: LinkClick; expired: boolean } | null {
  const [body, sig, extra] = (token ?? '').split('.');
  if (!body || !sig || extra !== undefined) return null;
  const want = Buffer.from(mac(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let claims: LinkClick;
  try {
    claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as LinkClick;
  } catch {
    return null;
  }
  const ok = (v: unknown) => typeof v === 'string' && v.length > 0;
  if (!ok(claims.s) || !ok(claims.e) || !ok(claims.l) || !ok(claims.u) || typeof claims.x !== 'number') return null;
  return { claims, expired: nowMs > claims.x };
}
