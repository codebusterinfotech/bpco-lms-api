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
var WorkspacePurgeService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkspacePurgeService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const fs_1 = require("fs");
const bunny_storage_service_1 = require("../../common/services/bunny-storage.service");
const bunny_stream_service_1 = require("../../common/services/bunny-stream.service");
const bunny_cleanup_queue_1 = require("../../common/bunny-cleanup-queue");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
let WorkspacePurgeService = WorkspacePurgeService_1 = class WorkspacePurgeService {
    tenantDb;
    storage;
    stream;
    logger = new common_1.Logger(WorkspacePurgeService_1.name);
    running = false;
    constructor(tenantDb, storage, stream) {
        this.tenantDb = tenantDb;
        this.storage = storage;
        this.stream = stream;
    }
    async purgeDue() {
        if (this.running)
            return [];
        this.running = true;
        try {
            const due = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT id, subdomain, schema_name FROM public.tenants
            WHERE status = 'deleted' AND purged_at IS NULL AND purge_after IS NOT NULL AND purge_after <= now()
            ORDER BY purge_after`));
            const out = [];
            for (const t of due) {
                try {
                    out.push(await this.purge(t));
                }
                catch (err) {
                    this.logger.error(`[${t.subdomain}] purge failed: ${err.message}`);
                    out.push({ id: t.id, purged: false, files: 0, videos: 0, failed: 1 });
                }
            }
            return out;
        }
        finally {
            this.running = false;
        }
    }
    async purge(t) {
        const schema = t.schema_name;
        const [exists] = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT 1 FROM information_schema.schemata WHERE schema_name = $1`, [schema]));
        const { files, videos } = exists ? await this.collect(schema) : { files: [], videos: [] };
        let failed = 0;
        for (const f of files)
            if (!(await this.removeFile(f)))
                failed++;
        for (const folder of [`t/${t.id}`, `branding/${schema}`])
            if (!(await this.storage.removeFolder(folder)))
                failed++;
        if (failed) {
            this.logger.warn(`[${t.subdomain}] purge waits: ${failed} file(s) could not be removed; retrying next run`);
            return { id: t.id, purged: false, files: files.length, videos: videos.length, failed };
        }
        const tombstone = `x_${t.id.replace(/-/g, '')}`;
        await this.tenantDb.runInSchema('public', async (m) => {
            await (0, bunny_cleanup_queue_1.queueBunnyCleanup)(m, videos.map((videoId) => ({ videoId, schema, lessonId: null, reason: 'workspace_deleted' })));
            await m.query(`DELETE FROM public.bunny_video_lessons WHERE schema_name = $1`, [schema]);
            await m.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
            await m.query(`DELETE FROM public.user_directory WHERE tenant_id = $1`, [t.id]);
            await m.query(`DELETE FROM public.identity_trusted_devices WHERE tenant_id = $1`, [t.id]);
            await m.query(`DELETE FROM public.certificate_registry WHERE tenant_id = $1`, [t.id]);
            await m.query(`DELETE FROM public.certificate_verification_index WHERE tenant_schema = $1`, [schema]);
            await m.query(`DELETE FROM public.certificate_id_counters WHERE tenant_schema = $1`, [schema]);
            await m.query(`UPDATE public.tenants
            SET purged_at = now(), deleted_name = subdomain, subdomain = $2, schema_name = $2, updated_at = now()
          WHERE id = $1`, [t.id, tombstone]);
            await m.query(`INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, target_tenant_id, details)
         VALUES ('tenant.purged', 'tenant', $1, $1, $2)`, [t.id, JSON.stringify({ name: t.subdomain, files: files.length, videos: videos.length })]);
        });
        this.logger.log(`[${t.subdomain}] purged: schema dropped, ${files.length} file(s), ${videos.length} video(s) queued for deletion`);
        return { id: t.id, purged: true, files: files.length, videos: videos.length, failed: 0 };
    }
    async collect(schema) {
        return this.tenantDb.runInSchema(schema, async (m) => {
            const cols = await m.query(`SELECT table_name, column_name FROM information_schema.columns
          WHERE table_schema = $1 AND (column_name LIKE '%storage\\_key' OR column_name = 'storage_path')`, [schema]);
            const files = new Set();
            for (const c of cols) {
                const rows = await m.query(`SELECT DISTINCT "${c.column_name}" AS k FROM "${schema}"."${c.table_name}" WHERE "${c.column_name}" IS NOT NULL AND "${c.column_name}" <> ''`);
                for (const r of rows) {
                    files.add(r.k);
                    if (/\.pdf$/.test(r.k) && /certificates?/.test(r.k))
                        files.add(r.k.replace(/\.pdf$/, '-preview.png'));
                }
            }
            const videoTables = await m.query(`SELECT table_name FROM information_schema.columns
          WHERE table_schema = $1 AND column_name IN ('video_provider', 'video_provider_ref')
          GROUP BY table_name HAVING count(*) = 2`, [schema]);
            const videos = new Set();
            for (const v of videoTables) {
                const rows = await m.query(`SELECT DISTINCT video_provider_ref AS r FROM "${schema}"."${v.table_name}"
            WHERE video_provider = 'bunny' AND video_provider_ref <> ''`);
                for (const r of rows)
                    videos.add(this.stream.videoIdFromUrl(r.r));
            }
            const [tickets] = await m.query(`SELECT to_regclass($1) AS t`, [`"${schema}".video_upload_tickets`]);
            if (tickets?.t) {
                const ids = await m.query(`SELECT bunny_video_id AS id FROM "${schema}".video_upload_tickets`);
                for (const r of ids)
                    videos.add(r.id);
            }
            return { files: [...files], videos: [...videos].filter(Boolean) };
        });
    }
    async removeFile(keyOrPath) {
        if (keyOrPath.includes('://'))
            return true;
        if (keyOrPath.startsWith('/') || /^[A-Za-z]:[\\/]/.test(keyOrPath)) {
            await fs_1.promises.unlink(keyOrPath).catch(() => undefined);
            return true;
        }
        return this.storage.removeChecked(keyOrPath);
    }
};
exports.WorkspacePurgeService = WorkspacePurgeService;
__decorate([
    (0, schedule_1.Cron)('0 4 * * *', { name: 'deleted-workspace-purge' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], WorkspacePurgeService.prototype, "purgeDue", null);
exports.WorkspacePurgeService = WorkspacePurgeService = WorkspacePurgeService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        bunny_storage_service_1.BunnyStorageService,
        bunny_stream_service_1.BunnyStreamService])
], WorkspacePurgeService);
//# sourceMappingURL=workspace-purge.service.js.map