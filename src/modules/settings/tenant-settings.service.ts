// src/modules/settings/tenant-settings.service.ts
import { Injectable } from '@nestjs/common';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';

/**
 * Tenant master settings (the tenant_settings singleton). Exposes only the
 * fields the admin UI actually edits — add columns here as they get a surface.
 */
@Injectable()
export class TenantSettingsService {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  async get() {
    return this.tenantDb.runInTenant(async (m) => {
      const row = (await m.query(
        `SELECT allow_lesson_delete_with_progress FROM tenant_settings LIMIT 1`,
      ))[0];
      return {
        allow_lesson_delete_with_progress: row?.allow_lesson_delete_with_progress === true,
      };
    });
  }

  async patch(body: Record<string, unknown>, actorId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      if (typeof body.allow_lesson_delete_with_progress === 'boolean') {
        await m.query(
          `UPDATE tenant_settings SET allow_lesson_delete_with_progress = $1, updated_at = now(), updated_by = $2`,
          [body.allow_lesson_delete_with_progress, actorId],
        );
      }
      const row = (await m.query(
        `SELECT allow_lesson_delete_with_progress FROM tenant_settings LIMIT 1`,
      ))[0];
      return {
        allow_lesson_delete_with_progress: row?.allow_lesson_delete_with_progress === true,
      };
    });
  }
}
