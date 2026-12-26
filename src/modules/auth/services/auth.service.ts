// src/modules/auth/auth.service.ts
import { assertWorkspaceOpen } from '../../../common/workspace-status';
import { workspaceTimeZone } from '../../../common/workspace-time-zone';
import { assertSignInMethodAllowed } from '../../../common/sign-in-method';
import { assertSsoRule } from '../../../common/sso';
import { newDeviceMail } from '../../../common/services/mail-templates';
import { workspaceAddress } from '../../../common/tenant-url';
import { describeUserAgent } from '../../../common/user-agent';
import { sendLockoutNotice } from '../lockout-notice';
import { AuthMethod } from '../../../entities/tenant/session.entity';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Request, Response } from 'express';
import { IsNull } from 'typeorm';
import { getContext } from '../../../common/context/async-context';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { UserRole } from '../../../entities/tenant/user-role.entity';
import { SignInFailReason } from '../../../entities/tenant/sign-in-event.entity';
import { SignInEntry, SignInEventService } from '../../../common/services/sign-in-event.service';
import { nextAttemptNo, recordForPerson, SignInFields, signInFailReason, SignInVia } from '../sign-in-reason';
import { ClientPlatform } from '../../../entities/tenant/session.entity';
import { Identity } from '../../../entities/public/identity.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { SessionService } from './session.service';
import { setAccessCookie, setAuthCookies, clearAuthCookies } from '../cookies';
import { RedisService } from '../../../common/services/redis.service';
import {
  ACCESS_COOKIE,
  EXCHANGE_KEY_PREFIX,
  REFRESH_COOKIE,
  DEVICE_COOKIE,
  DEVICE_COOKIE_DAYS,
  newDeviceEmailForLearners,
  REFRESH_GRACE_SEC,
  SESSION_ADMIN_ROLES,
  sessionSettings,
  TRUSTED_DEVICE_COOKIE,
} from '../auth.constants';
import { emailHash } from '../../../common/crypto/email-crypto';
import { MailService } from '../../../common/services/mail.service';
import { passwordResetMail } from '../../../common/services/mail-templates';
import { CaptchaService } from './captcha.service';
import { tenantUrl } from '../../../common/tenant-url';
import { TwoFactorService } from './two-factor.service';
import type { ExchangePayload } from './central-auth.service';

/** Password accepted, but the account has TOTP on — finish at /auth/2fa/verify. */
export interface TwoFactorRequired {
  twoFactorRequired: true;
  challengeToken: string;
  expiresInSec: number;
}

export interface LoginSuccess {
  user: AuthUser;
  redirectTo: string;
  /** Workspace requires 2FA for admins and this admin has not enrolled: send them to setup (DEC-24). */
  twoFactorSetupRequired: boolean;
  /** Admin-set password must be changed before anything else (BP-1.3). Never after Google. */
  passwordChangeRequired: boolean;
}

export type LoginResult = LoginSuccess | TwoFactorRequired;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  roles: string[];
  tenantId: string;
  subdomain: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
    private readonly redis: RedisService,
    private readonly captcha: CaptchaService,
    private readonly twoFactor: TwoFactorService,
    private readonly mail: MailService,
    private readonly identities: IdentityService,
    private readonly signInEvents: SignInEventService,
  ) {}

  // ---- POST /auth/login -----------------------------------------------------
  async login(
    email: string,
    password: string,
    req: Request,
    res: Response,
    captchaToken?: string,
    keepSignedIn = true,
  ): Promise<LoginResult> {
    const ctx = this.requireTenant();
    const normEmail = email.toLowerCase();
    const ip = req.ip || '127.0.0.1';
    const ua = (req.headers['user-agent'] as string) || null;
    const platform = this.platformOf(req);

    // Repeated failures on this address or IP put a captcha in front of the
    // password check — before any DB work, so it also blunts enumeration.
    try {
      await this.captcha.assertPassed(normEmail, ip, captchaToken);
    } catch (err) {
      // Not awaited: the refusal keeps its timing (the row looks the member up).
      if (signInFailReason(err) === 'captcha') void this.recordEarlyRefusal(normEmail, ip, ua, 'captcha');
      throw err;
    }

    // A "Google only" workspace takes no password, for anyone (DEC-26).
    if (ctx.tenantAuthMode === 'google_only') {
      void this.recordEarlyRefusal(normEmail, ip, ua, 'wrong_auth_method');
      throw this.googleRequiredError();
    }

    // The login belongs to the person (public.identities, DEC-23); the user row
    // is their membership in THIS workspace. Both must exist.
    const identity = await this.identities.findByEmail(normEmail);
    const user = identity ? await this.findUserByEmail(normEmail) : null;
    // SEC60 (DEC-73): one answer for an unknown email, a wrong password and an account with no
    // password (Google only), so the reply never shows whether an email is a member here.
    const invalid = () => new UnauthorizedException({ code: 'AUTH_INVALID_CREDENTIALS', message: 'Invalid email or password. If you usually sign in with Google, use Continue with Google.' });
    if (!identity || !user) {
      await this.recordFailed(normEmail, null, ip, ua, 'no_user');
      await this.captcha.recordFailure(normEmail, ip);
      throw invalid();
    }

    // The lock stays before the password, so it keeps stopping guesses (only after 5 failures).
    if (user.status === 'locked' || this.identities.isLocked(identity)) {
      await this.recordFailed(normEmail, user.id, ip, ua, 'locked');
      throw this.lockedError(user, identity);
    }
    if (!identity.passwordHash) {
      await this.recordFailed(normEmail, user.id, ip, ua, 'wrong_auth_method');
      await this.captcha.recordFailure(normEmail, ip);
      throw invalid();
    }

    const ok = await this.passwords.compare(password, identity.passwordHash);
    if (!ok) {
      await this.recordFailed(normEmail, user.id, ip, ua, 'wrong_password', nextAttemptNo(identity));
      if (await this.identities.recordFailedPassword(identity.id)) {
        // The lock is on the person's login, so every workspace of theirs gets the row (DEC-186, user a).
        await recordForPerson(this.signInEvents, this.identities, identity.id, { event: 'account_locked', result: 'success', method: 'password', source: 'workspace', email: normEmail, ip, userAgent: ua });
        await sendLockoutNotice(this.mail, identity.email);
      }
      await this.captcha.recordFailure(normEmail, ip);
      throw invalid();
    }

    const via: SignInVia = { method: 'password', source: 'workspace' };
    const row: SignInFields = { ...via, userId: user.id, email: normEmail, ip, userAgent: ua };
    // Only now, with the right password, say why this account cannot come in (SEC60).
    await this.refusing(row, () => {
      this.assertMembershipUsable(user);
      if (identity.status === 'disabled') throw this.disabledError();
    });

    // Password accepted — the next sign-in from here shouldn't need a captcha.
    await this.captcha.clearFailures(normEmail, ip);

    // Workspace status (BP-1.7): refuse before the code step or any session.
    const openRoles = await this.rolesOf(user.id);
    await this.refusing(row, () => assertWorkspaceOpen(openRoles));

    // Second factor: no cookies are set until the TOTP code is verified
    // (skipped on a device the person trusted for this workspace).
    if (await this.needsSecondFactor(identity, req)) {
      const challenge = await this.twoFactor.createChallenge(user.id, ctx.tenantId!, 'password', keepSignedIn, false, via);
      // Not cleared here (SEC57): wrong codes count on the person, so a right password must not wipe
      // them; the count is cleared once the code is right (stampLogin in issueAuthFor).
      return { twoFactorRequired: true, ...challenge };
    }

    // Success — reset counters, stamp login (person + membership).
    await this.identities.stampLogin(identity.id);
    await this.tenantDb.withRepo(User, (repo) => repo.update(user.id, { lastLoginAt: new Date() }));

    const roles = await this.rolesOf(user.id);
    await this.issueSessionAndCookies(user.id, roles, ctx, platform, ip, ua, res, 'password', keepSignedIn, row);
    await this.noteDevice(user, roles, req, res);

    const isAdmin = roles.some((r) => ['tenant_admin', 'super_admin'].includes(r));
    return {
      user: this.buildAuthUser(user, roles, ctx),
      redirectTo: isAdmin ? '/admin' : '/',
      ...(await this.identities.signInRequirements(user.id, roles, 'password')),
    };
  }

  // ---- POST /auth/refresh ---------------------------------------------------
  async refresh(req: Request, res: Response): Promise<{ user: AuthUser }> {
    const ctx = this.requireTenant();
    const raw = this.cookie(req, REFRESH_COOKIE);
    if (!raw) {
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Authentication required.',
      });
    }
    const hash = this.tokens.hashToken(raw);
    const session = await this.sessions.findActiveByRefreshHash(hash);
    if (!session) return this.refreshWithReplacedToken(hash, raw, res);
    if (session.expiresAt < new Date()) {
      await this.sessions.revokeByJti(session.accessTokenJti, 'expired');
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_EXPIRED',
        message: 'Your session has expired.',
      });
    }

    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { id: session.userId } }),
    );
    const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
    if (!user || !identity || user.status === 'deactivated' || identity.status === 'disabled') {
      await this.sessions.revokeByJti(session.accessTokenJti, 'admin_revoked');
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REVOKED',
        message: 'Your session is no longer valid.',
      });
    }
    if (user.status === 'locked' || this.identities.isLocked(identity)) {
      throw this.lockedError(user, identity);
    }

    // Length re-checked from the current roles at every renewal (DEC-22).
    const roles = await this.rolesOf(user.id);
    assertWorkspaceOpen(roles); // BP-1.7
    const newJti = this.tokens.newJti();
    const newRefresh = this.tokens.newSessionRefreshToken(session.id);
    const newExpiresAt = this.sessionEndsAt(roles, session.persistent);
    await this.sessions.rotate(
      session,
      newJti,
      this.tokens.hashToken(newRefresh),
      newExpiresAt,
    );
    const access = await this.tokens.signAccess({
      sub: user.id,
      tenant_id: ctx.tenantId!,
      subdomain: ctx.subdomain!,
      roles,
      jti: newJti,
    });
    setAuthCookies(res, access, newRefresh, { persistent: session.persistent, sessionExpiresAt: newExpiresAt });
    return { user: this.buildAuthUser(user, roles, ctx) };
  }

  /**
   * The refresh token presented was already replaced (BP-1.4, GL-37):
   * - within REFRESH_GRACE_SEC: two tabs / requests renewed together. Give a
   *   fresh access token for the current session; the browser already holds
   *   the new refresh cookie from the other response.
   * - later: an old token came back, most likely stolen. End the session.
   */
  private async refreshWithReplacedToken(hash: string, raw: string, res: Response): Promise<{ user: AuthUser }> {
    const ctx = this.requireTenant();
    const revoked = () =>
      new UnauthorizedException({ code: 'AUTH_TOKEN_REVOKED', message: 'Your session is no longer valid.' });
    const session = await this.sessions.findActiveByPreviousRefreshHash(hash);
    if (!session) {
      // SEC53: a token of a live session that is neither its current one nor the one just replaced was
      // replaced several renewals ago: a copy. End that session, as for the token one step back.
      const sessionId = this.tokens.sessionIdOf(raw);
      const live = sessionId ? await this.sessions.findActiveById(sessionId) : null;
      if (live) {
        await this.sessions.revokeByJti(live.accessTokenJti, 'refresh_reuse');
        this.logger.warn(`Refresh token reuse: session ${live.id} ended (user ${live.userId}).`);
        await this.recordTokenReuse(live.userId, live.id);
      }
      throw revoked();
    }

    const fresh = !!session.rotatedAt && Date.now() - session.rotatedAt.getTime() <= REFRESH_GRACE_SEC * 1000;
    if (!fresh || session.expiresAt < new Date()) {
      await this.sessions.revokeByJti(session.accessTokenJti, fresh ? 'expired' : 'refresh_reuse');
      if (!fresh) {
        this.logger.warn(`Refresh token reuse: session ${session.id} ended (user ${session.userId}).`);
        await this.recordTokenReuse(session.userId, session.id);
      }
      throw revoked();
    }

    const user = await this.tenantDb.withRepo(User, (repo) => repo.findOne({ where: { id: session.userId } }));
    if (!user || user.status === 'deactivated') throw revoked();
    const roles = await this.rolesOf(user.id);
    const access = await this.tokens.signAccess({
      sub: user.id,
      tenant_id: ctx.tenantId!,
      subdomain: ctx.subdomain!,
      roles,
      jti: session.accessTokenJti,
    });
    setAccessCookie(res, access, session.persistent);
    return { user: this.buildAuthUser(user, roles, ctx) };
  }

  // ---- POST /auth/logout ----------------------------------------------------
  async logout(req: Request, res: Response): Promise<void> {
    try {
      const access = this.cookie(req, ACCESS_COOKIE);
      const refresh = this.cookie(req, REFRESH_COOKIE);
      // SEC93 (L6): only a session named by a token we signed is ended; a made-up token falls through to the refresh cookie.
      const verified = access ? await this.tokens.verifyIgnoringExpiry(access) : null;
      if (verified?.jti) {
        const session = await this.sessions.findActiveByJti(verified.jti);
        await this.sessions.revokeByJti(verified.jti, 'user_logout');
        if (session) await this.signInEvents.record({ event: 'sign_out', result: 'success', userId: session.userId, sessionId: session.id });
      } else if (refresh) {
        const session = await this.sessions.findActiveByRefreshHash(
          this.tokens.hashToken(refresh),
        );
        if (session) {
          await this.sessions.revokeByJti(session.accessTokenJti, 'user_logout');
          await this.signInEvents.record({ event: 'sign_out', result: 'success', userId: session.userId, sessionId: session.id });
        }
      }
    } catch (err) {
      // Idempotent — never fail logout.
      this.logger.warn(`logout cleanup failed: ${(err as Error).message}`);
    }
    clearAuthCookies(res);
  }

  // ---- POST /auth/logout-all ------------------------------------------------
  /** Revoke every active session for the current user (api-spec §5.4). */
  async logoutAll(res: Response): Promise<void> {
    const ctx = getContext();
    if (ctx.userId) {
      await this.sessions.revokeAllForUser(ctx.userId, 'user_logout');
      await this.signInEvents.record({ event: 'sign_out_all', result: 'success', userId: ctx.userId });
    }
    clearAuthCookies(res);
  }

  // ---- POST /auth/exchange --------------------------------------------------
  /**
   * Convert a central-login exchange token into a real tenant session
   * (api-spec §7.3). Must run on the tenant subdomain so cookies are set by the
   * serving origin. The token's tenantId MUST match the resolved tenant.
   */
  async exchange(
    exchangeToken: string,
    req: Request,
    res: Response,
  ): Promise<LoginResult> {
    const ctx = this.requireTenant();
    const raw = await this.redis.getDel(EXCHANGE_KEY_PREFIX + exchangeToken);
    const invalid = () =>
      new UnauthorizedException({
        code: 'AUTH_EXCHANGE_TOKEN_INVALID',
        message: 'Your login session expired. Please log in again.',
      });
    if (!raw) throw invalid();

    const payload = JSON.parse(raw) as ExchangePayload;
    const keepSignedIn = payload.keep ?? true;
    // 'google' when the jump comes from the central Google sign-in (BP-2.4).
    const method: AuthMethod = payload.method ?? 'password';
    // Tenant boundary check — a token issued for tenant A can't be redeemed on B.
    if (payload.tenantId !== ctx.tenantId) throw invalid();

    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { id: payload.userId, deletedAt: IsNull() } }),
    );
    if (!user) throw invalid();
    const identity = user.identityId ? await this.identities.findById(user.identityId) : null;
    if (!identity) throw invalid();
    const via = this.exchangeVia(payload.via, method);
    const row: SignInFields = { ...via, userId: user.id, email: user.email };
    await this.refusing(row, async () => {
      this.assertMembershipUsable(user);
      if (identity.status === 'disabled') throw this.disabledError();
      // SW17: the short lock after wrong passwords does not apply to SSO, which uses no password.
      if (user.status === 'locked' || (method !== 'sso' && this.identities.isLocked(identity))) {
        throw this.lockedError(user, identity);
      }

      assertWorkspaceOpen(await this.rolesOf(user.id)); // BP-1.7
    });

    // Central login verified the password on another origin — the second factor
    // still has to be satisfied here before a session exists.
    if (await this.needsSecondFactor(identity, req)) {
      const challenge = await this.twoFactor.createChallenge(user.id, ctx.tenantId!, method, keepSignedIn, false, via);
      return { twoFactorRequired: true, ...challenge };
    }

    return this.issueAuthFor(user, req, res, method, keepSignedIn, { signIn: via });
  }

  /**
   * The "Sign-in activity" method and page for a one-time jump (OP71): the portal's "Open
   * workspace", "Switch workspace", Google started on this workspace's page, or app.
   * (a token without `via` came from app.).
   */
  private exchangeVia(via: ExchangePayload['via'], method: AuthMethod): SignInVia {
    if (via === 'portal') return { method: 'portal', source: null };
    if (via === 'switch') return { method: 'switch', source: null };
    if (via === 'sso') return { method: 'sso', source: null }; // SW17: from the client's own app
    return { method, source: via === 'workspace' ? 'workspace' : 'central' };
  }

  // ---- POST /auth/forgot-password ------------------------------------------
  /**
   * Emails a reset link for the person's login (valid in every workspace,
   * DEC-23). Only for people who belong to this workspace and are not
   * deactivated here. The response never reveals whether the email exists.
   */
  async forgotPassword(email: string): Promise<{ message: string }> {
    // On a workspace address the link stays there; on app. (no workspace,
    // BP-2.3) it goes to app. One reset, one password for every workspace (DEC-23).
    const ctx = getContext();
    const central = !ctx.tenantId || !ctx.subdomain;
    const generic = {
      message: 'If an account exists, a reset link has been sent.',
    };
    const normEmail = email.toLowerCase();
    const identity = await this.identities.findByEmail(normEmail);
    const here = identity && !central ? await this.findUserByEmail(normEmail) : null;
    const member = !identity
      ? false
      : central
        ? (await this.identities.memberships(identity.id)).some((m) => m.membershipStatus === 'active')
        : !!(here && here.status !== 'deactivated');
    // Not awaited, so the answer and its timing stay the same for every email (no enumeration).
    void this.recordResetRequest(normEmail, central, identity?.id ?? null, here?.id ?? null);
    if (identity && member && identity.status !== 'disabled') {
      const { rawToken, expiresInMin } = await this.identities.createResetToken(identity.id);
      const link = central
        ? tenantUrl('app', `/reset-password?token=${rawToken}`)
        : tenantUrl(ctx.subdomain!, `/admin/reset-password?token=${rawToken}`);
      await this.mail.send({
        to: identity.email,
        ...passwordResetMail(link, expiresInMin),
      });
    }
    return generic;
  }

  // ---- POST /auth/reset-password -------------------------------------------
  /**
   * Completes a reset: the new password applies to every workspace and all of
   * the person's sessions are revoked. Membership status is NOT changed here, so
   * a person locked by a workspace admin stays locked (GL-37).
   */
  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<{ message: string }> {
    // Works on app. too (BP-2.3): the password belongs to the person, not a workspace.
    const failed = this.passwords.validatePolicy(newPassword);
    if (failed.length > 0) {
      throw new BadRequestException({
        code: 'AUTH_PASSWORD_TOO_WEAK',
        message: 'Password does not meet the requirements.',
        details: { rules: failed },
      });
    }

    const identityId = await this.identities.consumeResetToken(token);
    if (!identityId) {
      await this.recordPasswordReset(null, { event: 'password_reset', result: 'failed', reason: 'expired_code', method: 'link' });
      throw new UnauthorizedException({
        code: 'AUTH_RESET_TOKEN_INVALID',
        message: 'This reset link is invalid or expired. Request a new one.',
      });
    }

    await this.identities.setPassword(identityId, await this.passwords.hash(newPassword), 'user_revoked');
    await this.recordPasswordReset(identityId, { event: 'password_reset', result: 'success', method: 'link' });
    return {
      message: 'Password updated. Please log in with your new password.',
    };
  }

  /**
   * Issue a session + cookies for an already-authenticated user and build the
   * login response. Shared by login, exchange, and Google sign-in so the
   * session/cookie/redirect logic lives in exactly one place.
   */
  /**
   * SEC56: like issueAuthFor, but a person with 2FA on (and no trusted device here) first gets the
   * code step, as at sign-in. Used where a password was just checked outside sign-in (invite accept).
   */
  async issueAuthOrChallengeFor(
    user: User,
    req: Request,
    res: Response,
    authMethod: AuthMethod,
    keepSignedIn = true,
    opts: { joiningByInvite?: boolean } = {},
  ): Promise<LoginSuccess | TwoFactorRequired> {
    const identity = user.identityId ? await this.identities.findById(user.identityId) : null;
    if (identity && (await this.needsSecondFactor(identity, req))) {
      const ctx = this.requireTenant();
      const challenge = await this.twoFactor.createChallenge(user.id, ctx.tenantId!, authMethod, keepSignedIn, !!opts.joiningByInvite);
      return { twoFactorRequired: true, ...challenge };
    }
    return this.issueAuthFor(user, req, res, authMethod, keepSignedIn, opts);
  }

  async issueAuthFor(
    user: User,
    req: Request,
    res: Response,
    authMethod: AuthMethod,
    keepSignedIn = true,
    opts: { joiningByInvite?: boolean; signIn?: SignInVia } = {},
  ): Promise<LoginSuccess> {
    const ctx = this.requireTenant();
    const roles = await this.rolesOf(user.id);
    const ip = req.ip || '127.0.0.1';
    const ua = (req.headers['user-agent'] as string) || null;
    const via = opts.signIn ?? { method: authMethod, source: 'workspace' };
    await this.issueSessionAndCookies(
      user.id,
      roles,
      ctx,
      this.platformOf(req),
      ip,
      ua,
      res,
      authMethod,
      keepSignedIn,
      { ...via, userId: user.id, email: user.email, ip, userAgent: ua },
      { joiningByInvite: opts.joiningByInvite },
    );
    await this.noteDevice(user, roles, req, res);
    await this.tenantDb.withRepo(User, (repo) =>
      repo.update(user.id, { lastLoginAt: new Date() }),
    );
    if (user.identityId) await this.identities.stampLogin(user.identityId);
    const isAdmin = roles.some((r) =>
      ['tenant_admin', 'super_admin'].includes(r),
    );
    return {
      user: this.buildAuthUser(user, roles, ctx),
      redirectTo: isAdmin ? '/admin' : '/',
      ...(await this.identities.signInRequirements(user.id, roles, authMethod)),
    };
  }

  /**
   * Whether this sign-in must pass the 2FA code. Completes a self-serve reset
   * whose wait is over first (so it takes effect at this login), and skips the
   * code on a device the person trusted for this workspace (DEC-24).
   */
  async needsSecondFactor(identity: Identity, req: Request): Promise<boolean> {
    const due = !!identity.totpResetAt && identity.totpResetAt <= new Date();
    const current = await this.identities.finalizeDueReset(identity);
    if (due) {
      await recordForPerson(this.signInEvents, this.identities, identity.id, { event: 'two_factor_reset_done', result: 'success', email: identity.email });
    }
    if (!current.totpEnabledAt) return false;
    const ctx = this.requireTenant();
    return !(await this.identities.isTrustedDevice(
      current.id,
      ctx.tenantId!,
      this.cookie(req, TRUSTED_DEVICE_COOKIE),
    ));
  }

  // ---- helpers --------------------------------------------------------------

  googleRequiredError() {
    return new ForbiddenException({
      code: 'AUTH_GOOGLE_REQUIRED',
      message: 'This workspace uses Google sign-in. Use "Continue with Google".',
    });
  }

  /** The workspace this person entered last; app. goes straight there next time (BP-2.3, Q1 a). */
  private async rememberWorkspace(userId: string, tenantId: string): Promise<void> {
    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { id: userId }, select: { id: true, identityId: true } }),
    );
    if (user?.identityId) await this.identities.update(user.identityId, { lastTenantId: tenantId });
  }
  private requireTenant() {
    const ctx = getContext();
    if (!ctx.tenantId || !ctx.subdomain) {
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'No workspace found at this address.',
      });
    }
    return ctx;
  }

  private cookie(req: Request, name: string): string | undefined {
    return (req.cookies as Record<string, string> | undefined)?.[name];
  }

  private platformOf(req: Request): ClientPlatform {
    const raw = (req.headers['x-client-platform'] as string) || 'web';
    return (['web', 'android', 'ios'].includes(raw) ? raw : 'web') as ClientPlatform;
  }

  /** Look up by the deterministic HMAC — email_enc can't be matched in SQL. */
  private findUserByEmail(email: string): Promise<User | null> {
    return this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { emailHash: emailHash(email), deletedAt: IsNull() } }),
    );
  }

  private async rolesOf(userId: string): Promise<string[]> {
    const rows = await this.tenantDb.withRepo(UserRole, (repo) =>
      repo.find({ where: { userId } }),
    );
    return rows.map((r) => r.role);
  }

  private async issueSessionAndCookies(
    userId: string,
    roles: string[],
    ctx: { tenantId?: string; subdomain?: string },
    platform: ClientPlatform,
    ip: string,
    ua: string | null,
    res: Response,
    authMethod: AuthMethod,
    keepSignedIn: boolean,
    signIn: SignInFields,
    opts: { joiningByInvite?: boolean } = {},
  ): Promise<void> {
    await this.refusing(signIn, () => {
      assertWorkspaceOpen(roles); // BP-1.7: covers Google, 2FA code and invite accept too
      assertSignInMethodAllowed(authMethod, opts); // SEC47: the workspace's sign-in setting, on every way in
      assertSsoRule(roles, authMethod); // SW17: with SSO on, a learner comes in through the client's app only
    });
    const jti = this.tokens.newJti();
    const sessionId = randomUUID();
    const refresh = this.tokens.newSessionRefreshToken(sessionId);
    const expiresAt = this.sessionEndsAt(roles, keepSignedIn);
    await this.sessions.createWithCap({
      id: sessionId,
      userId,
      accessTokenJti: jti,
      refreshTokenHash: this.tokens.hashToken(refresh),
      clientPlatform: platform,
      ipAddress: ip,
      userAgent: ua,
      expiresAt,
      authMethod,
      persistent: keepSignedIn,
    });
    await this.signInEvents.record({ ...signIn, event: 'sign_in', result: 'success', userId, sessionId });
    await this.rememberWorkspace(userId, ctx.tenantId!);
    const access = await this.tokens.signAccess({
      sub: userId,
      tenant_id: ctx.tenantId!,
      subdomain: ctx.subdomain!,
      roles,
      jti,
    });
    setAuthCookies(res, access, refresh, { persistent: keepSignedIn, sessionExpiresAt: expiresAt });
  }

  /**
   * New-device sign-in email (BP-1.6, DEC-25). Remembers the browser (device
   * cookie) and, when this person has signed in from other browsers before,
   * emails them about the new one: always for admin roles, for learners only
   * if NEW_DEVICE_EMAIL_LEARNERS is on. Never blocks the sign-in.
   */
  private async noteDevice(user: User, roles: string[], req: Request, res: Response): Promise<void> {
    if (!user.identityId) return;
    try {
      const raw = this.cookie(req, DEVICE_COOKIE);
      if (raw && (await this.identities.touchDevice(user.identityId, this.tokens.hashToken(raw)))) return;

      const seenBefore = await this.identities.hasDevices(user.identityId);
      const token = raw ?? this.tokens.newRefreshToken();
      const ua = (req.headers['user-agent'] as string) || null;
      await this.identities.addDevice(user.identityId, this.tokens.hashToken(token), ua);
      if (!raw) {
        const host = (req.hostname || '').toLowerCase();
        const parent = (process.env.COOKIE_DOMAIN || '').replace(/^\./, '').toLowerCase();
        res.cookie(DEVICE_COOKIE, token, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
          maxAge: DEVICE_COOKIE_DAYS * 86_400_000,
          // One browser = one device across workspaces, but only when the parent domain matches this host.
          ...(parent && (host === parent || host.endsWith(`.${parent}`)) ? { domain: parent } : {}),
        });
      }

      const notify = roles.some((r) => SESSION_ADMIN_ROLES.includes(r)) || newDeviceEmailForLearners();
      if (!seenBefore || !notify) return;
      const sub = getContext().subdomain!;
      // OP224: the time in the workspace time zone, with its short name ("IST" for India).
      const tz = await this.tenantDb.runInTenant((m) => workspaceTimeZone(m));
      const now = new Date();
      const zoneName = new Intl.DateTimeFormat('en-IN', { timeZone: tz, timeZoneName: 'short' })
        .formatToParts(now).find((p) => p.type === 'timeZoneName')?.value ?? tz;
      await this.mail.send({
        to: user.email,
        ...newDeviceMail({
          workspace: workspaceAddress(sub),
          device: describeUserAgent(ua),
          when: `${now.toLocaleString('en-IN', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' })} ${zoneName}`,
          ip: req.ip || 'unknown',
          resetLink: tenantUrl(sub, '/forgot-password'),
        }),
      });
    } catch (err) {
      this.logger.warn(`new-device check failed: ${(err as Error).message}`);
    }
  }

  /**
   * When a session (re)started now ends (DEC-22): learners 180 days, any admin
   * role 30 days, both renewed on use; "Keep me signed in" unticked = 12 hours
   * without use. All settings.
   */
  private sessionEndsAt(roles: string[], persistent: boolean): Date {
    const s = sessionSettings();
    const hours = !persistent
      ? s.notKeptHours
      : 24 * (roles.some((r) => SESSION_ADMIN_ROLES.includes(r)) ? s.adminDays : s.learnerDays);
    return new Date(Date.now() + hours * 3_600_000);
  }

  private buildAuthUser(
    user: User,
    roles: string[],
    ctx: { tenantId?: string; subdomain?: string },
  ): AuthUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      roles,
      tenantId: ctx.tenantId!,
      subdomain: ctx.subdomain!,
    };
  }

  /**
   * The attempted address is stored masked (jo•••@example.com) plus its HMAC,
   * so repeated attempts on one address still correlate without the log
   * becoming a plaintext email dump.
   */
  private async recordFailed(
    email: string,
    userId: string | null,
    ip: string | null,
    ua: string | null,
    reason: SignInFailReason,
    attemptNo?: number,
  ): Promise<void> {
    await this.signInEvents.record({
      event: 'sign_in',
      result: 'failed',
      reason,
      method: 'password',
      source: 'workspace',
      email,
      userId,
      ip,
      userAgent: ua,
      attemptNo: attemptNo ?? null,
    });
  }

  /** Runs a sign-in check; a refusal it throws is saved as a failed sign-in, then thrown on (OP71). */
  private async refusing(row: SignInFields, check: () => void | Promise<void>): Promise<void> {
    try {
      await check();
    } catch (err) {
      const reason = signInFailReason(err);
      if (reason) await this.signInEvents.record({ ...row, event: 'sign_in', result: 'failed', reason });
      throw err;
    }
  }

  /**
   * Refused before any lookup (captcha, "Google only" workspace) at this workspace's sign-in
   * page: the member, when the email is one here. Called without await, so the answer keeps its timing.
   */
  private async recordEarlyRefusal(email: string, ip: string, ua: string | null, reason: SignInFailReason): Promise<void> {
    try {
      const user = await this.findUserByEmail(email);
      await this.recordFailed(email, user?.id ?? null, ip, ua, reason);
    } catch (err) {
      this.logger.warn(`captcha sign-in event failed: ${(err as Error).message}`);
    }
  }

  /** An old refresh token came back (SEC53): the session was ended by us. */
  private async recordTokenReuse(userId: string, sessionId: string): Promise<void> {
    await this.signInEvents.record({ event: 'session_ended', result: 'success', reason: 'token_reuse', userId, sessionId });
  }

  /**
   * Forgot password asked for: in this workspace (member or not, userId null when not), or on
   * app. in every workspace of a known email, else our platform log only.
   */
  private async recordResetRequest(email: string, central: boolean, identityId: string | null, userId: string | null): Promise<void> {
    const entry: SignInEntry = { event: 'password_reset_requested', result: 'success', method: 'link', email };
    if (!central) await this.signInEvents.record({ ...entry, source: 'workspace', userId });
    else await recordForPerson(this.signInEvents, this.identities, identityId, { ...entry, source: 'central' });
  }

  /**
   * New password from the emailed link: the login is the person's, so every workspace of theirs
   * gets the row, from app. or a workspace page (DEC-186, user a). A bad or expired link has no
   * person: this workspace only (or our platform log from app.).
   */
  private async recordPasswordReset(identityId: string | null, entry: Omit<SignInEntry, 'userId' | 'email'>): Promise<void> {
    const ctx = getContext();
    const central = !ctx.tenantId;
    const source = central ? 'central' : 'workspace';
    try {
      const identity = identityId ? await this.identities.findById(identityId) : null;
      const email = identity?.email ?? null;
      if (central || identityId) {
        await recordForPerson(this.signInEvents, this.identities, identityId, { ...entry, source, email });
      } else {
        await this.signInEvents.record({ ...entry, source, email, userId: null });
      }
    } catch (err) {
      this.logger.warn(`password reset sign-in event failed: ${(err as Error).message}`);
    }
  }

  /** Membership-level checks that block sign-in to THIS workspace. */
  private assertMembershipUsable(user: User): void {
    if (user.status === 'deactivated') {
      throw new ForbiddenException({
        code: 'AUTH_ACCOUNT_DEACTIVATED',
        message: 'Your account has been deactivated.',
      });
    }
    // Invited but not accepted: only the invite link proves this person may join (SEC38).
    if (user.status === 'pending_invite') {
      throw new ForbiddenException({
        code: 'AUTH_INVITE_PENDING',
        message: 'Please accept your invite first, using the link in your invite email.',
      });
    }
  }

  /** Locked by this workspace's admin, or temporarily after wrong passwords (per person). */
  private lockedError(user: User, identity: Identity): ForbiddenException {
    const tempLocked = this.identities.isLocked(identity);
    return new ForbiddenException({
      code: 'AUTH_ACCOUNT_LOCKED',
      message: 'Your account is locked. Contact your administrator.',
      details: {
        lockedUntil: tempLocked ? identity.lockedUntil!.toISOString() : null,
        lockReason: user.status === 'locked' ? 'admin_locked' : tempLocked ? 'failed_logins' : null,
      },
    });
  }

  private disabledError(): ForbiddenException {
    return new ForbiddenException({
      code: 'AUTH_ACCOUNT_DISABLED',
      message: 'This account has been disabled. Contact support.',
    });
  }
}
