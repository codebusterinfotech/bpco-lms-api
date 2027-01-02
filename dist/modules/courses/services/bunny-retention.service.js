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
var BunnyRetentionService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.BunnyRetentionService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const tenant_entity_1 = require("../../../entities/public/tenant.entity");
const bunny_stream_service_1 = require("../../../common/services/bunny-stream.service");
const bunny_storage_service_1 = require("../../../common/services/bunny-storage.service");
const media_url_1 = require("../../../common/media-url");
const bunny_cleanup_queue_1 = require("../../../common/bunny-cleanup-queue");
const storage_file_cleanup_queue_1 = require("../../../common/storage-file-cleanup-queue");
const DEFAULT_RETENTION_DAYS = 30;
let BunnyRetentionService = BunnyRetentionService_1 = class BunnyRetentionService {
    tenantDb;
    stream;
    storage;
    tenantRepo;
    logger = new common_1.Logger(BunnyRetentionService_1.name);
    running = false;
    constructor(tenantDb, stream, storage, tenantRepo) {
        this.tenantDb = tenantDb;
        this.stream = stream;
        this.storage = storage;
        this.tenantRepo = tenantRepo;
    }
    async purgeExpired() {
        if (this.running) {
            this.logger.warn('Previous retention run still in progress — skipping this tick.');
            return { scanned: 0, deleted: 0, failed: 0 };
        }
        this.running = true;
        const totals = { scanned: 0, deleted: 0, failed: 0 };
        try {
            const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
            for (const tenant of tenants) {
                if (!tenant.schemaName)
                    continue;
                try {
                    const result = await this.purgeTenant(tenant.schemaName);
                    totals.scanned += result.scanned;
                    totals.deleted += result.deleted;
                    totals.failed += result.failed;
                    if (result.scanned) {
                        this.logger.log(`[${tenant.subdomain}] retention: ${result.deleted} deleted, ${result.failed} failed ` +
                            `of ${result.scanned} expired`);
                    }
                }
                catch (err) {
                    this.logger.error(`[${tenant.subdomain}] retention run failed: ${err.message}`);
                }
            }
            if (totals.deleted || totals.failed) {
                this.logger.log(`Bunny retention complete: ${totals.deleted} deleted, ${totals.failed} failed, ${totals.scanned} scanned`);
            }
            return totals;
        }
        finally {
            this.running = false;
        }
    }
    async purgeTenant(schema, dryRun = false) {
        return this.tenantDb.runInSchema(schema, async (m) => {
            const settings = await m.query(`SELECT bunny_video_delete_after_days AS days FROM tenant_settings LIMIT 1`);
            const days = Number(settings[0]?.days) || DEFAULT_RETENTION_DAYS;
            const expired = await m.query(`SELECT l.id AS lesson_id, v.video_provider_ref, l.deleted_at
           FROM lessons l
           JOIN lesson_video v ON v.lesson_id = l.id
          WHERE l.deleted_at IS NOT NULL
            AND l.deleted_at < now() - make_interval(days => $1)
            AND v.video_provider = 'bunny'
            AND v.bunny_purged_at IS NULL
            AND v.video_provider_ref <> ''`, [days]);
            const out = { scanned: expired.length, deleted: 0, failed: 0, videos: expired };
            if (dryRun)
                return out;
            if (this.stream.configured)
                await (0, bunny_cleanup_queue_1.queueBunnyCleanup)(m, expired.map((row) => ({
                    videoId: this.stream.videoIdFromUrl(row.video_provider_ref),
                    schema,
                    lessonId: row.lesson_id,
                    reason: 'lesson_deleted',
                })));
            const files = await this.purgeDeletedCourseFiles(m, days);
            out.deleted += files.deleted;
            out.failed += files.failed;
            await this.queueDeletedLessonFiles(m, days);
            return out;
        });
    }
    async queueDeletedLessonFiles(m, days) {
        const lessons = await m.query(`SELECT l.id FROM lessons l JOIN courses c ON c.id = l.course_id
        WHERE l.deleted_at IS NOT NULL AND l.files_queued_at IS NULL AND c.deleted_at IS NULL
          AND l.deleted_at < now() - make_interval(days => $1)
        LIMIT 500`, [days]);
        let queued = 0;
        for (const { id } of lessons) {
            const rows = await m.query(`SELECT storage_key AS k FROM lesson_pdf WHERE lesson_id = $1
         UNION ALL SELECT thumbnail_url FROM lesson_pdf WHERE lesson_id = $1
         UNION ALL SELECT storage_key FROM lesson_audio WHERE lesson_id = $1
         UNION ALL SELECT thumbnail_url FROM lesson_audio WHERE lesson_id = $1
         UNION ALL SELECT video_provider_ref FROM lesson_video WHERE lesson_id = $1
         UNION ALL SELECT storage_key FROM lesson_gallery_images WHERE lesson_id = $1
         UNION ALL SELECT storage_key FROM lesson_text_images WHERE lesson_id = $1
         UNION ALL SELECT storage_key FROM file_uploads WHERE lesson_id = $1`, [id]);
            queued += await (0, storage_file_cleanup_queue_1.queueFileCleanup)(m, rows.map((r) => ({ stored: r.k, lessonId: id, reason: 'lesson_deleted', afterDays: 0 })));
            await m.query(`UPDATE lessons SET files_queued_at = now() WHERE id = $1`, [id]);
        }
        return queued;
    }
    async purgeDeletedCourseFiles(m, days) {
        const out = { deleted: 0, failed: 0 };
        const due = await m.query(`SELECT id FROM courses
        WHERE deleted_at IS NOT NULL AND files_purged_at IS NULL
          AND deleted_at < now() - make_interval(days => $1)`, [days]);
        if (!due.length)
            return out;
        const [{ id: tenantId }] = await m.query(`SELECT id FROM public.tenants WHERE schema_name = current_schema()`);
        const ownFolder = `t/${tenantId}/`;
        for (const { id } of due) {
            const keys = (await this.courseFileKeys(m, id)).filter((k) => k.startsWith(ownFolder));
            const inUse = await this.keysInUse(m, keys);
            let failed = 0;
            for (const key of keys) {
                if (inUse.has(key))
                    continue;
                if (await this.storage.removeChecked(key))
                    out.deleted++;
                else
                    failed++;
            }
            const [{ n: videosLeft }] = await m.query(`SELECT COUNT(*)::int n FROM lesson_video v JOIN lessons l ON l.id = v.lesson_id
          WHERE l.course_id = $1 AND v.video_provider = 'bunny' AND v.video_provider_ref <> '' AND v.bunny_purged_at IS NULL`, [id]);
            out.failed += failed;
            if (failed || videosLeft)
                continue;
            await m.query(`UPDATE courses SET files_purged_at = now() WHERE id = $1`, [id]);
        }
        return out;
    }
    async courseFileKeys(m, courseId) {
        const rows = await m.query(`WITH cl AS (SELECT id FROM lessons WHERE course_id = $1)
       SELECT storage_key AS k FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT thumbnail_url FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT storage_key FROM lesson_audio WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT thumbnail_url FROM lesson_audio WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT storage_key FROM lesson_gallery_images WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT storage_key FROM lesson_text_images WHERE lesson_id IN (SELECT id FROM cl)
       UNION SELECT storage_key FROM file_uploads WHERE course_id = $1 OR lesson_id IN (SELECT id FROM cl)
       UNION SELECT cover_image_url FROM courses WHERE id = $1
       UNION SELECT thumbnail_url FROM courses WHERE id = $1`, [courseId]);
        return [...new Set(rows.map((r) => (0, media_url_1.mediaKeyOf)(r.k)).filter((k) => !!k))];
    }
    async keysInUse(m, keys) {
        if (!keys.length)
            return new Set();
        const rows = await m.query(`WITH live AS (SELECT l.id FROM lessons l JOIN courses c ON c.id = l.course_id WHERE c.deleted_at IS NULL)
       SELECT storage_key AS k FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT thumbnail_url FROM lesson_pdf WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT storage_key FROM lesson_audio WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT thumbnail_url FROM lesson_audio WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT storage_key FROM lesson_gallery_images WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT storage_key FROM lesson_text_images WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT f.storage_key FROM file_uploads f JOIN courses c ON c.id = f.course_id WHERE c.deleted_at IS NULL
       UNION SELECT storage_key FROM file_uploads WHERE lesson_id IN (SELECT id FROM live)
       UNION SELECT cover_image_url FROM courses WHERE deleted_at IS NULL
       UNION SELECT thumbnail_url FROM courses WHERE deleted_at IS NULL`);
        const wanted = new Set(keys);
        return new Set(rows.map((r) => (0, media_url_1.mediaKeyOf)(r.k)).filter((k) => !!k && wanted.has(k)));
    }
};
exports.BunnyRetentionService = BunnyRetentionService;
__decorate([
    (0, schedule_1.Cron)('15 3 * * *', { name: 'bunny-video-retention' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], BunnyRetentionService.prototype, "purgeExpired", null);
exports.BunnyRetentionService = BunnyRetentionService = BunnyRetentionService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(3, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        bunny_stream_service_1.BunnyStreamService,
        bunny_storage_service_1.BunnyStorageService,
        typeorm_2.Repository])
], BunnyRetentionService);
//# sourceMappingURL=bunny-retention.service.js.map