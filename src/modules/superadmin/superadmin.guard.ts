// src/modules/superadmin/superadmin.guard.ts
import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';

/**
 * Platform-superadmin auth (M4 §9). This surface is cross-tenant and sits
 * outside the tenant JWT role system, so it authenticates with a shared secret
 * passed as `X-Superadmin-Token` (or `Authorization: Bearer <token>`), matched
 * against SUPERADMIN_API_TOKEN. When the env var is unset the surface is closed.
 */
@Injectable()
export class SuperadminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const configured = process.env.SUPERADMIN_API_TOKEN;
    if (!configured) throw new ForbiddenException({ error: { code: 'forbidden', message: 'Superadmin surface is disabled.' } });
    const req = ctx.switchToHttp().getRequest<Request>();
    const header = (req.headers['x-superadmin-token'] as string | undefined)
      ?? (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : undefined);
    if (!header) throw new UnauthorizedException({ error: { code: 'unauthenticated', message: 'Superadmin token required.' } });
    if (header !== configured) throw new ForbiddenException({ error: { code: 'forbidden', message: 'Not a superadmin.' } });
    return true;
  }
}
