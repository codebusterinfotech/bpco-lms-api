// src/modules/preview/preview.guard.ts
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PreviewClaims, PreviewTokenService } from './preview-token.service';

/**
 * Validates the `Authorization: Bearer <preview-jwt>` header (spec §2, §6):
 * token must be valid, in preview mode, and scoped to the `:courseId` in the path.
 * Stashes the claims on `req.preview`.
 */
@Injectable()
export class PreviewGuard implements CanActivate {
  constructor(private readonly tokens: PreviewTokenService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const header: string = req.headers['authorization'] ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) {
      throw new UnauthorizedException({
        error: { code: 'preview_token_invalid', message: 'A preview token is required.' },
      });
    }
    let claims: PreviewClaims;
    try {
      claims = await this.tokens.verify(match[1]);
    } catch {
      throw new UnauthorizedException({
        error: {
          code: 'preview_token_expired',
          message: 'This preview link has expired. Generate a fresh one from the course builder.',
        },
      });
    }
    if (!claims.previewMode) {
      throw new UnauthorizedException({
        error: { code: 'preview_token_invalid', message: 'Not a preview token.' },
      });
    }
    if (claims.courseId !== req.params.courseId) {
      throw new ForbiddenException({
        error: { code: 'preview_scope_violation', message: 'Token is scoped to a different course.' },
      });
    }
    req.preview = claims;
    return true;
  }
}
