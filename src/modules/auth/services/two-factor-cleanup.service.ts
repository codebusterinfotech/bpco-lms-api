// src/modules/auth/services/two-factor-cleanup.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { IdentityService } from '../../../database/identity/identity.service';
import { TwoFactorService } from './two-factor.service';

/**
 * Daily clean-up for self-serve 2FA resets (DEC-24): completes every reset
 * whose waiting period has passed. A due reset is also completed at the
 * person's next login, so this only tidies resets nobody logs in after.
 */
@Injectable()
export class TwoFactorCleanupService {
  private readonly logger = new Logger(TwoFactorCleanupService.name);
  private running = false;

  constructor(
    private readonly identities: IdentityService,
    private readonly twoFactor: TwoFactorService,
  ) {}

  @Cron('45 3 * * *', { name: 'two-factor-reset-cleanup' })
  async run(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      // Each completed reset is a "Sign-in activity" row in every workspace of the person (OP71).
      const done = await this.identities.finalizeAllDueResets((id) => this.twoFactor.recordResetDone(id));
      if (done > 0) this.logger.log(`Completed ${done} due 2FA reset(s).`);
      return done;
    } finally {
      this.running = false;
    }
  }
}
