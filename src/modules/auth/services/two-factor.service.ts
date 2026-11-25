// src/modules/auth/services/two-factor.service.ts
import { sendLockoutNotice } from '../lockout-notice';
import { CaptchaService } from './captcha.service';
import { AuthMethod } from '../../../entities/tenant/session.entity';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { IsNull } from 'typeorm';
import { createHash, randomBytes, randomInt } from 'crypto';
import { getContext } from '../../../common/context/async-context';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { Identity } from '../../../entities/public/identity.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { RedisService } from '../../../common/services/redis.service';
import { PasswordService } from './password.service';
import { assertCurrentPassword } from '../current-password';
import { TotpService } from './totp.service';
import { SessionService } from './session.service';
import { SignInEntry, SignInEventService } from '../../../common/services/sign-in-event.service';
import { nextAttemptNo, recordForPerson, SignInVia } from '../sign-in-reason';

/** SEC54: a Google-only account (no password) may set 2FA up only this soon after signing in. */
const RECENT_SIGN_IN_MS = 15 * 60_000;
import {
  LOCK_DURATION_MIN,
  MAX_FAILED_LOGINS,
  MAX_PASSWORD_OTP_ATTEMPTS,
  MAX_TWO_FACTOR_ATTEMPTS,
  PASSWORD_OTP_TTL_MIN,
  TOTP_ISSUER,
  TWO_FACTOR_KEY_PREFIX,
  TWO_FACTOR_PERSON_TRIES_PREFIX,
  TWO_FACTOR_RESET_OTP_PREFIX,
  TWO_FACTOR_TTL_SEC,
  twoFactorSettings,
} from '../auth.constants';
import { MailService } from '../../../common/services/mail.service';
import {
  twoFactorRemovedMail,
  twoFactorResetAdminNoticeMail,
  twoFactorResetCodeMail,
  twoFactorResetScheduledMail,
} from '../../../common/services/mail-templates';
import { emailHash, maskEmail } from '../../../common/crypto/email-crypto';
import { tenantUrl } from '../../../common/tenant-url';

interface ChallengePayload {
  userId: string;
  tenantId: string;
  /** How the first step was done; becomes the session's sign-in method. */
  method?: AuthMethod;
  /** "Keep me signed in" from the first step (BP-1.4); missing = true. */
  keep?: boolean;
  /** The first step was accepting an invite (SEC56): keeps that sign-in exception (SEC47). */
  joiningByInvite?: boolean;
  /** How the sign-in came in, for its "Sign-in activity" row once the code is right (OP71). */
  signIn?: SignInVia;
}

export interface TwoFactorStatus {
  enabled: boolean;
  enabledAt: string | null;
  /** A setup has been started but not confirmed with a code yet. */
  pendingSetup: boolean;
  recoveryCodesRemaining: number;
  /** The account has a password, so setting 2FA up asks for it (SEC54); false for Google only. */
  hasPassword: boolean;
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
    private readonly mail: MailService,
    private readonly captcha: CaptchaService,
    private readonly sessions: SessionService,
    private readonly signInEvents: SignInEventService,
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
      hasPassword: !!identity.passwordHash,
    };
  }

  /**
   * POST /auth/2fa/setup — mint a seed and return the QR. The seed is stored
   * immediately but stays unconfirmed (totp_enabled_at NULL), so an abandoned
   * setup never locks anyone out. Re-running it replaces an unconfirmed seed.
   */
  async setup(userId: string, password: string | undefined, jti: string): Promise<{ secret: string; uri: string; qrDataUrl: string }> {
    const { identity } = await this.requireIdentity(userId);
    if (identity.totpEnabledAt) {
      throw new BadRequestException({
        code: 'AUTH_2FA_ALREADY_ENABLED',
        message: 'Two-factor authentication is already on. Turn it off first to re-enrol.',
      });
    }
    // SEC54 (DEC-71): a stolen session must not be able to put its own authenticator on the account.
    // The current password; an account with none (Google only) needs a sign-in in the last 15 minutes.
    if (identity.passwordHash) {
      await this.assertPassword(identity, password ?? '');
    } else {
      const session = await this.sessions.findActiveByJti(jti);
      if (!session || Date.now() - session.createdAt.getTime() > RECENT_SIGN_IN_MS) {
        throw new UnauthorizedException({
          code: 'AUTH_RECENT_SIGN_IN_REQUIRED',
          message: 'For your safety, please sign in again to set up two-factor authentication.',
        });
      }
    }
    const enrolment = await this.totp.createEnrolment(identity.email, TOTP_ISSUER);
    await this.identities.update(identity.id, { totpSecretEnc: this.totp.encryptSeed(enrolment.secret) });
    await this.recordHere(userId, identity, { event: 'two_factor_setup', result: 'success' });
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
    await this.recordPerson(identity, { event: 'two_factor_enabled', result: 'success', method: 'code' });
    return { recoveryCodes: plain };
  }

  /** POST /auth/2fa/disable — current password required, so a hijacked session can't. */
  async disable(userId: string, password: string): Promise<void> {
    const { identity } = await this.requireIdentity(userId);
    await this.assertPassword(identity, password);
    await this.identities.clearTwoFactor(identity.id);
    await this.recordPerson(identity, { event: 'two_factor_disabled', result: 'success', method: 'password' });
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
    await this.recordPerson(identity, { event: 'recovery_codes_new', result: 'success', method: 'password' });
    return { recoveryCodes: plain };
  }

  // ---- login challenge ------------------------------------------------------

  /** Called by AuthService once the password checks out on a 2FA-enabled account. */
  async createChallenge(
    userId: string,
    tenantId: string,
    method: AuthMethod,
    keepSignedIn = true,
    joiningByInvite = false,
    signIn?: SignInVia,
  ): Promise<{ challengeToken: string; expiresInSec: number }> {
    const challengeToken = randomBytes(32).toString('base64url');
    const payload: ChallengePayload = {
      userId,
      tenantId,
      method,
      keep: keepSignedIn,
      ...(joiningByInvite ? { joiningByInvite } : {}),
      ...(signIn ? { signIn } : {}),
    };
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
  async verifyChallenge(
    challengeToken: string,
    code: string,
  ): Promise<{ user: User; method: AuthMethod; keepSignedIn: boolean; joiningByInvite: boolean; signIn: SignInVia }> {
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
    const refuseLocked = async () => {
      await this.redis.del(key);
      await this.recordHere(user.id, identity, { event: 'two_factor_verify', result: 'failed', reason: 'locked' });
      return new ForbiddenException({
        code: 'AUTH_ACCOUNT_LOCKED',
        message: 'Your account is locked. Contact your administrator.',
      });
    };
    if (
      user.status === 'deactivated' ||
      user.status === 'locked' ||
      identity.status === 'disabled' ||
      this.identities.isLocked(identity)
    ) {
      throw await refuseLocked();
    }

    // SEC82: each code takes its try before it is compared, in one atomic step, on this sign-in
    // step and on the person. Codes sent at the same moment used to all read the same old count.
    const tries = await this.redis.takeTry(this.triesKey(key), TWO_FACTOR_TTL_SEC);
    if (tries > MAX_TWO_FACTOR_ATTEMPTS) {
      await this.redis.del(key);
      throw this.challengeInvalid();
    }
    // Per person, like the lock: a new password (which ends the lock) starts a new count.
    const personKey = `${TWO_FACTOR_PERSON_TRIES_PREFIX}${identity.id}:${identity.passwordChangedAt?.getTime() ?? 0}`;
    if ((await this.redis.takeTry(personKey, LOCK_DURATION_MIN * 60)) > MAX_FAILED_LOGINS) throw await refuseLocked();

    const cleaned = code.replace(/\s/g, '');
    let accepted = false;
    // What was typed, for the "Sign-in activity" row: a 6-digit app code or a backup code.
    let codeKind: 'code' | 'recovery_code' = /^\d{6}$/.test(cleaned) ? 'code' : 'recovery_code';
    /** A right code that was already used (here, or by a request sent at the same moment). */
    const usedCode = async () => {
      await this.registerFailedAttempt(key, tries);
      await this.recordHere(user.id, identity, { event: 'two_factor_verify', result: 'failed', reason: 'wrong_code', method: codeKind });
      return this.invalidCode();
    };

    const { valid, step } = await this.totp.verify(cleaned, identity.totpSecretEnc);
    if (valid) {
      codeKind = 'code';
      // Reject a code already used — inside its 30s window it is still "valid". The save below is
      // the real check (SEC94); this early one keeps the common case cheap.
      if (identity.totpLastStep && Number(identity.totpLastStep) >= step) throw await usedCode();
      if (!(await this.identities.claimTwoFactorUse(identity.id, { step: String(step) }))) throw await usedCode();
      accepted = true;
    } else {
      const before = identity.totpRecoveryCodes ?? [];
      const remaining = this.totp.consumeRecoveryCode(cleaned, before);
      if (remaining) {
        codeKind = 'recovery_code';
        // SEC94: saved only if the list is still the one read, so one backup code opens one session.
        if (!(await this.identities.claimTwoFactorUse(identity.id, { codesBefore: before, codesAfter: remaining }))) throw await usedCode();
        accepted = true;
        this.logger.warn(`Recovery code used for identity ${identity.id}; ${remaining.length} left.`);
      }
    }

    if (!accepted) {
      await this.registerFailedAttempt(key, tries);
      await this.recordHere(user.id, identity, {
        event: 'two_factor_verify',
        result: 'failed',
        reason: 'wrong_code',
        method: codeKind,
        attemptNo: nextAttemptNo(identity),
      });
      // SEC57: a wrong code also counts on the person, like a wrong password, so new sign-ins cannot
      // bring new guesses: 5 failures lock the account for 15 minutes, with the locked email.
      if (await this.identities.recordFailedPassword(identity.id)) {
        await this.redis.del(key);
        await this.recordPerson(identity, { event: 'account_locked', result: 'success', method: codeKind });
        await sendLockoutNotice(this.mail, identity.email);
      }
      throw this.invalidCode();
    }

    await this.redis.del(key); // single use
    await this.redis.del(this.triesKey(key));
    await this.redis.del(personKey); // the right code: the person's count starts again
    await this.recordHere(user.id, identity, { event: 'two_factor_verify', result: 'success', method: codeKind });
    return {
      user,
      method: payload.method ?? 'password',
      keepSignedIn: payload.keep ?? true,
      joiningByInvite: payload.joiningByInvite === true,
      signIn: payload.signIn ?? { method: payload.method ?? 'password', source: 'workspace' },
    };
  }

  // ---- self-serve reset: lost phone + lost backup codes (DEC-24) -----------

  /**
   * Step 1. If the password is right for a member of this workspace with 2FA
   * on, email a 6-digit code. Always answers the same way (no enumeration);
   * a wrong password counts toward the person's lockout. Like sign-in, repeated failures
   * put the same invisible captcha in front, so this door cannot be used to lock someone
   * out quickly (SEC50).
   */
  async requestReset(email: string, password: string, ip: string, captchaToken?: string): Promise<{ message: string }> {
    const generic = { message: 'If the details are correct, we have emailed you a code.' };
    const normEmail = email.trim().toLowerCase();
    await this.captcha.assertPassed(normEmail, ip, captchaToken);
    const identity = await this.resetCandidate(email);
    if (!identity || !identity.passwordHash || this.identities.isLocked(identity)) return generic;
    if (!(await this.passwords.compare(password, identity.passwordHash))) {
      await this.captcha.recordFailure(normEmail, ip);
      if (await this.identities.recordFailedPassword(identity.id)) await sendLockoutNotice(this.mail, identity.email);
      return generic;
    }
    await this.captcha.clearFailures(normEmail, ip);
    if (!identity.totpEnabledAt) return generic;

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const codeKey = TWO_FACTOR_RESET_OTP_PREFIX + identity.id;
    await this.redis.setEx(codeKey, JSON.stringify({ hash: this.sha(code) }), PASSWORD_OTP_TTL_MIN * 60);
    await this.redis.del(this.triesKey(codeKey)); // a new code gets its own tries
    await this.mail.send({ to: identity.email, ...twoFactorResetCodeMail(code, PASSWORD_OTP_TTL_MIN) });
    // Not awaited, so this generic answer keeps its timing.
    void this.recordPerson(identity, { event: 'two_factor_reset_requested', result: 'success', method: 'password' });
    return generic;
  }

  /**
   * Step 2. A correct code schedules the reset after the waiting period, emails
   * the person a cancel link and tells the admins of every workspace they
   * belong to. Until then, sign-in still needs a code or a backup code.
   */
  async confirmReset(email: string, code: string): Promise<{ resetAt: string }> {
    const identity = await this.resetCandidate(email);
    const key = identity ? TWO_FACTOR_RESET_OTP_PREFIX + identity.id : '';
    const raw = identity ? await this.redis.get(key) : null;
    if (!identity || !raw) throw this.resetCodeInvalid();
    const payload = JSON.parse(raw) as { hash: string };
    // SEC82: the try is taken before the compare, in one atomic step.
    const tries = await this.redis.takeTry(this.triesKey(key), PASSWORD_OTP_TTL_MIN * 60);
    if (tries > MAX_PASSWORD_OTP_ATTEMPTS) {
      await this.redis.del(key);
      throw this.resetCodeInvalid();
    }
    if (payload.hash !== this.sha(code.trim())) {
      if (tries >= MAX_PASSWORD_OTP_ATTEMPTS) await this.redis.del(key);
      throw this.resetCodeInvalid();
    }
    await this.redis.del(key);
    await this.redis.del(this.triesKey(key));

    const { cancelToken, resetAt } = await this.identities.scheduleTwoFactorReset(
      identity.id,
      twoFactorSettings().resetWaitHours,
    );
    await this.recordPerson(identity, {
      event: 'two_factor_reset_confirmed',
      result: 'success',
      method: 'code',
      details: { resetAt: resetAt.toISOString() },
    });
    const ctx = getContext();
    const cancelLink = tenantUrl(ctx.subdomain!, `/2fa-reset/cancel?token=${cancelToken}`);
    await this.mail.send({ to: identity.email, ...twoFactorResetScheduledMail(cancelLink, resetAt) });
    await this.notifyAdmins(identity, (workspace) =>
      twoFactorResetAdminNoticeMail(maskEmail(identity.email), workspace, resetAt),
    );
    return { resetAt: resetAt.toISOString() };
  }

  /** Cancels a scheduled reset with the emailed token. */
  async cancelReset(token: string): Promise<{ cancelled: true }> {
    const identity = await this.identities.cancelTwoFactorReset(token);
    if (!identity) {
      throw new BadRequestException({
        code: 'AUTH_2FA_RESET_TOKEN_INVALID',
        message: 'This cancel link is invalid, already used, or the reset has completed.',
      });
    }
    await this.recordPerson(identity, { event: 'two_factor_reset_cancelled', result: 'success', method: 'link' });
    return { cancelled: true };
  }

  /**
   * Removes the person's 2FA right away (super admin early approval or a
   * workspace admin) and emails the person.
   */
  /**
   * Early approval of a pending self-serve 2FA reset by ElevityHub (DEC-24 rule 6):
   * completes it now and emails the person. Used by the signed internal API
   * (marketing super admin, BP-6.2).
   */
  async approvePendingReset(email: string): Promise<Identity> {
    const identity = await this.identities.findByEmail(email);
    if (!identity) throw new NotFoundException({ code: 'IDENTITY_NOT_FOUND', message: 'No login with this email.' });
    if (!identity.totpResetAt) {
      throw new ConflictException({ code: 'NO_PENDING_RESET', message: 'This person has no pending two-factor reset.' });
    }
    await this.removeNow(identity, 'approved early by ElevityHub support');
    await this.recordPerson(identity, { event: 'two_factor_reset_approved', result: 'success' });
    return identity;
  }

  /** The 2FA reset of this person ended its wait and was completed (daily clean-up). */
  async recordResetDone(identityId: string): Promise<void> {
    const identity = await this.identities.findById(identityId).catch(() => null);
    await recordForPerson(this.signInEvents, this.identities, identityId, {
      event: 'two_factor_reset_done',
      result: 'success',
      email: identity?.email ?? null,
    });
  }

  async removeNow(identity: Identity, how: string): Promise<void> {
    await this.identities.clearTwoFactor(identity.id);
    await this.mail.send({ to: identity.email, ...twoFactorRemovedMail(how) });
  }

  /** Emails the tenant admins of every workspace the person belongs to. */
  async notifyAdmins(
    identity: Identity,
    build: (workspace: string) => { subject: string; text: string; html?: string },
  ): Promise<void> {
    for (const mem of await this.identities.memberships(identity.id)) {
      for (const to of await this.identities.workspaceAdminEmails(mem.schemaName, identity.id)) {
        await this.mail.send({ to, ...build(mem.tenantName) });
      }
    }
  }

  /** The identity behind an email, only if it is a usable member of THIS workspace. */
  private async resetCandidate(email: string): Promise<Identity | null> {
    const identity = await this.identities.findByEmail(email);
    if (!identity || identity.status === 'disabled') return null;
    const member = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { emailHash: emailHash(email.toLowerCase()), deletedAt: IsNull() } }),
    );
    if (!member || member.status === 'deactivated' || member.identityId !== identity.id) return null;
    return identity;
  }

  private sha(v: string): string {
    return createHash('sha256').update(v).digest('hex');
  }

  private resetCodeInvalid(): BadRequestException {
    return new BadRequestException({
      code: 'AUTH_OTP_INVALID',
      message: 'That code is not valid or has expired. Request a new one.',
    });
  }

  // ---- helpers --------------------------------------------------------------

  /** A "Sign-in activity" row in the workspace of this request (OP71). */
  private recordHere(userId: string, identity: Identity, entry: SignInEntry): Promise<void> {
    return this.signInEvents.record({ ...entry, userId, email: identity.email });
  }

  /**
   * 2FA and the lock belong to the person: a row in every workspace they belong to (OP71;
   * DEC-186 user a: login changes go everywhere, tries stay where they were typed).
   */
  private recordPerson(identity: Identity, entry: SignInEntry): Promise<void> {
    return recordForPerson(this.signInEvents, this.identities, identity.id, { ...entry, email: identity.email });
  }

  /** A wrong code on a sign-in step; `tries` is this code's number from takeTry. The last one burns the step. */
  private async registerFailedAttempt(key: string, tries: number): Promise<void> {
    if (tries >= MAX_TWO_FACTOR_ATTEMPTS) await this.redis.del(key); // burn it — the user re-enters their password
  }

  /** Where the tries on a code are counted (SEC82): beside the code's own key, never inside its value. */
  private triesKey(codeKey: string): string {
    return `${codeKey}:tries`;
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
    await assertCurrentPassword(this.identities, this.passwords, identity, password); // SEC66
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
