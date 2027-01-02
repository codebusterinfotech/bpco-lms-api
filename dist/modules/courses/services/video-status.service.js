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
var VideoStatusService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.VideoStatusService = void 0;
exports.stateFromWebhook = stateFromWebhook;
exports.stateFromVideoObject = stateFromVideoObject;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const bunny_stream_service_1 = require("../../../common/services/bunny-stream.service");
const team_alert_service_1 = require("../../../common/services/team-alert.service");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const tenant_entity_1 = require("../../../entities/public/tenant.entity");
const video_size_service_1 = require("./video-size.service");
const BATCH = 50;
const STUCK_AFTER_HOURS = 2;
function stateFromWebhook(status) {
    switch (status) {
        case 0:
            return 'queued';
        case 1:
        case 2:
            return 'processing';
        case 3:
            return 'ready';
        case 5:
            return 'failed';
        default:
            return null;
    }
}
function stateFromVideoObject(status) {
    if (status === 5 || status === 6)
        return 'failed';
    if (status >= 4)
        return 'ready';
    return status <= 1 ? 'queued' : 'processing';
}
let VideoStatusService = VideoStatusService_1 = class VideoStatusService {
    tenantDb;
    stream;
    videoSize;
    alerts;
    tenantRepo;
    logger = new common_1.Logger(VideoStatusService_1.name);
    running = false;
    constructor(tenantDb, stream, videoSize, alerts, tenantRepo) {
        this.tenantDb = tenantDb;
        this.stream = stream;
        this.videoSize = videoSize;
        this.alerts = alerts;
        this.tenantRepo = tenantRepo;
    }
    async handleWebhook(body) {
        const guid = typeof body.VideoGuid === 'string' ? body.VideoGuid : '';
        const state = typeof body.Status === 'number' ? stateFromWebhook(body.Status) : null;
        if (!guid || !state)
            return 'ignored';
        const at = typeof body.Timestamp === 'string' && !Number.isNaN(Date.parse(body.Timestamp)) ? new Date(body.Timestamp) : null;
        const owner = await this.ownerOf(guid);
        if (!owner) {
            this.logger.log(`Bunny webhook for an unknown video ${guid} ignored`);
            return 'ignored';
        }
        const reason = typeof body.Reason === 'string' ? body.Reason : null;
        const saved = await this.apply(owner.schema, owner.lessonId, guid, state, { at, reason });
        return saved ? 'saved' : 'ignored';
    }
    async saveFromCheck(lessonId, guid, s) {
        try {
            const schema = (await this.tenantDb.runInTenant((m) => m.query(`SELECT current_schema() AS s`)))[0].s;
            await this.apply(schema, lessonId, guid, stateFromVideoObject(s.status), { progress: s.encodeProgress, length: s.length });
        }
        catch (err) {
            this.logger.warn(`Saving the encode status failed for lesson ${lessonId}: ${err?.message ?? err}`);
        }
    }
    async checkPending() {
        if (this.running || !this.stream.configured)
            return;
        this.running = true;
        try {
            const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
            for (const tenant of tenants) {
                if (!tenant.schemaName)
                    continue;
                try {
                    await this.checkPendingIn(tenant.schemaName, tenant.subdomain);
                }
                catch (err) {
                    this.logger.error(`[${tenant.subdomain}] video status check failed: ${err.message}`);
                }
            }
        }
        finally {
            this.running = false;
        }
    }
    async checkPendingIn(schema, subdomain) {
        const pending = await this.tenantDb.runInSchema(schema, (m) => m.query(`SELECT v.lesson_id, v.video_provider_ref,
                  (v.processing_since < now() - interval '${STUCK_AFTER_HOURS} hours') AS stuck,
                  (v.stuck_alert_sent_at IS NOT NULL) AS alerted
             FROM lesson_video v
            WHERE v.video_provider = 'bunny'
              AND v.processing_status IN ('queued', 'processing')
              AND v.bunny_purged_at IS NULL
            ORDER BY v.processing_since NULLS FIRST
            LIMIT ${BATCH}`));
        for (const v of pending) {
            const guid = this.stream.videoIdFromUrl(v.video_provider_ref);
            let state = null;
            try {
                const s = await this.stream.getStatus(guid);
                state = stateFromVideoObject(s.status);
                await this.apply(schema, v.lesson_id, guid, state, { progress: s.encodeProgress, length: s.length });
            }
            catch (err) {
                this.logger.warn(`[${subdomain}] video status for lesson ${v.lesson_id} not checked: ${err.message}`);
            }
            const stillPending = state === null || state === 'queued' || state === 'processing';
            if (stillPending && v.stuck && !v.alerted) {
                await this.alerts.send('Video stuck in Bunny encoding', `Workspace ${subdomain}, lesson ${v.lesson_id}, Bunny video ${guid}: still queued or processing after ${STUCK_AFTER_HOURS} hours.`);
                await this.tenantDb.runInSchema(schema, (m) => m.query(`UPDATE lesson_video SET stuck_alert_sent_at = now() WHERE lesson_id = $1`, [v.lesson_id]));
            }
        }
        await this.fillMissingLengths(schema);
    }
    async fillMissingLengths(schema) {
        const missing = await this.tenantDb.runInSchema(schema, (m) => m.query(`SELECT v.lesson_id, v.video_provider_ref
           FROM lesson_video v JOIN lessons l ON l.id = v.lesson_id
          WHERE v.video_provider = 'bunny'
            AND v.processing_status = 'ready'
            AND v.duration_seconds IS NULL
            AND v.bunny_purged_at IS NULL
            AND l.deleted_at IS NULL
          LIMIT ${BATCH}`));
        for (const v of missing)
            await this.afterReady(schema, v.lesson_id, this.stream.videoIdFromUrl(v.video_provider_ref));
    }
    async ownerOf(guid) {
        const rows = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT schema_name, lesson_id FROM public.bunny_video_lessons WHERE bunny_video_id = $1`, [guid]));
        return rows[0] ? { schema: rows[0].schema_name, lessonId: rows[0].lesson_id } : null;
    }
    async apply(schema, lessonId, guid, state, opts) {
        const result = await this.tenantDb.runInSchema(schema, async (m) => {
            const [row] = await m.query(`SELECT video_provider_ref AS ref, processing_status AS status, status_event_at AS event_at,
                (bunny_purged_at IS NOT NULL) AS purged
           FROM lesson_video WHERE lesson_id = $1 FOR UPDATE`, [lessonId]);
            if (!row || this.stream.videoIdFromUrl(row.ref) !== guid)
                return 'not_current';
            if (row.purged)
                return 'not_current';
            if (opts.at && row.event_at && new Date(row.event_at) >= opts.at)
                return 'skipped';
            if (row.status === 'ready')
                return 'skipped';
            const progress = state === 'ready' ? 100 : state === 'failed' ? 0 : Math.max(0, Math.min(100, Math.round(opts.progress ?? 0)));
            await m.query(`UPDATE lesson_video
            SET processing_status = $2,
                processing_progress_pct = $3,
                processing_error = $4,
                status_event_at = COALESCE($5, status_event_at),
                updated_at = now()
          WHERE lesson_id = $1`, [lessonId, state, progress, state === 'failed' ? (opts.reason || 'Bunny could not process this video.') : null, opts.at ?? null]);
            return 'saved';
        });
        if (result === 'not_current')
            return false;
        if (state === 'ready')
            await this.afterReady(schema, lessonId, guid, opts.length);
        return result === 'saved';
    }
    async afterReady(schema, lessonId, guid, knownLength) {
        try {
            const [v] = await this.tenantDb.runInSchema(schema, (m) => m.query(`SELECT duration_seconds, size_confirmed_at, file_size_bytes, bunny_total_bytes FROM lesson_video WHERE lesson_id = $1`, [lessonId]));
            if (!v)
                return;
            if (!v.duration_seconds) {
                const length = knownLength && knownLength > 0 ? knownLength : (await this.stream.getStatus(guid)).length;
                if (length > 0) {
                    await this.tenantDb.runInSchema(schema, (m) => m.query(`UPDATE lesson_video SET duration_seconds = $2 WHERE lesson_id = $1`, [lessonId, Math.round(length)]));
                }
            }
            if (!v.size_confirmed_at)
                await this.videoSize.confirm(lessonId, guid, Number(v.file_size_bytes) || 0, schema);
            else if (v.bunny_total_bytes === null)
                await this.videoSize.fillTotal(lessonId, guid, schema);
        }
        catch (err) {
            this.logger.warn(`Saving the encoded video details failed for lesson ${lessonId}: ${err?.message ?? err}`);
        }
    }
};
exports.VideoStatusService = VideoStatusService;
__decorate([
    (0, schedule_1.Cron)('*/30 * * * *', { name: 'video-status-check' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], VideoStatusService.prototype, "checkPending", null);
exports.VideoStatusService = VideoStatusService = VideoStatusService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(4, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        bunny_stream_service_1.BunnyStreamService,
        video_size_service_1.VideoSizeService,
        team_alert_service_1.TeamAlertService,
        typeorm_2.Repository])
], VideoStatusService);
//# sourceMappingURL=video-status.service.js.map