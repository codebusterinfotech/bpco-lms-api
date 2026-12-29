// src/modules/internal/internal-workspaces.service.ts
//
// Workspace actions for the marketing API (BP-2.2, DEC-12, DEC-13, DEC-14,
// DEC-16). The LMS only does what it is told: dates and schedules (trial end,
// grace, 30-day retention) stay with marketing (DEC-8).
import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { checkWorkspaceName, NameCheck } from '../../common/workspace-names';
import { RedisService } from '../../common/services/redis.service';
import { tenantUrl, workspaceUrlFromCentral } from '../../common/tenant-url';
import { emailHash, normalizeEmail } from '../../common/crypto/email-crypto';
import { TenantProvisioningService } from '../../database/provisioning/tenant-provisioning.service';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { EXCHANGE_KEY_PREFIX, EXCHANGE_TTL_SEC } from '../auth/auth.constants';
import { WorkspaceControlService, WorkspaceLimits } from '../workspace/workspace-control.service';
import { WorkspaceLimitsService } from '../workspace/workspace-limits.service';
import { AuditService } from '../../common/services/audit.service';
import { displayName } from '../../common/brand';

const GB = 1024 ** 3;

export interface CreateWorkspaceInput {
  orderId: string;
  name: string;
  displayName: string;
  kind: 'trial' | 'paid';
  admin: { email: string; name: string; passwordHash?: string };
  limits: WorkspaceLimits;
  /** Trial end (required for a trial; ignored for paid, marketing sends status changes). */
  trialEndsAt?: string;
}

export interface WorkspaceSummary {
  workspaceId: string;
  subdomain: string;
  status: string;
  adminUrl: string;
  /** SEC95: the owner's LMS login (identity) id; the portal stores it and matches the Billing jump on it. */
  ownerIdentityId: string | null;
}

/** Days a deleted workspace is kept before its data and files are dropped (Q1 a, setting). */
export function deletedPurgeDays(): number {
  const n = Number(process.env.DELETED_PURGE_DAYS);
  return Number.isFinite(n) && n >= 0 ? n : 7;
}

type TenantRow = {
  id: string;
  subdomain: string;
  schema_name: string;
  status: string;
  order_id: string | null;
  max_users: number | null;
  storage_gb: number | null;
  features: Record<string, boolean> | null;
  deleted_at: Date | null;
  purge_after: Date | null;
};

@Injectable()
export class InternalWorkspacesService {
  private readonly logger = new Logger(InternalWorkspacesService.name);

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly provisioning: TenantProvisioningService,
    private readonly control: WorkspaceControlService,
    private readonly limits: WorkspaceLimitsService,
    private readonly redis: RedisService,
    private readonly changes: AuditService,
  ) {}

  /** OP71 (DEC-186): our side's action on the customer's workspace, in their own "Changes" tab. */
  private async logForCustomer(schema: string, action: string, details?: Record<string, unknown>): Promise<void> {
    await this.changes.logInSchema(schema, {
      action,
      category: 'org',
      entityType: 'workspace',
      entityLabel: 'Workspace',
      actorLabel: displayName(),
      actorRole: 'elevityhub',
      details,
    });
  }

  checkName(name: string): Promise<NameCheck> {
    return this.tenantDb.runInSchema('public', (m) => checkWorkspaceName(m, name));
  }

  /**
   * Idempotent on orderId (DEC-12 rule 6): the same order again returns the
   * same workspace (created: false); the same order with another name is a
   * conflict. Two calls racing on one order end with one workspace.
   */
  async create(input: CreateWorkspaceInput, by: string): Promise<WorkspaceSummary & { created: boolean }> {
    const name = input.name.trim().toLowerCase();
    const existing = await this.findByOrder(input.orderId);
    if (existing) return { ...(await this.sameOrder(existing, name)), created: false };

    try {
      const tenant = await this.provisioning.provision({
        subdomain: name,
        name: input.displayName,
        kind: 'paid',
        orderId: input.orderId,
        status: input.kind === 'trial' ? 'trial' : 'active',
        trialEndsAt: input.kind === 'trial' && input.trialEndsAt ? new Date(input.trialEndsAt) : null,
        limits: input.limits,
        firstAdminEmail: input.admin.email,
        firstAdminName: input.admin.name,
        // Same password as the portal account (DEC-11 rule 3); kept off an existing login (DEC-23).
        firstAdminPasswordHash: input.admin.passwordHash ?? null,
      });
      await this.audit('tenant.created', tenant.id, { orderId: input.orderId, kind: input.kind, limits: input.limits, by });
      await this.logForCustomer(tenant.schemaName, 'workspace.created', { plan: input.kind });
      return { ...(await this.summary(tenant.id, tenant.subdomain, tenant.status, tenant.schemaName)), created: true };
    } catch (err) {
      // Lost a race on the same order id: the other call's workspace is the answer.
      if ((err as { code?: string }).code === '23505') {
        const winner = await this.findByOrder(input.orderId);
        if (winner) return { ...(await this.sameOrder(winner, name)), created: false };
      }
      throw err;
    }
  }

  setStatus(id: string, status: Parameters<WorkspaceControlService['setStatus']>[1], reason: string | undefined, endsAt: string | undefined, by: string) {
    return this.control.setStatus(id, status, { reason, endsAt, by });
  }

  setLimits(id: string, limits: Partial<WorkspaceLimits>, by: string) {
    return this.control.setLimits(id, limits, by);
  }

  /**
   * Delete (Q1 a): blocked at once (no sign-in, the name stays taken), data and
   * files dropped by the nightly purge after DELETED_PURGE_DAYS. Calling again
   * is fine and changes nothing.
   */
  async remove(id: string, by: string): Promise<{ id: string; status: 'deleted'; purgeAfter: Date }> {
    const t = await this.findById(id);
    if (!t) throw this.notFound();
    if (t.deleted_at && t.purge_after) return { id, status: 'deleted', purgeAfter: t.purge_after };
    const purgeAfter = new Date(Date.now() + deletedPurgeDays() * 86_400_000);
    await this.tenantDb.runInSchema('public', async (m) => {
      await m.query(
        `UPDATE public.tenants SET status = 'deleted', deleted_at = now(), purge_after = $2, updated_at = now() WHERE id = $1`,
        [id, purgeAfter],
      );
      await m.query(
        `INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, target_tenant_id, details)
         VALUES ('tenant.deleted', 'tenant', $1, $1, $2)`,
        [id, JSON.stringify({ from: t.status, purgeAfter, by })],
      );
    });
    // Seen by our super admin view until the purge removes the workspace's data.
    await this.logForCustomer(t.schema_name, 'workspace.deleted', { data_removed_after: purgeAfter.toISOString() });
    return { id, status: 'deleted', purgeAfter };
  }

  /** Users (active + invited, the limit's own count) and storage, with the limits. */
  async usage(id: string) {
    const t = await this.liveTenant(id);
    const { users, bytes } = await this.tenantDb.runInSchema(t.schema_name, async (m) => ({
      users: await this.limits.usersUsed(m),
      bytes: await this.limits.storageUsed(m),
    }));
    return {
      workspaceId: t.id,
      status: t.status,
      users: { used: users, max: t.max_users },
      storage: { usedBytes: bytes, maxBytes: t.storage_gb ? t.storage_gb * GB : null },
      features: t.features ?? {},
    };
  }

  /**
   * One-time sign-in link (DEC-12 rule 4): the same 30 s single-use token the
   * central sign-in uses, redeemed by /auth/callback in the workspace, which
   * sends an admin on to /admin. Default person: the first workspace admin;
   * an email must belong to an active admin of this workspace.
   */
  async loginToken(id: string, email?: string): Promise<{ url: string; expiresInSec: number }> {
    const t = await this.liveTenant(id);
    if (t.status === 'suspended') {
      throw new ConflictException({ code: 'TENANT_SUSPENDED', message: 'This workspace is suspended.' });
    }
    const params: unknown[] = [];
    let where = '';
    if (email) {
      params.push(emailHash(normalizeEmail(email)));
      where = `AND u.email_hash = $1`;
    }
    const [admin] = await this.tenantDb.runInSchema(t.schema_name, (m) =>
      m.query(
        `SELECT u.id, i.email_unproven FROM users u
           JOIN user_roles r ON r.user_id = u.id AND r.role = 'tenant_admin'
           LEFT JOIN public.identities i ON i.id = u.identity_id
          WHERE u.deleted_at IS NULL AND u.status = 'active' ${where}
          ORDER BY u.created_at ASC LIMIT 1`,
        params,
      ),
    );
    if (!admin) {
      throw new NotFoundException({ code: 'ADMIN_NOT_FOUND', message: 'No active admin with this email in the workspace.' });
    }
    // SEC83: never sign the portal owner in to a login whose email a workspace admin set: it may be a
    // co-admin who took the owner's address. The portal then asks them to sign in with their password.
    if (admin.email_unproven) {
      throw new ConflictException({ code: 'ADMIN_EMAIL_UNPROVEN', message: 'This admin login has an email that is not proven yet.' });
    }
    const token = randomBytes(48).toString('hex');
    await this.redis.setEx(EXCHANGE_KEY_PREFIX + token, JSON.stringify({ userId: admin.id, tenantId: t.id, keep: true, via: 'portal' }), EXCHANGE_TTL_SEC);
    // Same form as the common sign-in address (scheme and port kept): on live it is
    // https://<name>.elevityhub.com as before; locally (CENTRAL_APP_URL with http and a port)
    // the portal's "Open workspace" link now works without editing the address.
    return { url: workspaceUrlFromCentral(t.subdomain, `/auth/callback?exchange=${token}`), expiresInSec: EXCHANGE_TTL_SEC };
  }

  // ---- helpers ---------------------------------------------------------------

  private sameOrder(t: TenantRow, name: string): Promise<WorkspaceSummary> {
    if (t.subdomain !== name) {
      throw new ConflictException({
        code: 'ORDER_ID_REUSED',
        message: 'This order already created a workspace with another name.',
        details: { workspaceId: t.id, subdomain: t.subdomain },
      });
    }
    return this.summary(t.id, t.subdomain, t.status, t.schema_name);
  }

  private async summary(id: string, subdomain: string, status: string, schema: string): Promise<WorkspaceSummary> {
    // The owner is the workspace's first admin, made by provisioning from the portal account's email.
    const [owner]: Array<{ identity_id: string | null }> = await this.tenantDb.runInSchema(schema, (m) =>
      m.query(
        `SELECT u.identity_id FROM users u
           JOIN user_roles r ON r.user_id = u.id AND r.role = 'tenant_admin'
          ORDER BY u.created_at ASC LIMIT 1`,
      ),
    );
    return { workspaceId: id, subdomain, status, adminUrl: tenantUrl(subdomain, '/admin'), ownerIdentityId: owner?.identity_id ?? null };
  }

  private async findByOrder(orderId: string): Promise<TenantRow | null> {
    const [row] = await this.tenantDb.runInSchema('public', (m) =>
      m.query(`SELECT * FROM public.tenants WHERE order_id = $1`, [orderId]),
    );
    return row ?? null;
  }

  /**
   * The schema of a workspace, deleted ones included until the purge removes their data
   * (the super admin can still read their audit log then, OP71).
   */
  async schemaOf(id: string): Promise<string> {
    const t = await this.findById(id);
    if (!t) throw this.notFound();
    const [exists] = await this.tenantDb.runInSchema('public', (m) =>
      m.query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = $1`, [t.schema_name]),
    );
    if (!exists) throw this.notFound();
    return t.schema_name;
  }

  private async findById(id: string): Promise<TenantRow | null> {
    const [row] = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT * FROM public.tenants WHERE id = $1`, [id]));
    return row ?? null;
  }

  /** A workspace that is not deleted. */
  private async liveTenant(id: string): Promise<TenantRow> {
    const t = await this.findById(id);
    if (!t || t.deleted_at || t.status === 'deleted') throw this.notFound();
    return t;
  }

  private notFound() {
    return new NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'Workspace not found.' });
  }

  private async audit(action: string, tenantId: string, details: object): Promise<void> {
    await this.tenantDb.runInSchema('public', (m) =>
      m.query(
        `INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, target_tenant_id, details)
         VALUES ($1, 'tenant', $2, $2, $3)`,
        [action, tenantId, JSON.stringify(details)],
      ),
    );
  }
}
