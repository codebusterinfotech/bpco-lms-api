// src/modules/auth/auth.service.ts
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { IsNull } from 'typeorm';
import { getContext } from '../../../common/context/async-context';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { UserRole } from '../../../entities/tenant/user-role.entity';
import { PasswordResetToken } from '../../../entities/tenant/password-reset-token.entity';
import { FailedLoginReason } from '../../../entities/tenant/failed-login-attempt.entity';
import { ClientPlatform, Session } from '../../../entities/tenant/session.entity';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { SessionService } from './session.service';
import { setAuthCookies, clearAuthCookies } from '../cookies';
import { RedisService } from '../../../common/services/redis.service';
import {
  ACCESS_COOKIE,
  EXCHANGE_KEY_PREFIX,
  LOCK_DURATION_MIN,
  MAX_FAILED_LOGINS,
  REFRESH_COOKIE,
  REFRESH_TTL_SEC,
  RESET_TOKEN_TTL_MIN,
} from '../auth.constants';
import { emailHash, maskEmail } from '../../../common/crypto/email-crypto';
import { MailService } from '../../../common/services/mail.service';
import { passwordResetMail } from '../../../common/services/mail-templates';
import { CaptchaService } from './captcha.service';
import { tenantUrl } from '../../../common/tenant-url';
import { TwoFactorService } from './two-factor.service';

/** Password accepted, but the account has TOTP on — finish at /auth/2fa/verify. */
export interface TwoFactorRequired {
  twoFactorRequired: true;
  challengeToken: string;
  expiresInSec: number;
}

export interface LoginSuccess {
  user: AuthUser;
  redirectTo: string;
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
  ) {}

  // ---- POST /auth/login -----------------------------------------------------
  async login(
    email: string,
    password: string,
    req: Request,
    res: Response,
    captchaToken?: string,
  ): Promise<LoginResult> {
    const ctx = this.requireTenant();
    const normEmail = email.toLowerCase();
    const ip = req.ip || '127.0.0.1';
    const ua = (req.headers['user-agent'] as string) || null;
    const platform = this.platformOf(req);

    // Repeated failures on this address or IP put a captcha in front of the
    // password check — before any DB work, so it also blunts enumeration.
    await this.captcha.assertPassed(normEmail, ip, captchaToken);

    const user = await this.findUserByEmail(normEmail);
    if (!user) {
      await this.recordFailed(normEmail, null, ip, ua, 'no_user');
      await this.captcha.recordFailure(normEmail, ip);
      throw new UnauthorizedException({
        code: 'AUTH_INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    if (user.status === 'deactivated') {
      throw new ForbiddenException({
        code: 'AUTH_ACCOUNT_DEACTIVATED',
        message: 'Your account has been deactivated.',
      });
    }
    const lockedNow =
      user.status === 'locked' ||
      (user.lockedUntil && user.lockedUntil > new Date());
    if (lockedNow) {
      await this.recordFailed(normEmail, user.id, ip, ua, 'locked');
      throw new ForbiddenException({
        code: 'AUTH_ACCOUNT_LOCKED',
        message: 'Your account is locked. Contact your administrator.',
        details: {
          lockedUntil: user.lockedUntil?.toISOString() ?? null,
          lockReason: user.lockReason ?? null,
        },
      });
    }
    if (!user.passwordHash) {
      await this.recordFailed(normEmail, user.id, ip, ua, 'wrong_auth_method');
      throw new ForbiddenException({
        code: 'AUTH_GOOGLE_REQUIRED',
        message: 'This account requires Google Sign-In.',
      });
    }

    const ok = await this.passwords.compare(password, user.passwordHash);
    if (!ok) {
      await this.onFailedPassword(user.id, normEmail, ip, ua);
      await this.captcha.recordFailure(normEmail, ip);
      throw new UnauthorizedException({
        code: 'AUTH_INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    // Password accepted — the next sign-in from here shouldn't need a captcha.
    await this.captcha.clearFailures(normEmail, ip);

    // Second factor: no cookies are set until the TOTP code is verified.
    if (user.totpEnabledAt) {
      const challenge = await this.twoFactor.createChallenge(user.id, ctx.tenantId!);
      await this.tenantDb.withRepo(User, (repo) =>
        repo.update(user.id, { failedLoginCount: 0, lastFailedLoginAt: null }),
      );
      return { twoFactorRequired: true, ...challenge };
    }

    // Success — reset counters, stamp login.
    await this.tenantDb.withRepo(User, (repo) =>
      repo.update(user.id, {
        failedLoginCount: 0,
        lastFailedLoginAt: null,
        lastLoginAt: new Date(),
      }),
    );

    const roles = await this.rolesOf(user.id);
    await this.issueSessionAndCookies(user.id, roles, ctx, platform, ip, ua, res);

    const isAdmin = roles.some((r) => ['tenant_admin', 'super_admin'].includes(r));
    return {
      user: this.buildAuthUser(user, roles, ctx),
      redirectTo: isAdmin ? '/admin' : '/',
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
    const session = await this.sessions.findActiveByRefreshHash(
      this.tokens.hashToken(raw),
    );
    if (!session) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REVOKED',
        message: 'Your session is no longer valid.',
      });
    }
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
    if (!user || user.status === 'deactivated') {
      await this.sessions.revokeByJti(session.accessTokenJti, 'admin_revoked');
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REVOKED',
        message: 'Your session is no longer valid.',
      });
    }
    if (user.status === 'locked' || (user.lockedUntil && user.lockedUntil > new Date())) {
      throw new ForbiddenException({
        code: 'AUTH_ACCOUNT_LOCKED',
        message: 'Your account is locked. Contact your administrator.',
      });
    }

    const roles = await this.rolesOf(user.id);
    const newJti = this.tokens.newJti();
    const newRefresh = this.tokens.newRefreshToken();
    const newExpiresAt = new Date(Date.now() + REFRESH_TTL_SEC * 1000);
    await this.sessions.rotate(
      session.id,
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
    setAuthCookies(res, access, newRefresh);
    return { user: this.buildAuthUser(user, roles, ctx) };
  }

  // ---- POST /auth/logout ----------------------------------------------------
  async logout(req: Request, res: Response): Promise<void> {
    try {
      const access = this.cookie(req, ACCESS_COOKIE);
      const refresh = this.cookie(req, REFRESH_COOKIE);
      if (access) {
        const decoded = this.tokens.decode(access);
        if (decoded?.jti) {
          await this.sessions.revokeByJti(decoded.jti, 'user_logout');
        }
      } else if (refresh) {
        const session = await this.sessions.findActiveByRefreshHash(
          this.tokens.hashToken(refresh),
        );
        if (session) {
          await this.sessions.revokeByJti(session.accessTokenJti, 'user_logout');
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

    const payload = JSON.parse(raw) as { userId: string; tenantId: string };
    // Tenant boundary check — a token issued for tenant A can't be redeemed on B.
    if (payload.tenantId !== ctx.tenantId) throw invalid();

    const user = await this.tenantDb.withRepo(User, (repo) =>
      repo.findOne({ where: { id: payload.userId, deletedAt: IsNull() } }),
    );
    if (!user) throw invalid();
    if (user.status === 'deactivated') {
      throw new ForbiddenException({
        code: 'AUTH_ACCOUNT_DEACTIVATED',
        message: 'Your account has been deactivated.',
      });
    }
    if (user.status === 'locked' || (user.lockedUntil && user.lockedUntil > new Date())) {
      throw new ForbiddenException({
        code: 'AUTH_ACCOUNT_LOCKED',
        message: 'Your account is locked. Contact your administrator.',
      });
    }

    // Central login verified the password on another origin — the second factor
    // still has to be satisfied here, where the seed lives.
    if (user.totpEnabledAt) {
      const challenge = await this.twoFactor.createChallenge(user.id, ctx.tenantId!);
      return { twoFactorRequired: true, ...challenge };
    }

    return this.issueAuthFor(user, req, res);
  }

  // ---- POST /auth/forgot-password ------------------------------------------
  async forgotPassword(email: string): Promise<{ message: string }> {
    const ctx = this.requireTenant();
    const generic = {
      message: 'If an account exists, a reset link has been sent.',
    };
    const user = await this.findUserByEmail(email.toLowerCase());
    if (user && user.status !== 'deactivated') {
      const rawToken = this.tokens.newRefreshToken();
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MIN * 60 * 1000);
      await this.tenantDb.withRepo(PasswordResetToken, (repo) =>
        repo.save(
          repo.create({
            userId: user.id,
            tokenHash: this.tokens.hashToken(rawToken),
            expiresAt,
          }),
        ),
      );
      const link = tenantUrl(ctx.subdomain!, `/admin/reset-password?token=${rawToken}`);
      await this.mail.send({
        to: user.email,
        ...passwordResetMail(link, RESET_TOKEN_TTL_MIN),
      });
    }
    return generic;
  }

  // ---- POST /auth/reset-password -------------------------------------------
  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<{ message: string }> {
    this.requireTenant();
    const failed = this.passwords.validatePolicy(newPassword);
    if (failed.length > 0) {
      throw new BadRequestException({
        code: 'AUTH_PASSWORD_TOO_WEAK',
        message: 'Password does not meet the requirements.',
        details: { rules: failed },
      });
    }

    const row = await this.tenantDb.withRepo(PasswordResetToken, (repo) =>
      repo.findOne({
        where: { tokenHash: this.tokens.hashToken(token), usedAt: IsNull() },
      }),
    );
    if (!row || row.expiresAt < new Date()) {
      throw new UnauthorizedException({
        code: 'AUTH_RESET_TOKEN_INVALID',
        message: 'This reset link is invalid or expired. Request a new one.',
      });
    }

    const newHash = await this.passwords.hash(newPassword);
    await this.tenantDb.runInTenant(async (manager) => {
      await manager.getRepository(User).update(row.userId, {
        passwordHash: newHash,
        failedLoginCount: 0,
        lockedUntil: null,
        lockReason: null,
        status: 'active',
      });
      await manager
        .getRepository(PasswordResetToken)
        .update(row.id, { usedAt: new Date() });
      // Revoke all sessions — the user must log in fresh (api-spec §9).
      await manager
        .getRepository(Session)
        .update(
          { userId: row.userId, revokedAt: IsNull() },
          { revokedAt: new Date(), revokedReason: 'user_revoked' },
        );
    });
    return {
      message: 'Password updated. Please log in with your new password.',
    };
  }

  /**
   * Issue a session + cookies for an already-authenticated user and build the
   * login response. Shared by login, exchange, and Google sign-in so the
   * session/cookie/redirect logic lives in exactly one place.
   */
  async issueAuthFor(
    user: User,
    req: Request,
    res: Response,
  ): Promise<{ user: AuthUser; redirectTo: string }> {
    const ctx = this.requireTenant();
    const roles = await this.rolesOf(user.id);
    await this.issueSessionAndCookies(
      user.id,
      roles,
      ctx,
      this.platformOf(req),
      req.ip || '127.0.0.1',
      (req.headers['user-agent'] as string) || null,
      res,
    );
    await this.tenantDb.withRepo(User, (repo) =>
      repo.update(user.id, { lastLoginAt: new Date() }),
    );
    const isAdmin = roles.some((r) =>
      ['tenant_admin', 'super_admin'].includes(r),
    );
    return {
      user: this.buildAuthUser(user, roles, ctx),
      redirectTo: isAdmin ? '/admin' : '/',
    };
  }

  // ---- helpers --------------------------------------------------------------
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
  ): Promise<void> {
    const jti = this.tokens.newJti();
    const refresh = this.tokens.newRefreshToken();
    const expiresAt = new Date(Date.now() + REFRESH_TTL_SEC * 1000);
    await this.sessions.createWithCap({
      userId,
      accessTokenJti: jti,
      refreshTokenHash: this.tokens.hashToken(refresh),
      clientPlatform: platform,
      ipAddress: ip,
      userAgent: ua,
      expiresAt,
    });
    const access = await this.tokens.signAccess({
      sub: userId,
      tenant_id: ctx.tenantId!,
      subdomain: ctx.subdomain!,
      roles,
      jti,
    });
    setAuthCookies(res, access, refresh);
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
    reason: FailedLoginReason,
  ): Promise<void> {
    await this.tenantDb.runInTenant(async (manager) => {
      await manager.query(
        `INSERT INTO failed_login_attempts (email, email_hash, user_id, ip_address, user_agent, reason)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [maskEmail(email), emailHash(email), userId, ip, ua, reason],
      );
    });
  }

  private async onFailedPassword(
    userId: string,
    email: string,
    ip: string | null,
    ua: string | null,
  ): Promise<void> {
    await this.recordFailed(email, userId, ip, ua, 'wrong_password');
    await this.tenantDb.runInTenant(async (manager) => {
      const repo = manager.getRepository(User);
      const user = await repo.findOne({ where: { id: userId } });
      if (!user) return;
      const count = (user.failedLoginCount ?? 0) + 1;
      const patch: Partial<User> = {
        failedLoginCount: count,
        lastFailedLoginAt: new Date(),
      };
      if (count >= MAX_FAILED_LOGINS) {
        patch.lockedUntil = new Date(Date.now() + LOCK_DURATION_MIN * 60 * 1000);
        patch.lockReason = 'failed_logins';
      }
      await repo.update(userId, patch);
    });
  }
}
