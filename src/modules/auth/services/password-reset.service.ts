// src/modules/auth/services/password-reset.service.ts
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { IsNull } from 'typeorm';
import { createHash, randomInt } from 'crypto';
import { getContext } from '../../../common/context/async-context';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { Session } from '../../../entities/tenant/session.entity';
import { PasswordResetToken } from '../../../entities/tenant/password-reset-token.entity';
import { RedisService } from '../../../common/services/redis.service';
import { maskEmail } from '../../../common/crypto/email-crypto';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import {
  MAX_PASSWORD_OTP_ATTEMPTS,
  PASSWORD_OTP_KEY_PREFIX,
  PASSWORD_OTP_TTL_MIN,
  RESET_TOKEN_TTL_MIN,
} from '../auth.constants';

export type ResetDelivery = 'link' | 'otp';

export interface ResetRequestResult {
  method: ResetDelivery;
  /** Masked, so the response never echoes a full address back. */
  sentTo: string;
  expiresInMin: number;
}

interface OtpPayload {
  hash: string;
  attempts: number;
}

/**
 * Password changes that go through the user's inbox rather than their current
 * password — used by:
 *   • an admin changing their own password (link or OTP), and
 *   • an admin triggering a reset for someone else, where that user sets the
 *     new password themselves (the admin never sees or chooses it).
 *
 * Email is stubbed project-wide (Pattern 5): the link/OTP is logged, not sent.
 * Swap logDelivery() for the mail provider when it lands.
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly redis: RedisService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
  ) {}

  /**
   * Send the current user (or, for an admin-triggered reset, the target user) a
   * reset link. Returns the masked address it went to.
   */
  async sendResetLink(userId: string): Promise<ResetRequestResult> {
    const user = await this.requireUser(userId);
    const rawToken = this.tokens.newRefreshToken();
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MIN * 60 * 1000);
    await this.tenantDb.withRepo(PasswordResetToken, (repo) =>
      repo.save(repo.create({ userId, tokenHash: this.tokens.hashToken(rawToken), expiresAt })),
    );
    const ctx = getContext();
    const link = `https://${ctx.subdomain}.elevityhub.com/admin/reset-password?token=${rawToken}`;
    this.logDelivery(user.email, `Password reset link: ${link}`);
    return { method: 'link', sentTo: maskEmail(user.email), expiresInMin: RESET_TOKEN_TTL_MIN };
  }

  /** Email a 6-digit OTP instead of a link. Only the hash is stored, in Redis. */
  async sendResetOtp(userId: string): Promise<ResetRequestResult> {
    const user = await this.requireUser(userId);
    const otp = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const payload: OtpPayload = { hash: this.hashOtp(otp), attempts: 0 };
    await this.redis.setEx(this.otpKey(userId), JSON.stringify(payload), PASSWORD_OTP_TTL_MIN * 60);
    this.logDelivery(user.email, `Password change code: ${otp} (valid ${PASSWORD_OTP_TTL_MIN} min)`);
    return { method: 'otp', sentTo: maskEmail(user.email), expiresInMin: PASSWORD_OTP_TTL_MIN };
  }

  /**
   * Redeem an OTP and set the new password. Every session is revoked — including
   * the caller's, so the new password has to be used straight away.
   */
  async confirmOtp(userId: string, otp: string, newPassword: string): Promise<void> {
    const key = this.otpKey(userId);
    const raw = await this.redis.get(key);
    if (!raw) throw this.otpInvalid();

    const payload = JSON.parse(raw) as OtpPayload;
    if (payload.hash !== this.hashOtp(otp)) {
      const attempts = payload.attempts + 1;
      if (attempts >= MAX_PASSWORD_OTP_ATTEMPTS) await this.redis.del(key);
      else await this.redis.setEx(key, JSON.stringify({ ...payload, attempts }), PASSWORD_OTP_TTL_MIN * 60);
      throw this.otpInvalid();
    }

    const failed = this.passwords.validatePolicy(newPassword);
    if (failed.length > 0) {
      // Keep the OTP alive — the code was right, only the password was weak.
      throw new BadRequestException({
        code: 'AUTH_PASSWORD_TOO_WEAK',
        message: 'Password does not meet the requirements.',
        details: { rules: failed },
      });
    }

    const newHash = await this.passwords.hash(newPassword);
    await this.tenantDb.runInTenant(async (m) => {
      await m.getRepository(User).update(userId, { passwordHash: newHash });
      await m
        .getRepository(Session)
        .update(
          { userId, revokedAt: IsNull() },
          { revokedAt: new Date(), revokedReason: 'password_changed_self' },
        );
    });
    await this.redis.del(key);
  }

  // ---- helpers --------------------------------------------------------------

  private otpKey(userId: string): string {
    return `${PASSWORD_OTP_KEY_PREFIX}${getContext().tenantId ?? 'unknown'}:${userId}`;
  }

  private hashOtp(otp: string): string {
    return createHash('sha256').update(otp.trim()).digest('hex');
  }

  private async requireUser(userId: string): Promise<User> {
    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { id: userId, deletedAt: IsNull() } }),
    );
    if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    return user;
  }

  /** Phase 1: email is stubbed — log it (masked recipient) instead of sending. */
  private logDelivery(email: string, body: string): void {
    this.logger.log(`[email stub] ${maskEmail(email)} — ${body}`);
  }

  private otpInvalid(): BadRequestException {
    return new BadRequestException({
      code: 'AUTH_OTP_INVALID',
      message: 'That code is not valid or has expired. Request a new one.',
    });
  }
}
