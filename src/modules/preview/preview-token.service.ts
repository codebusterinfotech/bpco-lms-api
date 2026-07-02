// src/modules/preview/preview-token.service.ts
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

export interface PreviewClaims {
  sub: string; // admin user who generated the token
  tid: string; // tenant id
  courseId: string;
  previewMode: true;
  scope: string[]; // ['preview:read']
  iat?: number;
  exp?: number;
}

const DEFAULT_TTL = 3600;
const MAX_TTL = 14400;

/** Mints + verifies short-lived, course-scoped preview JWTs (spec §1). */
@Injectable()
export class PreviewTokenService {
  constructor(private readonly jwt: JwtService) {}

  async sign(
    courseId: string,
    userId: string,
    tenantId: string,
    ttlSeconds = DEFAULT_TTL,
  ): Promise<{ token: string; expiresAt: string }> {
    const ttl = Math.min(Math.max(Math.round(ttlSeconds) || DEFAULT_TTL, 60), MAX_TTL);
    const token = await this.jwt.signAsync(
      { tid: tenantId, courseId, previewMode: true, scope: ['preview:read'] },
      { secret: process.env.JWT_ACCESS_SECRET, subject: userId, expiresIn: ttl },
    );
    return { token, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
  }

  verify(token: string): Promise<PreviewClaims> {
    return this.jwt.verifyAsync<PreviewClaims>(token, {
      secret: process.env.JWT_ACCESS_SECRET,
    });
  }
}
