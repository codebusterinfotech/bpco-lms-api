// src/modules/auth/jwt-auth.guard.ts
import { ALLOW_WHEN_PAUSED_KEY, workspaceBlock } from '../../common/workspace-status';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { getContext } from '../../common/context/async-context';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import { ALLOW_WITHOUT_TWO_FACTOR_KEY } from '../../common/decorators/allow-without-two-factor.decorator';
import { ALLOW_WITHOUT_PASSWORD_CHANGE_KEY } from '../../common/decorators/allow-without-password-change.decorator';
import { IdentityService } from '../../database/identity/identity.service';
import { ACCESS_COOKIE } from './auth.constants';
import { TokenService } from './services/token.service';
import { SessionService } from './services/session.service';

/**
 * Validates the access token (cookie or Bearer), confirms the JWT tenant_id
 * matches the subdomain-resolved tenant (Pattern 6), and that the session
 * (by jti) is still active. Attaches the payload to req.user and the userId
 * to the request context.
 *
 * Before the app can be used (checked in this order):
 * - Workspace status (BP-1.7): suspended → nobody; paused → only the workspace
 *   admin, and only on routes marked @AllowWhenPaused().
 * - "Must change password" (BP-1.3): a person whose admin-set password must be
 *   changed may only use routes marked @AllowWithoutPasswordChange(). Not asked
 *   after a Google sign-in (DEC-21, Q3 b).
 * - "Require 2FA for admins" (DEC-24): when the workspace requires it, an admin
 *   who has not enrolled may only use routes marked @AllowWithoutTwoFactor().
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
    private readonly reflector: Reflector,
    private readonly identities: IdentityService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const token = this.extractToken(req);
    if (!token) {
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Authentication required.',
      });
    }

    let payload;
    try {
      payload = await this.tokens.verifyAccess(token);
    } catch (err) {
      const expired = (err as Error)?.name === 'TokenExpiredError';
      throw new UnauthorizedException({
        code: expired ? 'AUTH_TOKEN_EXPIRED' : 'AUTH_REQUIRED',
        message: expired
          ? 'Your session has expired.'
          : 'Authentication required.',
      });
    }

    const ctx = getContext();
    if (!ctx.tenantId || payload.tenant_id !== ctx.tenantId) {
      // Token issued for a different tenant than the subdomain resolves to.
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Authentication required.',
      });
    }

    const found = await this.sessions.findActiveWithRoles(payload.jti);
    const session = found?.session;
    if (!session || session.expiresAt < new Date()) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REVOKED',
        message: 'Your session is no longer valid.',
      });
    }
    // Roles as they are now, not as they were when the token was issued (SEC46). Every
    // check after this (workspace status, role guards, course access, report scope) uses them.
    payload = { ...payload, roles: found.roles };

    ctx.userId = payload.sub;
    ctx.roles = payload.roles ?? [];
    ctx.authMethod = session.authMethod ?? 'password';
    (req as Request & { user?: unknown }).user = payload;

    const targets = [context.getHandler(), context.getClass()];

    // Workspace status first (BP-1.7): suspended blocks everyone; paused blocks
    // everyone but the workspace admin, who only gets the "paused" page routes.
    const block = workspaceBlock(ctx.tenantStatus, payload.roles ?? []);
    if (block) throw new ForbiddenException(block);
    if (ctx.tenantStatus === 'paused' && !this.reflector.getAllAndOverride<boolean>(ALLOW_WHEN_PAUSED_KEY, targets)) {
      throw new ForbiddenException({
        code: 'TENANT_PAUSED_ADMIN',
        message: 'Your workspace is paused. Choose a plan to continue.',
      });
    }

    const needs = await this.identities.signInRequirements(payload.sub, payload.roles ?? [], ctx.authMethod);
    if (
      needs.passwordChangeRequired &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_PASSWORD_CHANGE_KEY, targets)
    ) {
      throw new ForbiddenException({
        code: 'AUTH_PASSWORD_CHANGE_REQUIRED',
        message: 'Your admin set a temporary password. Choose your own password to continue.',
      });
    }
    const allowWithout = this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_TWO_FACTOR_KEY, targets);
    if (!allowWithout && needs.twoFactorSetupRequired) {
      throw new ForbiddenException({
        code: 'AUTH_2FA_SETUP_REQUIRED',
        message: 'Your workspace requires two-factor authentication. Set it up to continue.',
      });
    }
    return true;
  }

  private extractToken(req: Request): string | null {
    const cookieToken = (req.cookies as Record<string, string> | undefined)?.[
      ACCESS_COOKIE
    ];
    if (cookieToken) return cookieToken;

    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) return auth.slice(7);
    return null;
  }
}
