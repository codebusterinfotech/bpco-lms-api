// src/common/guards/roles.guard.ts
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { AccessTokenPayload } from '../../modules/auth/auth.constants';

/**
 * Role check (api-spec §2.2). Runs AFTER JwtAuthGuard, which attaches the
 * verified payload to req.user. 403 AUTHZ_FORBIDDEN when the user lacks every
 * required role.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const user = (req as Request & { user?: AccessTokenPayload }).user;
    const roles = user?.roles ?? [];
    if (!roles.some((r) => required.includes(r))) {
      throw new ForbiddenException({
        code: 'AUTHZ_FORBIDDEN',
        message: 'You do not have permission to perform this action.',
      });
    }
    return true;
  }
}
