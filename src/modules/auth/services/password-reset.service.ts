// src/modules/auth/services/password-reset.service.ts
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { IsNull } from 'typeorm';
import { createHash, randomInt } from 'crypto';
import { getContext } from '../../../common/context/async-context';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { RedisService } from '../../../common/services/redis.service';
import { MailService } from '../../../common/services/mail.service';
import { tenantUrl } from '../../../common/tenant-url';
import {
  passwordOtpMail,
  passwordResetMail,
} from '../../../common/services/mail-templates';
import { maskEmail } from '../../../common/crypto/email-crypto';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { SignInEventService } from '../../../common/services/sign-in-event.service';
import { recordForPerson } from '../sign-in-reason';
import type { SignInFailReason } from '../../../entities/tenant/sign-in-event.entity';
import {
  MAX_PASSWORD_OTP_ATTEMPTS,
  PASSWORD_OTP_KEY_PREFIX,
  PASSWORD_OTP_TTL_MIN,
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
}

/**
 * Password changes that go through the user's inbox rather than their current
 * password — used by:
 *   • an admin changing their own password (link or OTP), and
 *   • an admin triggering a reset for someone else, where that user sets the
 *     new password themselves (the admin never sees or chooses it).
 *
 * Delivery goes through MailService (SMTP). With no MAIL_* credentials it falls
 * back to logging the link/OTP, which is the local-dev default.
 */
@Injectable()
export class PasswordResetService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly redis: RedisService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly mail: MailService,
    private readonly identities: IdentityService,
    private readonly signInEvents: SignInEventService,
  ) {}

  /**
   * Send the current user (or, for an admin-triggered reset, the target user) a
   * reset link. Returns the masked address it went to.
   */
  async sendResetLink(userId: string): Promise<ResetRequestResult> {
    await this.requireUser(userId);
    const identity = await this.identities.findForTenantUser(userId);
    if (!identity) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    // The reset is for the person's login, so it applies to every workspace (DEC-23).
    const { rawToken, expiresInMin } = await this.identities.createResetToken(identity.id);
    const ctx = getContext();
    const link = tenantUrl(ctx.subdomain!, `/admin/reset-password?token=${rawToken}`);
    await this.mail.send({ to: identity.email, ...passwordResetMail(link, expiresInMin) });
    return { method: 'link', sentTo: maskEmail(identity.email), expiresInMin };
  }

  /** Email a 6-digit OTP instead of a link. Only the hash is stored, in Redis. */
  async sendResetOtp(userId: string): Promise<ResetRequestResult> {
    const user = await this.requireUser(userId);
    const otp = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const payload: OtpPayload = { hash: this.hashOtp(otp) };
    await this.redis.setEx(this.otpKey(userId), JSON.stringify(payload), PASSWORD_OTP_TTL_MIN * 60);
    await this.redis.del(this.triesKey(userId)); // a new code gets its own tries
    await this.mail.send({ to: user.email, ...passwordOtpMail(otp, PASSWORD_OTP_TTL_MIN) });
    return { method: 'otp', sentTo: maskEmail(user.email), expiresInMin: PASSWORD_OTP_TTL_MIN };
  }

  /**
   * Redeem an OTP and set the new password. Every session is revoked — including
   * the caller's, so the new password has to be used straight away.
   */
  async confirmOtp(userId: string, otp: string, newPassword: string): Promise<void> {
    const key = this.otpKey(userId);
    const raw = await this.redis.get(key);
    if (!raw) {
      await this.recordOwnChange(userId, 'failed', 'expired_code');
      throw this.otpInvalid();
    }

    const payload = JSON.parse(raw) as OtpPayload;
    // SEC82: the try is taken before the compare, in one atomic step, so codes sent at the same
    // moment cannot all read the same old count.
    const tries = await this.redis.takeTry(this.triesKey(userId), PASSWORD_OTP_TTL_MIN * 60);
    if (tries > MAX_PASSWORD_OTP_ATTEMPTS) {
      await this.redis.del(key);
      await this.recordOwnChange(userId, 'failed', 'wrong_code');
      throw this.otpInvalid();
    }
    if (payload.hash !== this.hashOtp(otp)) {
      if (tries >= MAX_PASSWORD_OTP_ATTEMPTS) await this.redis.del(key);
      await this.recordOwnChange(userId, 'failed', 'wrong_code');
      throw this.otpInvalid();
    }

    const failed = this.passwords.validatePolicy(newPassword);
    if (failed.length > 0) {
      // Keep the OTP alive — the code was right, only the password was weak — and give the try back.
      await this.redis.giveBackTry(this.triesKey(userId));
      throw new BadRequestException({
        code: 'AUTH_PASSWORD_TOO_WEAK',
        message: 'Password does not meet the requirements.',
        details: { rules: failed },
      });
    }

    const identity = await this.identities.findForTenantUser(userId);
    if (!identity) throw this.otpInvalid();
    // New password for every workspace; every session of the person is revoked.
    await this.identities.setPassword(identity.id, await this.passwords.hash(newPassword), 'password_changed_self');
    await this.redis.del(key);
    await this.redis.del(this.triesKey(userId));
    // The new password is the person's, in every workspace: each gets the row (DEC-186, user a).
    await recordForPerson(this.signInEvents, this.identities, identity.id, {
      event: 'password_changed',
      result: 'success',
      method: 'code',
      email: identity.email,
    });
  }

  /** A refused own change with the emailed code (a try): this workspace only (OP71). */
  private recordOwnChange(userId: string, result: 'failed', reason: SignInFailReason): Promise<void> {
    return this.signInEvents.record({ event: 'password_changed', result, reason, method: 'code', userId });
  }

  // ---- helpers --------------------------------------------------------------

  /** Where the tries on the emailed code are counted (SEC82), beside the code's own key. */
  private triesKey(userId: string): string {
    return `${this.otpKey(userId)}:tries`;
  }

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

  private otpInvalid(): BadRequestException {
    return new BadRequestException({
      code: 'AUTH_OTP_INVALID',
      message: 'That code is not valid or has expired. Request a new one.',
    });
  }
}
