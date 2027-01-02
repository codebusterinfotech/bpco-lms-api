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
var VideoSizeService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.VideoSizeService = void 0;
exports.realVideoSize = realVideoSize;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const team_alert_service_1 = require("../../../common/services/team-alert.service");
const upload_limits_1 = require("../../../common/upload-limits");
const upload_limits_service_1 = require("../../workspace/upload-limits.service");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const tenant_entity_1 = require("../../../entities/public/tenant.entity");
const bunny_stream_service_1 = require("../../../common/services/bunny-stream.service");
const lesson_content_service_1 = require("./lesson-content.service");
const BATCH = 50;
function realVideoSize(declared, bunny) {
    if (bunny.original > 0)
        return bunny.original;
    if (!bunny.ready)
        return null;
    return bunny.total > 0 ? Math.min(declared, bunny.total) : declared;
}
let VideoSizeService = VideoSizeService_1 = class VideoSizeService {
    tenantDb;
    stream;
    content;
    uploadLimits;
    alerts;
    tenantRepo;
    logger = new common_1.Logger(VideoSizeService_1.name);
    running = false;
    constructor(tenantDb, stream, content, uploadLimits, alerts, tenantRepo) {
        this.tenantDb = tenantDb;
        this.stream = stream;
        this.content = content;
        this.uploadLimits = uploadLimits;
        this.alerts = alerts;
        this.tenantRepo = tenantRepo;
    }
    async confirm(lessonId, videoId, declared, schema) {
        const sizes = await this.stream.videoSizes(videoId);
        const max = await this.uploadLimits.bytes('video');
        if (sizes.original > max)
            return this.removeOversized(lessonId, videoId, sizes.original, max, schema);
        const bytes = realVideoSize(declared, sizes);
        if (bytes === null)
            return false;
        await this.content.confirmVideoSize(lessonId, bytes, schema);
        if (sizes.ready)
            await this.saveTotal(lessonId, videoId, sizes.total, schema);
        return true;
    }
    async fillTotal(lessonId, videoId, schema) {
        const sizes = await this.stream.videoSizes(videoId);
        if (!sizes.ready)
            return false;
        await this.saveTotal(lessonId, videoId, sizes.total, schema);
        return true;
    }
    async saveTotal(lessonId, videoId, total, schema) {
        const work = (m) => m.query(`UPDATE lesson_video SET bunny_total_bytes = $2
          WHERE lesson_id = $1 AND split_part(video_provider_ref, '?', 1) LIKE '%/' || $3`, [lessonId, Math.round(total), videoId]);
        if (schema)
            await this.tenantDb.runInSchema(schema, work);
        else
            await this.tenantDb.runInTenant(work);
    }
    async removeOversized(lessonId, videoId, actual, max, schema) {
        if (!(await this.stream.deleteVideo(videoId))) {
            this.logger.warn(`Video ${videoId} (lesson ${lessonId}) is over the limit but Bunny did not delete it; retried on the next run`);
            return false;
        }
        const work = async (m) => {
            await m.query(`UPDATE lesson_video
            SET processing_status = 'failed', processing_progress_pct = 0, processing_error = $2,
                bunny_purged_at = now(), bunny_total_bytes = 0, updated_at = now()
          WHERE lesson_id = $1`, [lessonId, `This video is over the ${(0, upload_limits_1.formatBytes)(max)} limit. Upload a smaller file.`]);
            return (await m.query(`SELECT current_schema() AS s`))[0].s;
        };
        const where = schema ? await this.tenantDb.runInSchema(schema, work) : await this.tenantDb.runInTenant(work);
        await this.content.confirmVideoSize(lessonId, 0, schema);
        await this.alerts.send('Video over the upload limit removed', `Workspace schema ${where}, lesson ${lessonId}, Bunny video ${videoId}: ${(0, upload_limits_1.formatBytes)(actual)} uploaded, limit ${(0, upload_limits_1.formatBytes)(max)}. The upload went around the admin app's checks.`);
        return true;
    }
    async confirmPending() {
        const totals = { checked: 0, confirmed: 0, totalsSaved: 0 };
        if (this.running || !this.stream.configured)
            return totals;
        this.running = true;
        try {
            const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
            for (const tenant of tenants) {
                if (!tenant.schemaName)
                    continue;
                try {
                    const r = await this.confirmPendingIn(tenant.schemaName);
                    totals.checked += r.checked;
                    totals.confirmed += r.confirmed;
                    totals.totalsSaved += r.totalsSaved;
                }
                catch (err) {
                    this.logger.error(`[${tenant.subdomain}] video size check failed: ${err.message}`);
                }
            }
            if (totals.confirmed || totals.totalsSaved)
                this.logger.log(`From Bunny: ${totals.confirmed} video sizes confirmed, ${totals.totalsSaved} totals saved (${totals.checked} checked)`);
            return totals;
        }
        finally {
            this.running = false;
        }
    }
    async confirmPendingIn(schema) {
        const pending = await this.tenantDb.runInSchema(schema, (m) => m.query(`SELECT v.lesson_id, v.video_provider_ref, v.file_size_bytes, v.size_confirmed_at IS NOT NULL AS size_confirmed
           FROM lesson_video v
           JOIN lessons l ON l.id = v.lesson_id
          WHERE v.video_provider = 'bunny'
            AND (v.size_confirmed_at IS NULL
                 OR (v.bunny_total_bytes IS NULL AND v.processing_status <> 'failed'))
            AND v.bunny_purged_at IS NULL
            AND v.video_provider_ref LIKE 'https://iframe.mediadelivery.net/%'
          ORDER BY l.created_at
          LIMIT ${BATCH}`));
        let confirmed = 0;
        let totalsSaved = 0;
        for (const v of pending) {
            try {
                const videoId = this.stream.videoIdFromUrl(v.video_provider_ref);
                if (v.size_confirmed) {
                    if (await this.fillTotal(v.lesson_id, videoId, schema))
                        totalsSaved++;
                }
                else if (await this.confirm(v.lesson_id, videoId, Number(v.file_size_bytes) || 0, schema))
                    confirmed++;
            }
            catch (err) {
                this.logger.warn(`video size for lesson ${v.lesson_id} not confirmed yet: ${err.message}`);
            }
        }
        return { checked: pending.length, confirmed, totalsSaved };
    }
};
exports.VideoSizeService = VideoSizeService;
__decorate([
    (0, schedule_1.Cron)('*/20 * * * *', { name: 'video-size-confirm' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], VideoSizeService.prototype, "confirmPending", null);
exports.VideoSizeService = VideoSizeService = VideoSizeService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(5, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        bunny_stream_service_1.BunnyStreamService,
        lesson_content_service_1.LessonContentService,
        upload_limits_service_1.UploadLimitsService,
        team_alert_service_1.TeamAlertService,
        typeorm_2.Repository])
], VideoSizeService);
//# sourceMappingURL=video-size.service.js.map