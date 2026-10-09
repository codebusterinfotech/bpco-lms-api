// src/modules/auth/session.service.ts
import { Injectable } from '@nestjs/common';
import { IsNull, LessThanOrEqual } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import {
  AuthMethod,
  ClientPlatform,
  RevokedReason,
  Session,
} from '../../../entities/tenant/session.entity';
import { MAX_SESSIONS } from '../auth.constants';

export interface CreateSessionInput {
  userId: string;
  accessTokenJti: string;
  refreshTokenHash: string;
  clientPlatform: ClientPlatform;
  ipAddress: string;
  userAgent?: string | null;
  expiresAt: Date;
  authMethod: AuthMethod;
}

@Injectable()
export class SessionService {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /** Create a session, enforcing the 3-concurrent cap by evicting oldest (§29.2). */
  async createWithCap(input: CreateSessionInput): Promise<Session> {
    return this.tenantDb.runInTenant(async (manager) => {
      const repo = manager.getRepository(Session);
      const now = new Date();

      const active = await repo.find({
        where: { userId: input.userId, revokedAt: IsNull() },
        order: { createdAt: 'ASC' },
      });
      const live = active.filter((s) => s.expiresAt > now);

      // Leave room for the new one → keep at most MAX_SESSIONS-1 existing.
      const overflow = live.length - (MAX_SESSIONS - 1);
      for (let i = 0; i < overflow; i++) {
        live[i].revokedAt = now;
        live[i].revokedReason = 'evicted_oldest';
        await repo.save(live[i]);
      }

      const session = repo.create({
        userId: input.userId,
        accessTokenJti: input.accessTokenJti,
        refreshTokenHash: input.refreshTokenHash,
        clientPlatform: input.clientPlatform,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent ?? null,
        expiresAt: input.expiresAt,
        authMethod: input.authMethod,
      });
      return repo.save(session);
    });
  }

  async findActiveByJti(jti: string): Promise<Session | null> {
    return this.tenantDb.withRepo(Session, (repo) =>
      repo.findOne({ where: { accessTokenJti: jti, revokedAt: IsNull() } }),
    );
  }

  async findActiveByRefreshHash(hash: string): Promise<Session | null> {
    return this.tenantDb.withRepo(Session, (repo) =>
      repo.findOne({ where: { refreshTokenHash: hash, revokedAt: IsNull() } }),
    );
  }

  async rotate(
    sessionId: string,
    newJti: string,
    newRefreshHash: string,
    newExpiresAt: Date,
  ): Promise<void> {
    await this.tenantDb.withRepo(Session, (repo) =>
      repo.update(sessionId, {
        accessTokenJti: newJti,
        refreshTokenHash: newRefreshHash,
        expiresAt: newExpiresAt,
        lastActiveAt: new Date(),
      }),
    );
  }

  async revokeByJti(jti: string, reason: RevokedReason): Promise<void> {
    await this.tenantDb.withRepo(Session, (repo) =>
      repo.update(
        { accessTokenJti: jti, revokedAt: IsNull() },
        { revokedAt: new Date(), revokedReason: reason },
      ),
    );
  }

  async revokeAllForUser(userId: string, reason: RevokedReason): Promise<void> {
    await this.tenantDb.withRepo(Session, (repo) =>
      repo.update(
        { userId, revokedAt: IsNull() },
        { revokedAt: new Date(), revokedReason: reason },
      ),
    );
  }

  /** Housekeeping helper (not yet scheduled): mark expired sessions revoked. */
  async sweepExpired(): Promise<void> {
    await this.tenantDb.withRepo(Session, (repo) =>
      repo.update(
        { revokedAt: IsNull(), expiresAt: LessThanOrEqual(new Date()) },
        { revokedAt: new Date(), revokedReason: 'expired' },
      ),
    );
  }
}
