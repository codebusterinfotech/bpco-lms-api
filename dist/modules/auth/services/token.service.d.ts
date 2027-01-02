import { JwtService } from '@nestjs/jwt';
import { AccessTokenPayload } from '../auth.constants';
export declare class TokenService {
    private readonly jwt;
    constructor(jwt: JwtService);
    signAccess(payload: AccessTokenPayload): Promise<string>;
    verifyAccess(token: string): Promise<AccessTokenPayload>;
    verifyIgnoringExpiry(token: string): Promise<AccessTokenPayload | null>;
    decode(token: string): AccessTokenPayload | null;
    newJti(): string;
    newRefreshToken(): string;
    newSessionRefreshToken(sessionId: string): string;
    sessionIdOf(token: string): string | null;
    private sessionSignature;
    hashToken(token: string): string;
}
