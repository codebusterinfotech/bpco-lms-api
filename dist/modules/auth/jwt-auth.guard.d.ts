import { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IdentityService } from '../../database/identity/identity.service';
import { TokenService } from './services/token.service';
import { SessionService } from './services/session.service';
export declare class JwtAuthGuard implements CanActivate {
    private readonly tokens;
    private readonly sessions;
    private readonly reflector;
    private readonly identities;
    constructor(tokens: TokenService, sessions: SessionService, reflector: Reflector, identities: IdentityService);
    canActivate(context: ExecutionContext): Promise<boolean>;
    private extractToken;
}
