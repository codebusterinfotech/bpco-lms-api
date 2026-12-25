// src/modules/auth/google-auth.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Request, Response } from 'express';
import { randomBytes } from 'crypto';
import { getContext } from '../../../common/context/async-context';
import { RedisService } from '../../../common/services/redis.service';
import { centralAppUrl, workspaceUrlFromCentral } from '../../../common/tenant-url';
import { singleWorkspace } from '../../../common/single-workspace';
import { Tenant } from '../../../entities/public/tenant.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { CentralAuthService } from './central-auth.service';
import { OAUTH_STATE_COOKIE, OAUTH_STATE_TTL_SEC } from '../auth.constants';
import { SignInEventService } from '../../../common/services/sign-in-event.service';
import type { SignInFailReason } from '../../../entities/tenant/sign-in-event.entity';
import { recordForPerson } from '../sign-in-reason';

/** Google sign-in refusals saved on the "Sign-in activity" tab (OP71); others had no verified email. */
const GOOGLE_FAIL_REASONS: Record<string, SignInFailReason> = {
  AUTH_GOOGLE_EMAIL_NOT_FOUND: 'no_user',
  AUTH_ACCOUNT_LOCKED: 'locked',
  AUTH_GOOGLE_EMAIL_MISMATCH: 'google_email_mismatch',
  AUTH_PASSWORD_REQUIRED: 'wrong_auth_method',
  TENANT_PAUSED: 'workspace_blocked',
  TENANT_SUSPENDED: 'workspace_blocked',
};

/** Carries a /login?error=<code> redirect code out of the sign-in helper. */
class GoogleAuthError extends Error {
  constructor(readonly googleCode: string) {
    super(googleCode);
  }
}

/** Where a Google sign-in started; kept in Redis under the state value (BP-2.4). */
interface OAuthStart {
  from: string | null;
  to: 'admin' | null;
  keep: boolean;
}
const OAUTH_START_KEY_PREFIX = 'auth:oauth:';

/**
 * Google Sign-In through one return address on app. (DEC-26, GL-20; api-spec
 * §6). Sign-in never creates people: the verified Google email must belong to
 * an existing login (DEC-23), which Google is linked to on first use. Each
 * workspace's sign-in setting is respected ("password only" refuses Google).
 * The jump into the workspace uses the one-time token, so 2FA, workspace status
 * and "Keep me signed in" are applied there as for any other sign-in.
 */
@Injectable()
export class GoogleAuthService {
  private readonly logger = new Logger(GoogleAuthService.name);

  constructor(
    private readonly identities: IdentityService,
    private readonly redis: RedisService,
    private readonly central: CentralAuthService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
    private readonly signInEvents: SignInEventService,
  ) {}

  // ---- GET /auth/google/initiate -------------------------------------------
  /**
   * Starts Google sign-in on app.: ?from=<workspace> when it began on a
   * workspace page, ?to=admin from the admin app, ?keep=0 for "Keep me signed
   * in" unticked. A start on a workspace address (old link) moves to app.
   * first, so the check cookie lives where Google returns.
   */
  async initiate(req: Request, res: Response): Promise<void> {
    const ctx = getContext();
    const keep = req.query['keep'] === '0' ? '0' : '1';
    const to = req.query['to'] === 'admin' ? 'admin' : null;
    // SW1: one address, so Google starts right here for the one workspace (a jump to app. would loop).
    const single = singleWorkspace();
    if (ctx.tenantId && !single) {
      const q = new URLSearchParams({ from: ctx.subdomain!, keep, ...(to ? { to } : {}) });
      res.redirect(`${centralAppUrl()}/api/v1/auth/google/initiate?${q.toString()}`);
      return;
    }

    const rawFrom = single ?? (typeof req.query['from'] === 'string' ? req.query['from'].toLowerCase() : '');
    const from = /^[a-z0-9-]{1,63}$/.test(rawFrom) ? rawFrom : null;
    if (from) {
      // Only a real workspace may be a return address (no open redirect).
      const tenant = await this.tenantRepo.findOne({ where: { subdomain: from } });
      if (!tenant || tenant.deletedAt || tenant.status === 'deleted') {
        res.redirect(this.startPage(null, null, 'AUTH_GOOGLE_FAILED'));
        return;
      }
      if (tenant.status === 'suspended') {
        res.redirect(this.startPage(from, to, 'TENANT_SUSPENDED'));
        return;
      }
      if (tenant.authMode === 'password_only') {
        res.redirect(this.startPage(from, to, 'AUTH_PASSWORD_REQUIRED'));
        return;
      }
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      this.logger.warn('GOOGLE_CLIENT_ID not configured — cannot start OAuth');
      res.redirect(this.startPage(from, to, 'AUTH_GOOGLE_FAILED'));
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
    const start: OAuthStart = { from, to, keep: keep === '1' };
    await this.redis.setEx(OAUTH_START_KEY_PREFIX + state, JSON.stringify(start), OAUTH_STATE_TTL_SEC);

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: this.redirectUri(),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  }

  // ---- GET /auth/google/callback (on app.) ---------------------------------
  /**
   * Google returns here for every workspace. Finds the person by verified
   * email, links Google the first time, then jumps into the workspace with a
   * one-time token (which asks the 2FA code when needed), or shows the picker
   * on app. Errors go back to the page where it started.
   */
  async callback(
    code: string | undefined,
    stateParam: string | undefined,
    req: Request,
    res: Response,
  ): Promise<void> {
    const stateCookie = (req.cookies as Record<string, string> | undefined)?.[OAUTH_STATE_COOKIE];
    res.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
    const raw = stateParam ? await this.redis.getDel(OAUTH_START_KEY_PREFIX + stateParam) : null;
    const start: OAuthStart = raw ? (JSON.parse(raw) as OAuthStart) : { from: null, to: null, keep: true };

    if (!code || !stateCookie || stateCookie !== stateParam || !raw) {
      res.redirect(this.startPage(start.from, start.to, 'AUTH_GOOGLE_STATE_INVALID'));
      return;
    }

    let email: string | null = null;
    try {
      const profile = await this.exchangeCode(code, this.redirectUri());
      email = profile.email;
      const identity = await this.signInIdentity(profile.email, profile.sub);
      const where = await this.central.enterAfterGoogle(identity, start.from, start.keep);
      if ('pickerToken' in where) {
        res.redirect(`${centralAppUrl()}/login?picker=${encodeURIComponent(where.pickerToken)}`);
        return;
      }
      res.redirect(
        workspaceUrlFromCentral(where.subdomain, `/auth/callback?exchange=${encodeURIComponent(where.exchangeToken)}`),
      );
    } catch (err) {
      const signInCode = (err as { signInCode?: string }).signInCode;
      const codeStr = signInCode ?? (err instanceof GoogleAuthError ? err.googleCode : 'AUTH_GOOGLE_FAILED');
      if (!signInCode && !(err instanceof GoogleAuthError)) {
        this.logger.error(`Google callback failed: ${(err as Error).message}`);
      }
      const reason = GOOGLE_FAIL_REASONS[codeStr];
      if (email && reason) await this.recordFailed(email, start.from, reason);
      res.redirect(this.startPage(start.from, start.to, codeStr));
    }
  }

  /**
   * A refused Google sign-in (OP71, DEC-186). Started on a workspace page: that workspace (the
   * member, or no one). Started on app.: every workspace of a known email, else our platform log.
   */
  private async recordFailed(email: string, from: string | null, reason: SignInFailReason): Promise<void> {
    try {
      const identity = await this.identities.findByEmail(email);
      const entry = { event: 'sign_in' as const, result: 'failed' as const, reason, method: 'google' as const, email };
      if (!from) {
        await recordForPerson(this.signInEvents, this.identities, identity?.id ?? null, { ...entry, source: 'central' });
        return;
      }
      const tenant = await this.tenantRepo.findOne({ where: { subdomain: from } });
      if (!tenant) return;
      const member = identity ? (await this.identities.memberships(identity.id)).find((m) => m.tenantId === tenant.id) : undefined;
      await this.signInEvents.record({ ...entry, source: 'workspace', userId: member?.tenantUserId ?? null }, tenant.schemaName);
    } catch (err) {
      this.logger.warn(`Google sign-in event failed: ${(err as Error).message}`);
    }
  }

  // ---- helpers --------------------------------------------------------------
  /**
   * The person behind a verified Google email (DEC-23). Never creates one
   * (DEC-26). Links Google the first time; one Google account per person
   * (hijack protection §6.2).
   */
  private async signInIdentity(email: string, sub: string) {
    const identity = await this.identities.findByEmail(email);
    if (!identity) throw new GoogleAuthError('AUTH_GOOGLE_EMAIL_NOT_FOUND');
    if (identity.status === 'disabled' || this.identities.isLocked(identity)) {
      throw new GoogleAuthError('AUTH_ACCOUNT_LOCKED');
    }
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
    return identity;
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

  /** The one Google return address, on app. (DEC-26). */
  private redirectUri(): string {
    return `${centralAppUrl()}/api/v1/auth/google/callback`;
  }

  /** The sign-in page where it started (workspace, its admin app, or app.), with an error code. */
  private startPage(from: string | null, to: 'admin' | null, code: string): string {
    const q = `?error=${encodeURIComponent(code)}`;
    if (!from) return `${centralAppUrl()}/login${q}`;
    return workspaceUrlFromCentral(from, `${to === 'admin' ? '/admin' : ''}/login${q}`);
  }
}
