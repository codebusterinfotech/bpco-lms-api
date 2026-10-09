// src/modules/auth/services/two-factor.service.ts
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { IsNull } from 'typeorm';
import { randomBytes } from 'crypto';
import { getContext } from '../../../common/context/async-context';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { Identity } from '../../../entities/public/identity.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { RedisService } from '../../../common/services/redis.service';
import { PasswordService } from './password.service';
import { TotpService } from './totp.service';
import {
  MAX_TWO_FACTOR_ATTEMPTS,
  TOTP_ISSUER,
  TWO_FACTOR_KEY_PREFIX,
  TWO_FACTOR_TTL_SEC,
} from '../auth.constants';

interface ChallengePayload {
  userId: string;
  tenantId: string;
  attempts: number;
}

export interface TwoFactorStatus {
  enabled: boolean;
  enabledAt: string | null;
  /** A setup has been started but not confirmed with a code yet. */
  pendingSetup: boolean;
  recoveryCodesRemaining: number;
}

/**
 * TOTP second factor: enrolment (setup → confirm → recovery codes) and the
 * post-password login challenge. The seed belongs to the person's identity
 * (DEC-23), so one enrolment covers every workspace they belong to. The
 * `userId` arguments are tenant user (membership) ids from the session.
 *
 * The challenge is an opaque Redis token, never a JWT — it proves only "this
 * password was already accepted", carries a 5-minute TTL, and burns after
 * MAX_TWO_FACTOR_ATTEMPTS wrong codes so it can't be brute-forced.
 */
@Injectable()
export class TwoFactorService {
  private readonly logger = new Logger(TwoFactorService.name);

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly redis: RedisService,
    private readonly totp: TotpService,
    private readonly passwords: PasswordService,
    private readonly identities: IdentityService,
  ) {}

  // ---- enrolment ------------------------------------------------------------

  /** GET /auth/2fa/status */
  async status(userId: string): Promise<TwoFactorStatus> {
    const { identity } = await this.requireIdentity(userId);
    return {
      enabled: !!identity.totpEnabledAt,
      enabledAt: identity.totpEnabledAt?.toISOString() ?? null,
      pendingSetup: !!identity.totpSecretEnc && !identity.totpEnabledAt,
      recoveryCodesRemaining: identity.totpRecoveryCodes?.length ?? 0,
    };
  }

  /**
   * POST /auth/2fa/setup — mint a seed and return the QR. The seed is stored
   * immediately but stays unconfirmed (totp_enabled_at NULL), so an abandoned
   * setup never locks anyone out. Re-running it replaces an unconfirmed seed.
   */
  async setup(userId: string): Promise<{ secret: string; uri: string; qrDataUrl: string }> {
    const { identity } = await this.requireIdentity(userId);
    if (identity.totpEnabledAt) {
      throw new BadRequestException({
        code: 'AUTH_2FA_ALREADY_ENABLED',
        message: 'Two-factor authentication is already on. Turn it off first to re-enrol.',
      });
    }
    const enrolment = await this.totp.createEnrolment(identity.email, TOTP_ISSUER);
    await this.identities.update(identity.id, { totpSecretEnc: this.totp.encryptSeed(enrolment.secret) });
    return enrolment;
  }

  /**
   * POST /auth/2fa/enable — confirm the seed with a live code, then hand back
   * the recovery codes. They are shown once; only hashes are stored.
   */
  async enable(userId: string, code: string): Promise<{ recoveryCodes: string[] }> {
    const { identity } = await this.requireIdentity(userId);
    if (identity.totpEnabledAt) {
      throw new BadRequestException({
        code: 'AUTH_2FA_ALREADY_ENABLED',
        message: 'Two-factor authentication is already on.',
      });
    }
    if (!identity.totpSecretEnc) {
      throw new BadRequestException({
        code: 'AUTH_2FA_SETUP_REQUIRED',
        message: 'Start the setup before confirming a code.',
      });
    }
    const { valid, step } = await this.totp.verify(code, identity.totpSecretEnc);
    if (!valid) throw this.invalidCode();

    const { plain, hashed } = this.totp.generateRecoveryCodes();
    await this.identities.update(identity.id, {
      totpEnabledAt: new Date(),
      totpRecoveryCodes: hashed,
      totpLastStep: String(step),
    });
    return { recoveryCodes: plain };
  }

  /** POST /auth/2fa/disable — current password required, so a hijacked session can't. */
  async disable(userId: string, password: string): Promise<void> {
    const { identity } = await this.requireIdentity(userId);
    await this.assertPassword(identity, password);
    await this.identities.update(identity.id, {
      totpSecretEnc: null,
      totpEnabledAt: null,
      totpRecoveryCodes: null,
      totpLastStep: null,
    });
  }

  /** POST /auth/2fa/recovery-codes — replace the unused codes with a fresh set. */
  async regenerateRecoveryCodes(userId: string, password: string): Promise<{ recoveryCodes: string[] }> {
    const { identity } = await this.requireIdentity(userId);
    await this.assertPassword(identity, password);
    if (!identity.totpEnabledAt) {
      throw new BadRequestException({
        code: 'AUTH_2FA_NOT_ENABLED',
        message: 'Two-factor authentication is not enabled.',
      });
    }
    const { plain, hashed } = this.totp.generateRecoveryCodes();
    await this.identities.update(identity.id, { totpRecoveryCodes: hashed });
    return { recoveryCodes: plain };
  }

  // ---- login challenge ------------------------------------------------------

  /** Called by AuthService once the password checks out on a 2FA-enabled account. */
  async createChallenge(userId: string, tenantId: string): Promise<{ challengeToken: string; expiresInSec: number }> {
    const challengeToken = randomBytes(32).toString('base64url');
    const payload: ChallengePayload = { userId, tenantId, attempts: 0 };
    await this.redis.setEx(
      TWO_FACTOR_KEY_PREFIX + challengeToken,
      JSON.stringify(payload),
      TWO_FACTOR_TTL_SEC,
    );
    return { challengeToken, expiresInSec: TWO_FACTOR_TTL_SEC };
  }

  /**
   * POST /auth/2fa/verify — redeem a challenge with a TOTP or recovery code.
   * Returns the user so the caller can issue the real session; the challenge is
   * consumed on success and burned after too many wrong codes.
   */
  async verifyChallenge(challengeToken: string, code: string): Promise<User> {
    const key = TWO_FACTOR_KEY_PREFIX + challengeToken;
    const raw = await this.redis.get(key);
    if (!raw) throw this.challengeInvalid();

    const payload = JSON.parse(raw) as ChallengePayload;
    const ctx = getContext();
    // A challenge issued for tenant A can't be redeemed on B.
    if (ctx.tenantId && payload.tenantId !== ctx.tenantId) throw this.challengeInvalid();

    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { id: payload.userId, deletedAt: IsNull() } }),
    );
    const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
    if (!user || !identity || !identity.totpEnabledAt || !identity.totpSecretEnc) {
      await this.redis.del(key);
      throw this.challengeInvalid();
    }
    if (
      user.status === 'deactivated' ||
      user.status === 'locked' ||
      identity.status === 'disabled' ||
      this.identities.isLocked(identity)
    ) {
      await this.redis.del(key);
      throw new ForbiddenException({
        code: 'AUTH_ACCOUNT_LOCKED',
        message: 'Your account is locked. Contact your administrator.',
      });
    }

    const cleaned = code.replace(/\s/g, '');
    const patch: Partial<Identity> = {};
    let accepted = false;

    const { valid, step } = await this.totp.verify(cleaned, identity.totpSecretEnc);
    if (valid) {
      // Reject a code already used — inside its 30s window it is still "valid".
      if (identity.totpLastStep && Number(identity.totpLastStep) >= step) {
        await this.registerFailedAttempt(key, payload);
        throw this.invalidCode();
      }
      patch.totpLastStep = String(step);
      accepted = true;
    } else {
      const remaining = this.totp.consumeRecoveryCode(cleaned, identity.totpRecoveryCodes ?? []);
      if (remaining) {
        patch.totpRecoveryCodes = remaining;
        accepted = true;
        this.logger.warn(`Recovery code used for identity ${identity.id}; ${remaining.length} left.`);
      }
    }

    if (!accepted) {
      await this.registerFailedAttempt(key, payload);
      throw this.invalidCode();
    }

    await this.identities.update(identity.id, patch);
    await this.redis.del(key); // single use
    return user;
  }

  // ---- helpers --------------------------------------------------------------

  private async registerFailedAttempt(key: string, payload: ChallengePayload): Promise<void> {
    const next = { ...payload, attempts: payload.attempts + 1 };
    if (next.attempts >= MAX_TWO_FACTOR_ATTEMPTS) {
      await this.redis.del(key); // burn it — the user re-enters their password
      return;
    }
    await this.redis.setEx(key, JSON.stringify(next), TWO_FACTOR_TTL_SEC);
  }

  /** The signed-in membership and the person's identity behind it. */
  private async requireIdentity(userId: string): Promise<{ user: User; identity: Identity }> {
    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { id: userId, deletedAt: IsNull() } }),
    );
    const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
    if (!user || !identity) {
      throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Authentication required.' });
    }
    return { user, identity };
  }

  private async assertPassword(identity: Identity, password: string): Promise<void> {
    if (!identity.passwordHash || !(await this.passwords.compare(password, identity.passwordHash))) {
      throw new UnauthorizedException({
        code: 'PASSWORD_CURRENT_WRONG',
        message: 'Current password is incorrect.',
      });
    }
  }

  private invalidCode(): BadRequestException {
    return new BadRequestException({
      code: 'AUTH_2FA_CODE_INVALID',
      message: 'That code is not valid. Check your authenticator app and try again.',
    });
  }

  private challengeInvalid(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'AUTH_2FA_CHALLENGE_INVALID',
      message: 'This sign-in attempt expired. Please enter your password again.',
    });
  }
}
