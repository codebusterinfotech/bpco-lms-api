// src/modules/auth/google-auth.service.ts
import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Request, Response } from 'express';
import { randomBytes } from 'crypto';
import { getContext } from '../../../common/context/async-context';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
import { User } from '../../../entities/tenant/user.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { AuthService } from './auth.service';
import { TwoFactorService } from './two-factor.service';
import { OAUTH_KEEP_COOKIE, OAUTH_STATE_COOKIE, OAUTH_STATE_TTL_SEC } from '../auth.constants';
import { emailHash } from '../../../common/crypto/email-crypto';

/** Carries a /login?error=<code> redirect code out of the sign-in helper. */
class GoogleAuthError extends Error {
  constructor(readonly googleCode: string) {
    super(googleCode);
  }
}

/**
 * Google Sign-In (api-spec §6, implementation-notes §6). Per-tenant toggleable:
 * password_only tenants reject. Sign-in never auto-creates users (DEC-26): the
 * person must already be a member of this workspace. The Google account is
 * linked to the person's identity (public.identity_logins, DEC-23) on first
 * use, so it then works in every workspace they belong to. Only emails that
 * Google reports as verified are accepted.
 */
@Injectable()
export class GoogleAuthService {
  private readonly logger = new Logger(GoogleAuthService.name);

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly auth: AuthService,
    private readonly identities: IdentityService,
    private readonly twoFactor: TwoFactorService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  // ---- GET /auth/google/initiate -------------------------------------------
  async initiate(req: Request, res: Response): Promise<void> {
    const ctx = getContext();
    if (!ctx.tenantId) {
      res.redirect(this.loginError('AUTH_GOOGLE_FAILED'));
      return;
    }
    const tenant = await this.tenantRepo.findOne({ where: { id: ctx.tenantId } });
    if (!tenant || tenant.status === 'suspended') {
      res.redirect(this.loginError('AUTH_GOOGLE_FAILED'));
      return;
    }
    if (tenant.authMode === 'password_only') {
      res.redirect(this.loginError('AUTH_PASSWORD_REQUIRED'));
      return;
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      this.logger.warn('GOOGLE_CLIENT_ID not configured — cannot start OAuth');
      res.redirect(this.loginError('AUTH_GOOGLE_FAILED'));
      return;
    }

    const state = randomBytes(24).toString('base64url');
    res.cookie(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: OAUTH_STATE_TTL_SEC * 1000,
    });
    // "Keep me signed in" (BP-1.4): the start link carries ?keep=0 when unticked.
    res.cookie(OAUTH_KEEP_COOKIE, req.query['keep'] === '0' ? '0' : '1', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: OAUTH_STATE_TTL_SEC * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: this.redirectUri(req),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  }

  // ---- GET /auth/google/callback -------------------------------------------
  async callback(
    code: string | undefined,
    stateParam: string | undefined,
    req: Request,
    res: Response,
  ): Promise<void> {
    const stateCookie = (req.cookies as Record<string, string> | undefined)?.[
      OAUTH_STATE_COOKIE
    ];
    res.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
    const keepSignedIn =
      (req.cookies as Record<string, string> | undefined)?.[OAUTH_KEEP_COOKIE] !== '0';
    res.clearCookie(OAUTH_KEEP_COOKIE, { path: '/' });

    if (!code || !stateCookie || stateCookie !== stateParam) {
      res.redirect(this.loginError('AUTH_GOOGLE_STATE_INVALID'));
      return;
    }

    try {
      const profile = await this.exchangeCode(code, this.redirectUri(req));
      const user = await this.handleSignIn(profile.email, profile.sub);
      // Google proves the email, not the second factor: a 2FA user still has to
      // enter the code (DEC-24). The login page picks the challenge up from ?twofa=.
      const identity = user.identityId ? await this.identities.findById(user.identityId) : null;
      if (identity && (await this.auth.needsSecondFactor(identity, req))) {
        const ctx = getContext();
        const { challengeToken } = await this.twoFactor.createChallenge(user.id, ctx.tenantId!, 'google', keepSignedIn);
        res.redirect(`/login?twofa=${encodeURIComponent(challengeToken)}`);
        return;
      }
      const { redirectTo } = await this.auth.issueAuthFor(user, req, res, 'google', keepSignedIn);
      res.redirect(redirectTo);
    } catch (err) {
      // Workspace paused / suspended (BP-1.7) goes back to the login page with its code.
      const statusCode =
        err instanceof ForbiddenException
          ? (err.getResponse() as { code?: string }).code
          : undefined;
      if (statusCode === 'TENANT_PAUSED' || statusCode === 'TENANT_SUSPENDED') {
        res.redirect(this.loginError(statusCode));
        return;
      }
      const codeStr =
        err instanceof GoogleAuthError ? err.googleCode : 'AUTH_GOOGLE_FAILED';
      if (!(err instanceof GoogleAuthError)) {
        this.logger.error(`Google callback failed: ${(err as Error).message}`);
      }
      res.redirect(this.loginError(codeStr));
    }
  }

  // ---- helpers --------------------------------------------------------------
  /** Look up the (must-exist) membership + identity, enforce status, link Google first time. */
  private async handleSignIn(email: string, sub: string): Promise<User> {
    const identity = await this.identities.findByEmail(email);
    const user = identity
      ? await this.tenantDb.withRepo(User, (repo) =>
          repo.findOne({ where: { emailHash: emailHash(email), deletedAt: IsNull() } }),
        )
      : null;
    if (!identity || !user) throw new GoogleAuthError('AUTH_GOOGLE_EMAIL_NOT_FOUND');

    if (
      user.status === 'deactivated' ||
      user.status === 'locked' ||
      identity.status === 'disabled' ||
      this.identities.isLocked(identity)
    ) {
      throw new GoogleAuthError('AUTH_ACCOUNT_LOCKED');
    }

    // This Google account already linked to someone else, or this person already
    // linked a different Google account: reject (hijack protection §6.2).
    const linkedTo = await this.identities.findLogin('google', sub);
    if (linkedTo && linkedTo.identityId !== identity.id) {
      throw new GoogleAuthError('AUTH_GOOGLE_EMAIL_MISMATCH');
    }
    const own = await this.identities.loginsFor(identity.id, 'google');
    if (own.some((l) => l.subject !== sub)) {
      throw new GoogleAuthError('AUTH_GOOGLE_EMAIL_MISMATCH');
    }
    if (linkedTo) await this.identities.touchLogin(linkedTo.id);
    else await this.identities.linkLogin(identity.id, 'google', sub);
    return user;
  }

  /** Exchange the authorization code for tokens, then fetch the user profile. */
  private async exchangeCode(
    code: string,
    redirectUri: string,
  ): Promise<{ email: string; sub: string }> {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      this.logger.error('Google OAuth env not configured (id/secret missing)');
      throw new GoogleAuthError('AUTH_GOOGLE_FAILED');
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      // Surface Google's real reason (redirect_uri_mismatch, invalid_grant,
      // invalid_client, ...) — the #1 thing needed to debug OAuth setup.
      this.logger.error(
        `Google token exchange failed (HTTP ${tokenRes.status}): ` +
          `${tokenJson.error ?? 'unknown'} — ${tokenJson.error_description ?? ''} ` +
          `[redirect_uri=${redirectUri}]`,
      );
      throw new GoogleAuthError('AUTH_GOOGLE_FAILED');
    }

    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!infoRes.ok) {
      this.logger.error(`Google userinfo failed (HTTP ${infoRes.status})`);
      throw new GoogleAuthError('AUTH_GOOGLE_FAILED');
    }
    const info = (await infoRes.json()) as { sub?: string; email?: string; email_verified?: boolean };
    if (!info.email || !info.sub) throw new GoogleAuthError('AUTH_GOOGLE_FAILED');
    // Accounts are matched by email, so only an address Google has verified counts (DEC-26).
    if (info.email_verified !== true) throw new GoogleAuthError('AUTH_GOOGLE_EMAIL_UNVERIFIED');

    return { email: info.email, sub: info.sub };
  }

  private redirectUri(req: Request): string {
    return `${req.protocol}://${req.get('host')}/api/v1/auth/google/callback`;
  }

  /** Relative redirect to the SPA login page with an error code (same origin). */
  private loginError(code: string): string {
    return `/login?error=${encodeURIComponent(code)}`;
  }
}
