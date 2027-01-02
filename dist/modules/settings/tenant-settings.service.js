"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TenantSettingsService = void 0;
const common_1 = require("@nestjs/common");
const fs_1 = require("fs");
const path_1 = require("path");
const os_1 = require("os");
const sharp_1 = __importDefault(require("sharp"));
const image_optimise_1 = require("../../common/image-optimise");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const bunny_storage_service_1 = require("../../common/services/bunny-storage.service");
const upload_limits_1 = require("../../common/upload-limits");
const upload_limits_service_1 = require("../workspace/upload-limits.service");
const audit_service_1 = require("../../common/services/audit.service");
const quiz_settings_1 = require("../courses/quiz-settings");
const time_zone_1 = require("../../common/time-zone");
const LOGO_URL = '/api/v1/admin/tenant-settings/logo.png';
const LOCAL_ROOT = (0, path_1.join)((0, os_1.tmpdir)(), 'elevity-certs', 'branding');
const BUNNY_RETENTION_DEFAULT_DAYS = 30;
const BUNNY_RETENTION_MIN_DAYS = 1;
const BUNNY_RETENTION_MAX_DAYS = 3650;
let TenantSettingsService = class TenantSettingsService {
    tenantDb;
    storage;
    uploadLimits;
    audit;
    constructor(tenantDb, storage, uploadLimits, audit) {
        this.tenantDb = tenantDb;
        this.storage = storage;
        this.uploadLimits = uploadLimits;
        this.audit = audit;
    }
    async get() {
        return this.tenantDb.runInTenant(async (m) => this.dto(m));
    }
    async patch(body, actorId) {
        return this.tenantDb.runInTenant(async (m) => {
            const before = await this.dto(m);
            if (typeof body.allow_lesson_delete_with_progress === 'boolean') {
                await m.query(`UPDATE tenant_settings SET allow_lesson_delete_with_progress = $1, updated_at = now(), updated_by = $2`, [body.allow_lesson_delete_with_progress, actorId]);
            }
            if (typeof body.require_admin_2fa === 'boolean') {
                await m.query(`UPDATE tenant_settings SET require_admin_2fa = $1, updated_at = now(), updated_by = $2`, [body.require_admin_2fa, actorId]);
            }
            if (body.bunny_video_delete_after_days !== undefined) {
                const days = Math.floor(Number(body.bunny_video_delete_after_days));
                if (!Number.isFinite(days) || days < BUNNY_RETENTION_MIN_DAYS || days > BUNNY_RETENTION_MAX_DAYS) {
                    throw new common_1.BadRequestException({
                        error: {
                            code: 'invalid_retention_days',
                            message: `Keep files of deleted content for must be between ${BUNNY_RETENTION_MIN_DAYS} and ${BUNNY_RETENTION_MAX_DAYS} days.`,
                        },
                    });
                }
                await m.query(`UPDATE tenant_settings SET bunny_video_delete_after_days = $1, updated_at = now(), updated_by = $2`, [days, actorId]);
            }
            if (body.quiz_defaults && typeof body.quiz_defaults === 'object') {
                const next = { ...before.quiz_defaults, ...(0, quiz_settings_1.cleanQuizSettings)(body.quiz_defaults) };
                await m.query(`UPDATE tenant_settings SET quiz_defaults = $1::jsonb, updated_at = now(), updated_by = $2`, [JSON.stringify(next), actorId]);
            }
            if (body.time_zone !== undefined) {
                const tz = (0, time_zone_1.cleanTimeZone)(body.time_zone);
                if (!tz)
                    throw badZone();
                await m.query(`UPDATE tenant_settings SET timezone_display = $1, timezone_set_at = now(), updated_at = now(), updated_by = $2`, [tz, actorId]);
            }
            const after = await this.dto(m);
            await this.logChanges(m, before, after);
            return after;
        });
    }
    async fillBrowserTimeZone(zone, actorId) {
        const tz = (0, time_zone_1.cleanTimeZone)(zone);
        if (!tz)
            throw badZone();
        return this.tenantDb.runInTenant(async (m) => {
            const before = await this.dto(m);
            const rows = (await m.query(`UPDATE tenant_settings SET timezone_display = $1, timezone_set_at = now(), updated_at = now(), updated_by = $2
          WHERE timezone_set_at IS NULL RETURNING id`, [tz, actorId]));
            const filled = Array.isArray(rows[0]) ? rows[0].length > 0 : rows.length > 0;
            const after = await this.dto(m);
            if (filled)
                await this.logChanges(m, before, after);
            return { time_zone: after.time_zone, filled };
        });
    }
    async logChanges(m, before, after) {
        const flat = (d) => {
            const { quiz_defaults: qd, logo_url: _logo, ...rest } = d;
            return { ...rest, ...Object.fromEntries(Object.entries(qd).map(([k, v]) => [`quiz_defaults.${k}`, v])) };
        };
        const b = flat(before);
        const a = flat(after);
        const keys = Object.keys(a).filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]));
        if (!keys.length)
            return;
        await this.audit.logWith(m, {
            action: 'settings.updated',
            category: 'tenant_config',
            entityType: 'tenant_settings',
            entityLabel: 'Workspace settings',
            before: Object.fromEntries(keys.map((k) => [k, b[k]])),
            after: Object.fromEntries(keys.map((k) => [k, a[k]])),
        });
    }
    async uploadLogo(file, actorId) {
        const maxBytes = await this.uploadLimits.bytes('tenantLogo');
        return this.tenantDb.runInTenant(async (m) => {
            if (!file)
                throw badLogo('No file uploaded.');
            if (file.size > maxBytes)
                throw badLogo(`The logo must be under ${(0, upload_limits_1.formatBytes)(maxBytes)}.`);
            const isSvg = file.mimetype === 'image/svg+xml';
            if (!isSvg && file.mimetype !== 'image/png')
                throw badLogo('The logo must be a PNG or SVG file.');
            let png;
            try {
                png = await (0, sharp_1.default)(file.buffer, { limitInputPixels: image_optimise_1.MAX_INPUT_PIXELS, ...(isSvg ? { density: 300 } : {}) })
                    .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
                    .png()
                    .toBuffer();
            }
            catch {
                throw badLogo('The image could not be read.');
            }
            const schema = (await m.query(`SELECT current_schema() s`))[0].s;
            const key = await this.write(schema, png);
            await m.query(`UPDATE tenant_settings SET logo_storage_key = $1, updated_at = now(), updated_by = $2`, [key, actorId]);
            await this.audit.logWith(m, { action: 'branding.logo_uploaded', category: 'branding', entityType: 'tenant_settings', entityLabel: 'Workspace logo' });
            return { logo_url: LOGO_URL, uploaded_at: new Date().toISOString() };
        });
    }
    async removeLogo(actorId) {
        await this.tenantDb.runInTenant(async (m) => {
            const key = (await m.query(`SELECT logo_storage_key k FROM tenant_settings LIMIT 1`))[0]?.k;
            await m.query(`UPDATE tenant_settings SET logo_storage_key = NULL, updated_at = now(), updated_by = $1`, [actorId]);
            if (key)
                await this.audit.logWith(m, { action: 'branding.logo_removed', category: 'branding', entityType: 'tenant_settings', entityLabel: 'Workspace logo' });
            if (!key)
                return;
            if (key.startsWith('/')) {
                try {
                    await fs_1.promises.unlink(key);
                }
                catch { }
            }
            else {
                await this.storage.remove(key);
            }
        });
    }
    async logoImage() {
        return this.tenantDb.runInTenant(async (m) => {
            const key = await this.logoKey(m);
            const buf = key ? await this.readKey(key) : null;
            if (!buf)
                throw new common_1.NotFoundException({ error: { code: 'logo_not_found', message: 'No logo set.' } });
            return buf;
        });
    }
    async currentLogoKey() {
        return this.tenantDb.runInTenant(async (m) => this.logoKey(m));
    }
    async logoKey(m) {
        return (await m.query(`SELECT logo_storage_key k FROM tenant_settings LIMIT 1`))[0]?.k ?? null;
    }
    async dto(m) {
        const row = (await m.query(`SELECT allow_lesson_delete_with_progress, logo_storage_key,
              bunny_video_delete_after_days, require_admin_2fa, quiz_defaults, timezone_display
         FROM tenant_settings LIMIT 1`))[0];
        return {
            allow_lesson_delete_with_progress: row?.allow_lesson_delete_with_progress === true,
            logo_url: row?.logo_storage_key ? LOGO_URL : null,
            bunny_video_delete_after_days: Number(row?.bunny_video_delete_after_days) || BUNNY_RETENTION_DEFAULT_DAYS,
            require_admin_2fa: row?.require_admin_2fa === true,
            quiz_defaults: (0, quiz_settings_1.readQuizDefaults)(row?.quiz_defaults),
            time_zone: (0, time_zone_1.zoneOrDefault)(row?.timezone_display),
        };
    }
    async write(schema, png) {
        if (this.storage.configured) {
            const key = `branding/${schema}/logo.png`;
            await this.storage.upload(key, png, 'image/png');
            return key;
        }
        await fs_1.promises.mkdir(LOCAL_ROOT, { recursive: true });
        const p = (0, path_1.join)(LOCAL_ROOT, `${schema}-logo.png`);
        await fs_1.promises.writeFile(p, png);
        return p;
    }
    async readKey(key) {
        if (key.startsWith('/')) {
            try {
                return await fs_1.promises.readFile(key);
            }
            catch {
                return null;
            }
        }
        try {
            const res = await this.storage.fetchObject(key);
            return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
        }
        catch {
            return null;
        }
    }
};
exports.TenantSettingsService = TenantSettingsService;
exports.TenantSettingsService = TenantSettingsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        bunny_storage_service_1.BunnyStorageService,
        upload_limits_service_1.UploadLimitsService,
        audit_service_1.AuditService])
], TenantSettingsService);
function badZone() {
    return new common_1.BadRequestException({ error: { code: 'invalid_time_zone', message: 'Choose a time zone from the list.' } });
}
function badLogo(message) {
    return new common_1.BadRequestException({ error: { code: 'invalid_logo', message } });
}
//# sourceMappingURL=tenant-settings.service.js.map