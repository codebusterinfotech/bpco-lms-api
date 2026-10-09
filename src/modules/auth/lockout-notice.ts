// src/modules/auth/lockout-notice.ts
import { Logger } from '@nestjs/common';
import { getContext } from '../../common/context/async-context';
import { MailService } from '../../common/services/mail.service';
import { accountLockedMail } from '../../common/services/mail-templates';
import { tenantUrl } from '../../common/tenant-url';
import { LOCK_DURATION_MIN } from './auth.constants';

const logger = new Logger('LockoutNotice');

/**
 * "Someone tried to sign in to your account" (BP-1.6, DEC-25), sent when the
 * 5th wrong password locks the person. The reset link points at the workspace
 * where it happened, or the central sign-in (learn.) when there is none.
 */
export async function sendLockoutNotice(mail: MailService, email: string): Promise<void> {
  try {
    const sub = getContext().subdomain || 'learn';
    await mail.send({ to: email, ...accountLockedMail(tenantUrl(sub, '/forgot-password'), LOCK_DURATION_MIN) });
  } catch (err) {
    logger.warn(`lockout email failed: ${(err as Error).message}`);
  }
}
