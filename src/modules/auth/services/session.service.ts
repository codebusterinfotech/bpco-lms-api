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
import { RoleName, UserRole } from '../../../entities/tenant/user-role.entity';
import { sessionSettings } from '../auth.constants';

export interface CreateSessionInput {
  /** Chosen up front so the refresh token can carry it (SEC53). */
  id?: string;
  userId: string;
  accessTokenJti: string;
  refreshTokenHash: string;
  clientPlatform: ClientPlatform;
  ipAddress: string;
  userAgent?: string | null;
  expiresAt: Date;
  authMethod: AuthMethod;
  persistent: boolean;
}

@Injectable()
export class SessionService {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /** Create a session, enforcing the device limit (setting, default 3) by evicting the oldest. */
  async createWithCap(input: CreateSessionInput): Promise<Session> {
    return this.tenantDb.runInTenant(async (manager) => {
      // SEC93 (L5): one sign-in per person at a time, so two at the same moment cannot both pass the device limit.
      await manager.query(`SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':' || $1))`, [input.userId]);
      const repo = manager.getRepository(Session);
      const now = new Date();

      const active = await repo.find({
        where: { userId: input.userId, revokedAt: IsNull() },
        order: { createdAt: 'ASC' },
      });
      const live = active.filter((s) => s.expiresAt > now);

      // Leave room for the new one → keep at most maxDevices-1 existing.
      const overflow = live.length - (sessionSettings().maxDevices - 1);
      for (let i = 0; i < overflow; i++) {
        live[i].revokedAt = now;
        live[i].revokedReason = 'evicted_oldest';
        await repo.save(live[i]);
      }

      const session = repo.create({
        ...(input.id ? { id: input.id } : {}),
        userId: input.userId,
        accessTokenJti: input.accessTokenJti,
        refreshTokenHash: input.refreshTokenHash,
        clientPlatform: input.clientPlatform,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent ?? null,
        expiresAt: input.expiresAt,
        authMethod: input.authMethod,
        persistent: input.persistent,
      });
      return repo.save(session);
    });
  }

  async findActiveByJti(jti: string): Promise<Session | null> {
    return this.tenantDb.withRepo(Session, (repo) =>
      repo.findOne({ where: { accessTokenJti: jti, revokedAt: IsNull() } }),
    );
  }

  /**
   * The active session for this access token together with the person's roles as they
   * are now, in one query. Roles in the token can be up to an hour old, so access is
   * decided on these instead (SEC46): a removed role stops working on the next request.
   */
  async findActiveWithRoles(jti: string): Promise<{ session: Session; roles: RoleName[] } | null> {
    return this.tenantDb.withRepo(Session, async (repo) => {
      const { entities, raw } = await repo
        .createQueryBuilder('s')
        .addSelect(
          (q) => q.select('COALESCE(array_agg(ur.role), ARRAY[]::varchar[])').from(UserRole, 'ur').where('ur.user_id = s.user_id'),
          'current_roles',
        )
        .where('s.access_token_jti = :jti AND s.revoked_at IS NULL', { jti })
        .getRawAndEntities();
      return entities[0] ? { session: entities[0], roles: (raw[0]?.current_roles ?? []) as RoleName[] } : null;
    });
  }

  async findActiveByRefreshHash(hash: string): Promise<Session | null> {
    return this.tenantDb.withRepo(Session, (repo) =>
      repo.findOne({ where: { refreshTokenHash: hash, revokedAt: IsNull() } }),
    );
  }

  /**
   * SEC58: the session behind an access token, in a named workspace (no request context needed),
   * and whether it is still live; a long-lived stream follows the session, not the token (renewals
   * change the token id).
   */
  async activeIdInSchema(schema: string, jti: string): Promise<string | null> {
    const row = await this.tenantDb.runInSchema(schema, (m) =>
      m.getRepository(Session).findOne({ where: { accessTokenJti: jti, revokedAt: IsNull() } }),
    );
    return row && row.expiresAt > new Date() ? row.id : null;
  }

  async isLiveInSchema(schema: string, id: string): Promise<boolean> {
    const row = await this.tenantDb.runInSchema(schema, (m) =>
      m.getRepository(Session).findOne({ where: { id, revokedAt: IsNull() } }),
    );
    return !!row && row.expiresAt > new Date();
  }

  /** Whether the person still holds one of these roles (SEC71: long-lived admin streams re-check it). */
  async hasRoleInSchema(schema: string, userId: string, roles: string[]): Promise<boolean> {
    const rows: unknown[] = await this.tenantDb.runInSchema(schema, (m) =>
      m.query(`SELECT 1 FROM user_roles WHERE user_id = $1 AND role = ANY($2) LIMIT 1`, [userId, roles]),
    );
    return rows.length > 0;
  }

  /** An active session by its id (SEC53: the session a tagged refresh token names). */
  async findActiveById(id: string): Promise<Session | null> {
    return this.tenantDb.withRepo(Session, (repo) => repo.findOne({ where: { id, revokedAt: IsNull() } }));
  }

  /** The active session whose refresh token was just replaced by this one (BP-1.4). */
  async findActiveByPreviousRefreshHash(hash: string): Promise<Session | null> {
    return this.tenantDb.withRepo(Session, (repo) =>
      repo.findOne({ where: { previousRefreshHash: hash, revokedAt: IsNull() } }),
    );
  }

  /** Swap in a new refresh token, remembering the old one for the short grace (BP-1.4). */
  async rotate(
    session: Session,
    newJti: string,
    newRefreshHash: string,
    newExpiresAt: Date,
  ): Promise<void> {
    const now = new Date();
    await this.tenantDb.withRepo(Session, (repo) =>
      repo.update(session.id, {
        accessTokenJti: newJti,
        refreshTokenHash: newRefreshHash,
        previousRefreshHash: session.refreshTokenHash,
        rotatedAt: now,
        expiresAt: newExpiresAt,
        lastActiveAt: now,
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
