// src/modules/auth/token.service.ts
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { AccessTokenPayload } from '../auth.constants';

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  signAccess(payload: AccessTokenPayload): Promise<string> {
    return this.jwt.signAsync(payload, {
      secret: process.env.JWT_ACCESS_SECRET,
      expiresIn: process.env.JWT_ACCESS_TTL || '1h',
    });
  }

  verifyAccess(token: string): Promise<AccessTokenPayload> {
    return this.jwt.verifyAsync<AccessTokenPayload>(token, {
      secret: process.env.JWT_ACCESS_SECRET,
    });
  }

  /** Decode without verifying (used on logout where the token may be expired). */
  decode(token: string): AccessTokenPayload | null {
    return this.jwt.decode(token) as AccessTokenPayload | null;
  }

  newJti(): string {
    return uuidv4();
  }

  /** Opaque refresh token (returned to the client; only its hash is stored). */
  newRefreshToken(): string {
    return randomBytes(48).toString('hex');
  }

  /**
   * A session refresh token tagged with its session (SEC53): `<session id>.<random>`. Any older token
   * of a live session can then be recognised as a copy, however many renewals ago it was replaced.
   */
  newSessionRefreshToken(sessionId: string): string {
    return `${sessionId}.${this.newRefreshToken()}`;
  }

  /** The session a tagged refresh token belongs to; null for an untagged (older) token. */
  sessionIdOf(token: string): string | null {
    const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[0-9a-f]{96}$/.exec(token);
    return m ? m[1] : null;
  }

  hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
