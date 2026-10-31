// src/database/provisioning/tenant-provisioning.service.ts
import { checkWorkspaceName, schemaNameFor } from '../../common/workspace-names';
import { Injectable, Logger, ConflictException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { Tenant, TenantKind } from '../../entities/public/tenant.entity';
import {
  emailHash,
  encryptEmail,
  maskEmail,
  normalizeEmail,
} from '../../common/crypto/email-crypto';
import { applyTenantMigrations, CERTIFICATE_PREFIX_SQL } from '../tenant-migrations';
import { IdentityService } from '../identity/identity.service';

export interface ProvisionTenantInput {
  subdomain: string;
  name: string;
  kind: TenantKind;
  planId?: string | null;
  authMode?: 'password_only' | 'google_only' | 'both';
  firstAdminEmail: string;
  firstAdminName: string;
  firstAdminPasswordHash?: string | null;
  expiresAt?: Date | null;
  /** BP-2.2: marketing order behind this workspace (unique, for idempotent creates). */
  orderId?: string | null;
  /** BP-2.2: 'trial' (with trialEndsAt) or 'active' (default). */
  status?: 'trial' | 'active';
  trialEndsAt?: Date | null;
  /** BP-2.2 (Q2 a): limits sent by marketing; when given they win over the plan. null = no limit. */
  limits?: { maxUsers: number | null; storageGb: number | null; features: Record<string, boolean> };
}

/**
 * Creates a new tenant end-to-end (docs/01-backend-setup.md §5): the
 * public.tenants row, the dedicated schema, the tenant DDL, baseline settings,
 * the first Tenant Admin, and the public.user_directory mirror — all in one
 * transaction (CREATE SCHEMA is transactional in Postgres).
 */
@Injectable()
export class TenantProvisioningService {
  private readonly logger = new Logger(TenantProvisioningService.name);

  constructor(
    @InjectDataSource('default') private readonly ds: DataSource,
    private readonly identities: IdentityService,
  ) {}

  /** Postgres schema name for a subdomain (hyphens → underscores, unquoted-safe). */
  static schemaNameFor(subdomain: string): string {
    return schemaNameFor(subdomain);
  }

  async provision(input: ProvisionTenantInput): Promise<Tenant> {
    const subdomain = input.subdomain.toLowerCase();
    const schemaName = TenantProvisioningService.schemaNameFor(subdomain);

    return this.ds.transaction(async (manager) => {
      // 0. Name rules owned by the LMS (BP-1.9, DEC-14): format, reserved, taken.
      const check = await checkWorkspaceName(manager, subdomain);
      if (!check.ok) {
        throw new ConflictException({ code: `NAME_${check.code}`, message: check.message, details: { name: check.name } });
      }

      // 1. public.tenants row
      const tenant = manager.create(Tenant, {
        name: input.name,
        subdomain,
        schemaName,
        kind: input.kind,
        status: input.status ?? 'active',
        trialEndsAt: input.status === 'trial' ? input.trialEndsAt ?? null : null,
        orderId: input.orderId ?? null,
        planId: input.planId ?? null,
        authMode: input.authMode ?? 'both',
        expiresAt: input.expiresAt ?? null,
        deletesAt:
          input.kind === 'sandbox' && input.expiresAt
            ? new Date(input.expiresAt.getTime() + 24 * 60 * 60 * 1000)
            : null,
      });
      await manager.save(tenant);
      // BP-1.8: limits start from the plan (0 = unlimited in plans); BP-2.2 may set them directly.
      if (tenant.planId) {
        await manager.query(
          `UPDATE public.tenants t SET max_users = NULLIF(p.max_users, 0), storage_gb = NULLIF(p.storage_gb, 0)
             FROM public.plans p WHERE p.id = $2 AND t.id = $1`,
          [tenant.id, tenant.planId],
        );
      }
      if (input.limits) {
        await manager.query(
          `UPDATE public.tenants SET max_users = $2, storage_gb = $3, features = $4 WHERE id = $1`,
          [tenant.id, input.limits.maxUsers, input.limits.storageGb, JSON.stringify(input.limits.features ?? {})],
        );
      }

      // 2. CREATE SCHEMA
      await manager.query(`CREATE SCHEMA "${schemaName}"`);

      // 3. Tenant DDL (Part 2 + Part 3 template; tenant_template → schemaName)
      const ddlPath = path.join(
        process.cwd(),
        'sql',
        'tenant-schema-template.sql',
      );
      const ddl = fs
        .readFileSync(ddlPath, 'utf-8')
        .replace(/tenant_template/g, schemaName);
      await manager.query(ddl);

      // 3b. Every later additive change (tenant-migrations.ts), so a new tenant
      // has the complete current schema now instead of after the next deploy's
      // migrate-tenants run. Same transaction: all or nothing.
      await applyTenantMigrations(manager, schemaName);

      // 3c. Certificate ID prefix (same rule as the m6-public-certificates backfill).
      await manager.query(
        `UPDATE public.tenants SET certificate_prefix = ${CERTIFICATE_PREFIX_SQL} WHERE id = $1`,
        [tenant.id],
      );

      // From here, run unqualified DML against the tenant schema. SET LOCAL is
      // transaction-scoped and resets when the tx ends.
      await manager.query(
        `SET LOCAL search_path TO "${schemaName}", public`,
      );

      // 4. tenant_settings singleton
      await manager.query(
        `INSERT INTO tenant_settings (auth_mode, registered_name) VALUES ($1, $2)`,
        [input.authMode ?? 'both', input.name],
      );

      // 5. onboarding steps
      const steps = [
        'upload_logo',
        'set_color',
        'config_auth',
        'create_dept',
        'invite_users',
        'build_course',
        'first_enrol',
      ];
      for (const stepKey of steps) {
        await manager.query(
          `INSERT INTO tenant_onboarding (step_key) VALUES ($1)`,
          [stepKey],
        );
      }

      // 6. default notification settings from the public catalog
      await manager.query(`
        INSERT INTO tenant_notification_settings (event_key, in_app_enabled, email_enabled)
        SELECT
          event_key,
          ('in_app' = ANY(SELECT jsonb_array_elements_text(default_channels)))::boolean,
          ('email'  = ANY(SELECT jsonb_array_elements_text(default_channels)))::boolean
        FROM public.notification_event_types
      `);

      // 7. first Tenant Admin. The login belongs to the person (DEC-23): reuse
      //    their identity if the email already uses ElevityHub (its password is
      //    never overwritten), else create it with the given password hash.
      const adminEmail = normalizeEmail(input.firstAdminEmail);
      const found = await this.identities.findOrCreate(
        manager,
        adminEmail,
        input.firstAdminPasswordHash ?? null,
      );
      const identity = found.created ? found.identity : await this.identities.clearUnprovenLogin(manager, found.identity);
      // A login cleared just above takes this workspace's password (the portal proved the email).
      if (!found.created && !identity.passwordHash && input.firstAdminPasswordHash) {
        await this.identities.setPasswordInTransaction(manager, identity.id, input.firstAdminPasswordHash);
      }
      const userRows: Array<{ id: string }> = await manager.query(
        `INSERT INTO users (email_hash, email_enc, name, status, identity_id)
         VALUES ($1, $2, $3, 'active', $4) RETURNING id`,
        [emailHash(adminEmail), encryptEmail(adminEmail), input.firstAdminName, identity.id],
      );
      const firstAdminUserId = userRows[0].id;

      // 8. roles: tenant_admin + learner (§7.3 layering)
      await manager.query(
        `INSERT INTO user_roles (user_id, role) VALUES ($1, 'tenant_admin'), ($1, 'learner')`,
        [firstAdminUserId],
      );

      // 9. mirror to public.user_directory (Pattern 2)
      await manager.query(
        `INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
         VALUES ($1, $2, $3, $4, 'active', $5)`,
        [emailHash(adminEmail), encryptEmail(adminEmail), tenant.id, firstAdminUserId, identity.id],
      );

      this.logger.log(
        `Provisioned tenant '${subdomain}' (schema ${schemaName}, admin ${maskEmail(adminEmail)})`,
      );
      return tenant;
    });
  }
}
