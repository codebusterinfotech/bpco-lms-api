// src/modules/auth/token.service.ts
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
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

  /** SEC93 (L6): signature checked, expiry not (sign-out with an expired token); null when it is not ours. */
  async verifyIgnoringExpiry(token: string): Promise<AccessTokenPayload | null> {
    try {
      return await this.jwt.verifyAsync<AccessTokenPayload>(token, { secret: process.env.JWT_ACCESS_SECRET, ignoreExpiration: true });
    } catch {
      return null;
    }
  }

  /** Decode without verifying. */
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
   * A session refresh token tagged with its session (SEC53): `<session id>.<random><signature>`. Any
   * older token of a live session can then be recognised as a copy, however many renewals ago it was
   * replaced. The last 48 hex characters sign the session id and the random part (SEC65), so a made-up
   * token that only names a session is not taken for a copy and cannot end that session.
   */
  newSessionRefreshToken(sessionId: string): string {
    const random = randomBytes(24).toString('hex');
    return `${sessionId}.${random}${this.sessionSignature(sessionId, random)}`;
  }

  /** The session a tagged refresh token belongs to, only when its signature is ours; null otherwise. */
  sessionIdOf(token: string): string | null {
    const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([0-9a-f]{48})([0-9a-f]{48})$/.exec(token);
    if (!m) return null;
    const expected = Buffer.from(this.sessionSignature(m[1], m[2]), 'hex');
    const given = Buffer.from(m[3], 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected) ? m[1] : null;
  }

  private sessionSignature(sessionId: string, random: string): string {
    const secret = process.env.JWT_REFRESH_SECRET;
    if (!secret) throw new Error('JWT_REFRESH_SECRET is not set');
    return createHmac('sha256', secret).update(`${sessionId}.${random}`).digest('hex').slice(0, 48);
  }

  hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
