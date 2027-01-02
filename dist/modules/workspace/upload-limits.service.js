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
var UploadLimitsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.UploadLimitsService = void 0;
const common_1 = require("@nestjs/common");
const upload_limits_1 = require("../../common/upload-limits");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const CACHE_MS = 60_000;
let UploadLimitsService = UploadLimitsService_1 = class UploadLimitsService {
    tenantDb;
    logger = new common_1.Logger(UploadLimitsService_1.name);
    cache = null;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async bytes(kind) {
        return this.read(upload_limits_1.UPLOAD_LIMIT_KEYS[kind], upload_limits_1.UPLOAD_LIMITS[kind]);
    }
    async galleryFiles() {
        return this.read(upload_limits_1.GALLERY_FILES_KEY, upload_limits_1.MAX_GALLERY_UPLOAD);
    }
    async all() {
        return {
            video_bytes: await this.bytes('video'),
            audio_bytes: await this.bytes('audio'),
            pdf_bytes: await this.bytes('pdf'),
            gallery_image_bytes: await this.bytes('galleryImage'),
            gallery_files_per_upload: await this.galleryFiles(),
            course_image_bytes: await this.bytes('courseImage'),
            lesson_thumbnail_bytes: await this.bytes('lessonThumbnail'),
            tenant_logo_bytes: await this.bytes('tenantLogo'),
            signature_bytes: await this.bytes('signature'),
            lesson_text_bytes: await this.bytes('lessonTextHtml'),
        };
    }
    forget() {
        this.cache = null;
    }
    async read(key, backup) {
        const raw = (await this.values()).get(key);
        const n = Number(raw);
        if (raw !== undefined && Number.isSafeInteger(n) && n > 0)
            return n;
        this.logger.warn(`Upload limit ${key} is ${raw === undefined ? 'missing' : `not valid (${JSON.stringify(raw)})`} in system_config; using ${backup}`);
        return backup;
    }
    async values() {
        if (this.cache && Date.now() - this.cache.at < CACHE_MS)
            return this.cache.values;
        try {
            const rows = await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT key, value FROM public.system_config WHERE key LIKE 'file_size_limit.%' OR key LIKE 'upload_limit.%'`));
            this.cache = { at: Date.now(), values: new Map(rows.map((r) => [r.key, r.value])) };
            return this.cache.values;
        }
        catch (err) {
            this.logger.error(`Reading upload limits failed, using the backup numbers: ${err?.message ?? err}`);
            return new Map();
        }
    }
};
exports.UploadLimitsService = UploadLimitsService;
exports.UploadLimitsService = UploadLimitsService = UploadLimitsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], UploadLimitsService);
//# sourceMappingURL=upload-limits.service.js.map