// src/modules/settings/tenant-settings.service.ts
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import sharp from 'sharp';
import { MAX_INPUT_PIXELS } from '../../common/image-optimise';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { BunnyStorageService } from '../../common/services/bunny-storage.service';
import { formatBytes } from '../../common/upload-limits';
import { UploadLimitsService } from '../workspace/upload-limits.service';
import { AuditService } from '../../common/services/audit.service';
import { cleanQuizSettings, QuizSettings, readQuizDefaults } from '../courses/quiz-settings';
import { cleanTimeZone, zoneOrDefault } from '../../common/time-zone';

/** Served through the admin-guarded endpoint so <img> tags work with the auth cookie. */
const LOGO_URL = '/api/v1/admin/tenant-settings/logo.png';

export interface SettingsDto {
  allow_lesson_delete_with_progress: boolean;
  logo_url: string | null;
  bunny_video_delete_after_days: number;
  require_admin_2fa: boolean;
  /** OP160 step 11: the settings every new quiz starts with. */
  quiz_defaults: QuizSettings;
  /** OP174: fixed unlock dates and unlock days open at 12:00 AM in this zone. */
  time_zone: string;
}
const LOCAL_ROOT = join(tmpdir(), 'elevity-certs', 'branding');

/**
 * Tenant master settings (the tenant_settings singleton). Exposes only the
 * fields the admin UI actually edits — add columns here as they get a surface.
 *
 * The branding logo follows the signature convention: `logo_storage_key` holds a
 * Bunny key when object storage is configured, else a local absolute path (dev).
 * SVG uploads are rasterised to PNG at upload time — the certificate renderer
 * (pdfkit) cannot draw SVG, and storing one format keeps every consumer simple.
 */
/** Retention bounds — mirrored by the tenant_settings CHECK constraint. */
const BUNNY_RETENTION_DEFAULT_DAYS = 30;
const BUNNY_RETENTION_MIN_DAYS = 1;
const BUNNY_RETENTION_MAX_DAYS = 3650;

@Injectable()
export class TenantSettingsService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly storage: BunnyStorageService,
    private readonly uploadLimits: UploadLimitsService,
    private readonly audit: AuditService,
  ) {}

  async get() {
    return this.tenantDb.runInTenant(async (m) => this.dto(m));
  }

  async patch(body: Record<string, unknown>, actorId: string) {
    return this.tenantDb.runInTenant(async (m) => {
      const before = await this.dto(m);
      if (typeof body.allow_lesson_delete_with_progress === 'boolean') {
        await m.query(
          `UPDATE tenant_settings SET allow_lesson_delete_with_progress = $1, updated_at = now(), updated_by = $2`,
          [body.allow_lesson_delete_with_progress, actorId],
        );
      }
      if (typeof body.require_admin_2fa === 'boolean') {
        await m.query(
          `UPDATE tenant_settings SET require_admin_2fa = $1, updated_at = now(), updated_by = $2`,
          [body.require_admin_2fa, actorId],
        );
      }
      if (body.bunny_video_delete_after_days !== undefined) {
        const days = Math.floor(Number(body.bunny_video_delete_after_days));
        // Bounded here as well as by the column CHECK, so a bad value returns a
        // readable 400 instead of a Postgres constraint violation.
        if (!Number.isFinite(days) || days < BUNNY_RETENTION_MIN_DAYS || days > BUNNY_RETENTION_MAX_DAYS) {
          throw new BadRequestException({
            error: {
              code: 'invalid_retention_days',
              message: `Keep files of deleted content for must be between ${BUNNY_RETENTION_MIN_DAYS} and ${BUNNY_RETENTION_MAX_DAYS} days.`,
            },
          });
        }
        await m.query(
          `UPDATE tenant_settings SET bunny_video_delete_after_days = $1, updated_at = now(), updated_by = $2`,
          [days, actorId],
        );
      }
      if (body.quiz_defaults && typeof body.quiz_defaults === 'object') {
        // Only the fields sent change; the rest stay as saved.
        const next = { ...before.quiz_defaults, ...cleanQuizSettings(body.quiz_defaults as Record<string, unknown>) };
        await m.query(
          `UPDATE tenant_settings SET quiz_defaults = $1::jsonb, updated_at = now(), updated_by = $2`,
          [JSON.stringify(next), actorId],
        );
      }
      if (body.time_zone !== undefined) {
        const tz = cleanTimeZone(body.time_zone);
        if (!tz) throw badZone();
        await m.query(
          `UPDATE tenant_settings SET timezone_display = $1, timezone_set_at = now(), updated_at = now(), updated_by = $2`,
          [tz, actorId],
        );
      }
      const after = await this.dto(m);
      await this.logChanges(m, before, after);
      return after;
    });
  }

  /**
   * OP174 (batch 7 answer a): the first workspace admin's browser zone, saved once. Does nothing
   * when the zone was already set (an earlier admin sign-in, or a save in General settings).
   */
  async fillBrowserTimeZone(zone: unknown, actorId: string): Promise<{ time_zone: string; filled: boolean }> {
    const tz = cleanTimeZone(zone);
    if (!tz) throw badZone();
    return this.tenantDb.runInTenant(async (m) => {
      const before = await this.dto(m);
      const rows = (await m.query(
        `UPDATE tenant_settings SET timezone_display = $1, timezone_set_at = now(), updated_at = now(), updated_by = $2
          WHERE timezone_set_at IS NULL RETURNING id`,
        [tz, actorId],
      )) as unknown[];
      // pg returns [rows, count] for UPDATE ... RETURNING through TypeORM's query().
      const filled = Array.isArray(rows[0]) ? (rows[0] as unknown[]).length > 0 : rows.length > 0;
      const after = await this.dto(m);
      if (filled) await this.logChanges(m, before, after);
      return { time_zone: after.time_zone, filled };
    });
  }

  /** OP71: one "Changes" row per save, with only the settings that really changed. */
  private async logChanges(m: EntityManager, before: SettingsDto, after: SettingsDto): Promise<void> {
    // OP160 step 11: each Quiz default is its own line ("quiz_defaults.max_attempts"), so the Audit log
    // shows "Quiz defaults max attempts: 3" rather than the whole set as JSON.
    const flat = (d: SettingsDto): Record<string, unknown> => {
      const { quiz_defaults: qd, logo_url: _logo, ...rest } = d;
      return { ...rest, ...Object.fromEntries(Object.entries(qd).map(([k, v]) => [`quiz_defaults.${k}`, v])) };
    };
    const b = flat(before);
    const a = flat(after);
    const keys = Object.keys(a).filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]));
    if (!keys.length) return;
    await this.audit.logWith(m, {
      action: 'settings.updated',
      category: 'tenant_config',
      entityType: 'tenant_settings',
      entityLabel: 'Workspace settings',
      before: Object.fromEntries(keys.map((k) => [k, b[k]])),
      after: Object.fromEntries(keys.map((k) => [k, a[k]])),
    });
  }

  // ---- branding logo ---------------------------------------------------------

  async uploadLogo(
    file: { buffer: Buffer; mimetype: string; size: number } | undefined,
    actorId: string,
  ) {
    const maxBytes = await this.uploadLimits.bytes('tenantLogo'); // LF83
    return this.tenantDb.runInTenant(async (m) => {
      if (!file) throw badLogo('No file uploaded.');
      if (file.size > maxBytes) throw badLogo(`The logo must be under ${formatBytes(maxBytes)}.`);
      const isSvg = file.mimetype === 'image/svg+xml';
      if (!isSvg && file.mimetype !== 'image/png') throw badLogo('The logo must be a PNG or SVG file.');

      // Normalise to PNG (pdfkit can't draw SVG) and bound the size — certificates
      // render it at ~140px wide, so 512px is plenty and keeps reads cheap.
      let png: Buffer;
      try {
        // SEC73: a pixel limit (an SVG at 300 dpi can ask for a huge picture).
        png = await sharp(file.buffer, { limitInputPixels: MAX_INPUT_PIXELS, ...(isSvg ? { density: 300 } : {}) })
          .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
          .png()
          .toBuffer();
      } catch {
        throw badLogo('The image could not be read.');
      }

      const schema = (await m.query(`SELECT current_schema() s`))[0].s as string;
      const key = await this.write(schema, png);
      await m.query(
        `UPDATE tenant_settings SET logo_storage_key = $1, updated_at = now(), updated_by = $2`,
        [key, actorId],
      );
      await this.audit.logWith(m, { action: 'branding.logo_uploaded', category: 'branding', entityType: 'tenant_settings', entityLabel: 'Workspace logo' });
      return { logo_url: LOGO_URL, uploaded_at: new Date().toISOString() };
    });
  }

  async removeLogo(actorId: string): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      const key = (await m.query(`SELECT logo_storage_key k FROM tenant_settings LIMIT 1`))[0]?.k as
        | string
        | null;
      await m.query(
        `UPDATE tenant_settings SET logo_storage_key = NULL, updated_at = now(), updated_by = $1`,
        [actorId],
      );
      if (key) await this.audit.logWith(m, { action: 'branding.logo_removed', category: 'branding', entityType: 'tenant_settings', entityLabel: 'Workspace logo' });
      if (!key) return;
      if (key.startsWith('/')) {
        try { await fs.unlink(key); } catch { /* best-effort */ }
      } else {
        await this.storage.remove(key);
      }
    });
  }

  /** Logo bytes for the admin <img> (and anything else that wants them). */
  async logoImage(): Promise<Buffer> {
    return this.tenantDb.runInTenant(async (m) => {
      const key = await this.logoKey(m);
      const buf = key ? await this.readKey(key) : null;
      if (!buf) throw new NotFoundException({ error: { code: 'logo_not_found', message: 'No logo set.' } });
      return buf;
    });
  }

  /** Storage key of the tenant logo, for the certificate renderers. */
  async currentLogoKey(): Promise<string | null> {
    return this.tenantDb.runInTenant(async (m) => this.logoKey(m));
  }

  // ---- internals ---------------------------------------------------------------

  private async logoKey(m: { query: (q: string) => Promise<{ k: string | null }[]> }): Promise<string | null> {
    return (await m.query(`SELECT logo_storage_key k FROM tenant_settings LIMIT 1`))[0]?.k ?? null;
  }

  private async dto(m: { query: (q: string) => Promise<Record<string, unknown>[]> }): Promise<SettingsDto> {
    const row = (await m.query(
      `SELECT allow_lesson_delete_with_progress, logo_storage_key,
              bunny_video_delete_after_days, require_admin_2fa, quiz_defaults, timezone_display
         FROM tenant_settings LIMIT 1`,
    ))[0];
    return {
      allow_lesson_delete_with_progress: row?.allow_lesson_delete_with_progress === true,
      logo_url: row?.logo_storage_key ? LOGO_URL : null,
      bunny_video_delete_after_days:
        Number(row?.bunny_video_delete_after_days) || BUNNY_RETENTION_DEFAULT_DAYS,
      require_admin_2fa: row?.require_admin_2fa === true,
      quiz_defaults: readQuizDefaults(row?.quiz_defaults),
      time_zone: zoneOrDefault(row?.timezone_display as string | null | undefined),
    };
  }

  private async write(schema: string, png: Buffer): Promise<string> {
    if (this.storage.configured) {
      const key = `branding/${schema}/logo.png`;
      await this.storage.upload(key, png, 'image/png');
      return key;
    }
    await fs.mkdir(LOCAL_ROOT, { recursive: true });
    const p = join(LOCAL_ROOT, `${schema}-logo.png`);
    await fs.writeFile(p, png);
    return p;
  }

  private async readKey(key: string): Promise<Buffer | null> {
    if (key.startsWith('/')) {
      try { return await fs.readFile(key); } catch { return null; }
    }
    try {
      const res = await this.storage.fetchObject(key);
      return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    } catch {
      return null;
    }
  }
}

function badZone() {
  return new BadRequestException({ error: { code: 'invalid_time_zone', message: 'Choose a time zone from the list.' } });
}

function badLogo(message: string) {
  return new BadRequestException({ error: { code: 'invalid_logo', message } });
}
