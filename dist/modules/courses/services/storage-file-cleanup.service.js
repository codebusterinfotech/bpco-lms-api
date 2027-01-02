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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var StorageFileCleanupService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.StorageFileCleanupService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const content_retention_1 = require("../../../common/content-retention");
const bunny_storage_service_1 = require("../../../common/services/bunny-storage.service");
const team_alert_service_1 = require("../../../common/services/team-alert.service");
const storage_file_cleanup_queue_1 = require("../../../common/storage-file-cleanup-queue");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const tenant_entity_1 = require("../../../entities/public/tenant.entity");
const bunny_cleanup_service_1 = require("./bunny-cleanup.service");
const BATCH = 50;
const MAX_ATTEMPTS = 10;
let StorageFileCleanupService = StorageFileCleanupService_1 = class StorageFileCleanupService {
    tenantDb;
    storage;
    alerts;
    tenantRepo;
    logger = new common_1.Logger(StorageFileCleanupService_1.name);
    running = false;
    constructor(tenantDb, storage, alerts, tenantRepo) {
        this.tenantDb = tenantDb;
        this.storage = storage;
        this.alerts = alerts;
        this.tenantRepo = tenantRepo;
    }
    async run() {
        if (this.running || !this.storage.configured)
            return;
        this.running = true;
        try {
            const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
            for (const t of tenants) {
                if (!t.schemaName)
                    continue;
                try {
                    await this.sweepIn(t.schemaName);
                }
                catch (err) {
                    this.logger.error(`[${t.subdomain}] file clean-up sweep failed: ${err.message}`);
                }
            }
            const r = await this.deleteDue();
            if (r.deleted || r.failed)
                this.logger.log(`File clean-up: ${r.deleted} removed, ${r.failed} failed, ${r.kept} kept`);
        }
        finally {
            this.running = false;
        }
    }
    async sweepIn(schema) {
        return this.tenantDb.runInSchema(schema, async (m) => {
            const rows = await m.query(`SELECT i.lesson_id, i.storage_key FROM lesson_text_images i
          WHERE i.unused_since IS NOT NULL AND i.unused_since < now() - make_interval(days => $1)
            AND NOT EXISTS (SELECT 1 FROM public.storage_file_cleanup c
                             WHERE right(i.storage_key, length(c.storage_key)) = c.storage_key AND c.state <> 'kept')
          LIMIT 500`, [content_retention_1.REPLACED_KEEP_DAYS]);
            return (0, storage_file_cleanup_queue_1.queueFileCleanup)(m, rows.map((r) => ({ stored: r.storage_key, lessonId: r.lesson_id, reason: 'unused_picture', afterDays: 0 })));
        });
    }
    async deleteDue() {
        const out = { deleted: 0, failed: 0, kept: 0 };
        const due = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT storage_key, schema_name, reason, attempts FROM public.storage_file_cleanup
          WHERE state = 'waiting' AND not_before <= now()
          ORDER BY not_before LIMIT ${BATCH}`));
        for (const row of due) {
            try {
                out[await this.handle(row)]++;
            }
            catch (err) {
                this.logger.error(`File clean-up of ${row.storage_key} failed: ${err.message}`);
            }
        }
        return out;
    }
    async handle(row) {
        const key = row.storage_key;
        const tenantId = await this.tenantIdOf(row.schema_name);
        if (!tenantId || !key.startsWith(`t/${tenantId}/`)) {
            await this.setRow(key, `state = 'kept', done_at = now(), last_error = 'not in the workspace folder'`);
            return 'kept';
        }
        if (await this.stillInUse(row.schema_name, key)) {
            await this.setRow(key, `state = 'kept', done_at = now()`);
            await this.dropUnusedPictureRows(row.schema_name, key);
            return 'kept';
        }
        const res = await this.storage.removeResult(key);
        if (res.ok) {
            await this.setRow(key, `state = 'done', done_at = now(), last_error = NULL`);
            await this.dropUnusedPictureRows(row.schema_name, key);
            return 'deleted';
        }
        const attempts = row.attempts + 1;
        const error = res.error ?? 'Bunny did not confirm the removal';
        if (attempts >= MAX_ATTEMPTS) {
            await this.tenantDb.runInSchema('public', (m) => m.query(`UPDATE public.storage_file_cleanup SET state = 'failed', attempts = $2, last_error = $3 WHERE storage_key = $1`, [key, attempts, error]));
            await this.alerts.send('Bunny file could not be removed', `Bunny Storage file ${key} (${row.reason}, ${row.schema_name ?? 'no workspace'}) failed ${attempts} times. ` +
                `Remove it in the Bunny portal, then set its row in public.storage_file_cleanup to done.`);
        }
        else {
            await this.tenantDb.runInSchema('public', (m) => m.query(`UPDATE public.storage_file_cleanup
              SET attempts = $2, last_error = $3, not_before = now() + make_interval(mins => $4)
            WHERE storage_key = $1`, [key, attempts, error, (0, bunny_cleanup_service_1.retryDelayMinutes)(attempts)]));
        }
        return 'failed';
    }
    async stillInUse(schema, key) {
        const rows = await this.tenantDb.runInSchema(schema, (m) => m.query(`WITH live AS (
           SELECT l.id FROM lessons l JOIN courses c ON c.id = l.course_id
            WHERE l.deleted_at IS NULL AND c.deleted_at IS NULL
         ), used AS (
           SELECT storage_key AS k FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT thumbnail_url FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT storage_key FROM lesson_audio WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT thumbnail_url FROM lesson_audio WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT video_provider_ref FROM lesson_video WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT storage_key FROM lesson_gallery_images WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT storage_key FROM lesson_text_images WHERE unused_since IS NULL AND lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT f.storage_key FROM file_uploads f JOIN courses c ON c.id = f.course_id WHERE c.deleted_at IS NULL
           UNION ALL SELECT storage_key FROM file_uploads WHERE lesson_id IN (SELECT id FROM live)
           UNION ALL SELECT cover_image_url FROM courses WHERE deleted_at IS NULL
           UNION ALL SELECT thumbnail_url FROM courses WHERE deleted_at IS NULL
         )
         SELECT 1 FROM used WHERE k IS NOT NULL AND right(split_part(k, '?', 1), length($1)) = $1 LIMIT 1`, [key]));
        return rows.length > 0;
    }
    async dropUnusedPictureRows(schema, key) {
        await this.tenantDb.runInSchema(schema, (m) => m.query(`DELETE FROM lesson_text_images WHERE unused_since IS NOT NULL AND right(storage_key, length($1)) = $1`, [key]));
    }
    async tenantIdOf(schema) {
        if (!schema || !/^[a-z0-9_]+$/.test(schema))
            return null;
        const rows = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT id FROM public.tenants WHERE schema_name = $1`, [schema]));
        return rows[0]?.id ?? null;
    }
    async setRow(key, set) {
        await this.tenantDb.runInSchema('public', (m) => m.query(`UPDATE public.storage_file_cleanup SET ${set} WHERE storage_key = $1`, [key]));
    }
};
exports.StorageFileCleanupService = StorageFileCleanupService;
__decorate([
    (0, schedule_1.Cron)('*/15 * * * *', { name: 'storage-file-cleanup' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], StorageFileCleanupService.prototype, "run", null);
exports.StorageFileCleanupService = StorageFileCleanupService = StorageFileCleanupService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(3, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        bunny_storage_service_1.BunnyStorageService,
        team_alert_service_1.TeamAlertService,
        typeorm_2.Repository])
], StorageFileCleanupService);
//# sourceMappingURL=storage-file-cleanup.service.js.map