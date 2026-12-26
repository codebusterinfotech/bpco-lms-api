// src/modules/auth/sign-in-reason.ts
import { HttpException, Logger } from '@nestjs/common';
import type { SignInFailReason, SignInMethod, SignInSource } from '../../entities/tenant/sign-in-event.entity';
import type { SignInEntry, SignInEventService } from '../../common/services/sign-in-event.service';
import type { IdentityService } from '../../database/identity/identity.service';

const logger = new Logger('SignInEvents');

/** A sign-in row's fields apart from event, result and reason. */
export type SignInFields = Omit<SignInEntry, 'event' | 'result' | 'reason'>;

/** How a sign-in came in, for its "Sign-in activity" row (OP71). Carried through the 2FA step. */
export interface SignInVia {
  method: SignInMethod;
  source: SignInSource | null;
}

/**
 * The "Sign-in activity" reason for a refused sign-in, from the error it answers with (OP71).
 * Null for anything that is not a sign-in refusal (a fault), which is then not recorded.
 */
export function signInFailReason(err: unknown): SignInFailReason | null {
  if (!(err instanceof HttpException)) return null;
  const body = err.getResponse() as { code?: string } | string;
  const code = typeof body === 'object' ? body?.code : undefined;
  switch (code) {
    case 'AUTH_ACCOUNT_DEACTIVATED':
      return 'deactivated';
    case 'AUTH_INVITE_PENDING':
      return 'invite_pending';
    case 'AUTH_ACCOUNT_LOCKED':
    case 'AUTH_ACCOUNT_DISABLED':
      return 'locked';
    case 'TENANT_PAUSED':
    case 'TENANT_SUSPENDED':
      return 'workspace_blocked';
    case 'AUTH_GOOGLE_REQUIRED':
    case 'AUTH_PASSWORD_REQUIRED':
    case 'AUTH_SSO_REQUIRED': // SW17: a learner tried another way in than the client's app
      return 'wrong_auth_method';
    case 'AUTH_CAPTCHA_REQUIRED':
    case 'AUTH_CAPTCHA_FAILED':
      return 'captcha';
    default:
      return null;
  }
}

/**
 * A person-level event (OP71, DEC-186): a row in every workspace the person belongs to, with
 * their member id there. No person (unknown email) or no workspace: our platform log only.
 * Never throws.
 */
export async function recordForPerson(
  events: SignInEventService,
  identities: IdentityService,
  identityId: string | null,
  entry: SignInEntry,
): Promise<void> {
  try {
    const where = identityId ? await identities.memberSchemas(identityId) : [];
    if (where.length) await events.recordInEach(entry, where);
    else await events.recordPlatform(entry);
  } catch (err) {
    logger.error(`sign-in event write failed: ${(err as Error).message}`);
  }
}

/**
 * The login's wrong-password count after this try, from the identity read before it
 * (same rule as IdentityService.recordFailedPassword: after an ended lock it starts at 1).
 */
export function nextAttemptNo(identity: { failedLoginCount: number; lockedUntil: Date | null }): number {
  return identity.lockedUntil && identity.lockedUntil <= new Date() ? 1 : (identity.failedLoginCount ?? 0) + 1;
}
