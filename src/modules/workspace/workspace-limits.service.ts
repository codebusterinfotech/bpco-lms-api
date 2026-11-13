// src/modules/workspace/workspace-limits.service.ts
import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { getContext } from '../../common/context/async-context';
import { MailService } from '../../common/services/mail.service';
import { limitWarningMail } from '../../common/services/mail-templates';
import { billingUrl } from '../../common/workspace-status';
import { IdentityService } from '../../database/identity/identity.service';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Tenant } from '../../entities/public/tenant.entity';
import { WORKSPACE_STORAGE_SQL } from '../courses/services/course-storage';

const GB = 1024 ** 3;
const WARN_AT = 0.9;
/** Statuses that hold a place in the user limit (BP-1.8, Q1 a): deactivated don't. */
const COUNTED_STATUSES = `('active','pending_invite','locked')`;
/** Users holding a place in the limit (one rule for limits and the LF49 dashboard). Returns column `n`. */
export const USERS_HOLDING_A_PLACE_SQL = `SELECT count(*)::int AS n FROM users WHERE deleted_at IS NULL AND status IN ${COUNTED_STATUSES}`;

export interface WorkspaceUsage {
  users: { used: number; max: number | null };
  storage: { usedBytes: number; maxBytes: number | null };
}

/**
 * Limits and feature flags per workspace (BP-1.8, DEC-6, DEC-7, GL-12).
 * Limits live on public.tenants (max_users, storage_gb, features); empty =
 * no limit, a missing flag = on.
 */
@Injectable()
export class WorkspaceLimitsService {
  private readonly logger = new Logger(WorkspaceLimitsService.name);

  constructor(
    @InjectRepository(Tenant, 'default') private readonly tenants: Repository<Tenant>,
    private readonly tenantDb: TenantDataSourceService,
    private readonly identities: IdentityService,
    private readonly mail: MailService,
  ) {}

  private async tenant(): Promise<Tenant> {
    return (await this.tenants.findOne({ where: { id: getContext().tenantId! } }))!;
  }

  /** Users holding a place: active, invited (not yet accepted) and locked. */
  async usersUsed(m?: EntityManager): Promise<number> {
    const sql = USERS_HOLDING_A_PLACE_SQL;
    const [row] = m ? await m.query(sql) : await this.tenantDb.runInTenant((mm) => mm.query(sql));
    return Number(row.n);
  }

  /** Workspace storage in bytes: everything stored for courses that are not deleted (LF22, course-storage.ts). */
  async storageUsed(m?: EntityManager): Promise<number> {
    const sql = WORKSPACE_STORAGE_SQL;
    const [row] = m ? await m.query(sql) : await this.tenantDb.runInTenant((mm) => mm.query(sql));
    return Number(row.b);
  }

  async usage(): Promise<WorkspaceUsage> {
    const t = await this.tenant();
    return {
      users: { used: await this.usersUsed(), max: t.maxUsers ?? null },
      storage: { usedBytes: await this.storageUsed(), maxBytes: t.storageGb ? t.storageGb * GB : null },
    };
  }

  /** Room for `count` more people? (inside the caller's transaction when given) */
  async roomForUsers(count = 1, m?: EntityManager): Promise<boolean> {
    const max = (await this.tenant()).maxUsers;
    if (!max) return true;
    return (await this.usersUsed(m)) + count <= max;
  }

  async assertRoomForUsers(count = 1, m?: EntityManager): Promise<void> {
    if (await this.roomForUsers(count, m)) return;
    throw new ConflictException({ code: 'USER_LIMIT_REACHED', message: await this.userLimitMessage() });
  }

  async userLimitMessage(): Promise<string> {
    const max = (await this.tenant()).maxUsers;
    return `Your plan allows ${max} ${max === 1 ? 'user' : 'users'}. Upgrade your plan, or deactivate someone you no longer need.`;
  }

  /** Refuses an upload that would go over the storage limit, before it is saved. */
  async assertRoomForBytes(bytes: number): Promise<void> {
    const gb = (await this.tenant()).storageGb;
    if (!gb) return;
    const used = await this.storageUsed();
    if (used + Math.max(0, bytes) <= gb * GB) return;
    const usedGb = Math.round((used / GB) * 10) / 10;
    throw new ConflictException({
      code: 'STORAGE_FULL',
      message: `Storage is full: ${usedGb} GB of ${gb} GB used. Upgrade your plan or delete old content.`,
      details: { usedBytes: used, maxBytes: gb * GB },
    });
  }

  /** A feature is on unless the workspace's flags turn it off (DEC-6). */
  async featureOn(name: string): Promise<boolean> {
    return ((await this.tenant()).features ?? {})[name] !== false;
  }

  /**
   * 90% warning (DEC-16): email the workspace admins once when users or storage
   * first reach 90%; reset when usage drops below, so it can warn again.
   * Best-effort: never fails the caller.
   */
  async checkWarning(kind: 'users' | 'storage'): Promise<void> {
    try {
      const t = await this.tenant();
      const max = kind === 'users' ? t.maxUsers : t.storageGb ? t.storageGb * GB : null;
      if (!max) return;
      const used = kind === 'users' ? await this.usersUsed() : await this.storageUsed();
      const col = kind === 'users' ? 'users_warned_at' : 'storage_warned_at';
      const warnedAt = kind === 'users' ? t.usersWarnedAt : t.storageWarnedAt;
      if (used < max * WARN_AT) {
        if (warnedAt) await this.tenants.query(`UPDATE public.tenants SET ${col} = NULL WHERE id = $1`, [t.id]);
        return;
      }
      if (warnedAt) return;
      await this.tenants.query(`UPDATE public.tenants SET ${col} = now() WHERE id = $1`, [t.id]);
      const emails = await this.identities.workspaceAdminEmails(t.schemaName, '00000000-0000-0000-0000-000000000000');
      const text =
        kind === 'users'
          ? `${used} of ${max} users`
          : `${Math.round((used / GB) * 10) / 10} GB of ${t.storageGb} GB storage`;
      for (const to of emails) await this.mail.send({ to, ...limitWarningMail(t.name, text, billingUrl()) });
    } catch (err) {
      this.logger.warn(`limit warning check failed: ${(err as Error).message}`);
    }
  }
}
