// src/modules/auth/current-password.ts
//
// "Your current password" checks on signed-in routes (2FA setup, disable, new recovery codes,
// change password). SEC66: these used to allow unlimited guesses from a stolen session. Now a
// wrong password counts toward the same lockout as sign-in (5 tries, DEC-25), and a locked person
// is refused before the password is compared, so guessing stops. The routes are also rate limited
// (group 'password').
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Identity } from '../../entities/public/identity.entity';
import { IdentityService } from '../../database/identity/identity.service';
import { PasswordService } from './services/password.service';

export function currentPasswordWrong(): UnauthorizedException {
  return new UnauthorizedException({ code: 'PASSWORD_CURRENT_WRONG', message: 'Current password is incorrect.' });
}

/** Refuses a locked person; on a wrong password counts the failure and throws PASSWORD_CURRENT_WRONG. */
export async function assertCurrentPassword(
  identities: IdentityService,
  passwords: PasswordService,
  identity: Identity,
  password: string,
): Promise<void> {
  if (identities.isLocked(identity)) {
    throw new ForbiddenException({
      code: 'AUTH_ACCOUNT_LOCKED',
      message: 'Too many wrong passwords. Please try again later.',
      details: { lockedUntil: identity.lockedUntil ? identity.lockedUntil.toISOString() : null, lockReason: 'failed_logins' },
    });
  }
  if (!identity.passwordHash) throw currentPasswordWrong();
  if (!(await passwords.compare(password, identity.passwordHash))) {
    await identities.recordFailedPassword(identity.id);
    throw currentPasswordWrong();
  }
}
