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
Object.defineProperty(exports, "__esModule", { value: true });
exports.MediaProxyController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const stream_1 = require("stream");
const promises_1 = require("stream/promises");
const bunny_storage_service_1 = require("../../../common/services/bunny-storage.service");
const path_1 = require("path");
const media_file_type_1 = require("../../../common/media-file-type");
const media_url_1 = require("../../../common/media-url");
const jwt_auth_guard_1 = require("../../auth/jwt-auth.guard");
function keyFromUrl(originalUrl) {
    const marker = '/media/';
    const idx = originalUrl.indexOf(marker);
    if (idx < 0)
        return '';
    try {
        const key = decodeURIComponent(originalUrl.slice(idx + marker.length).split('?')[0]);
        return media_url_1.SAFE_KEY.test(key) ? key : '';
    }
    catch {
        return '';
    }
}
const OPENED_DIRECTLY = new Set(['document', 'iframe', 'frame', 'embed', 'object']);
let MediaProxyController = class MediaProxyController {
    storage;
    constructor(storage) {
        this.storage = storage;
    }
    async get(req, res) {
        const key = keyFromUrl(req.originalUrl);
        const dest = String(req.headers['sec-fetch-dest'] ?? '').toLowerCase();
        const closed = process.env.NODE_ENV === 'production' || !this.storage.configured || (0, media_url_1.cdnSigning)();
        if (closed || OPENED_DIRECTLY.has(dest) || !key || !(0, media_url_1.ownedByCurrentWorkspace)(key)) {
            throw new common_1.NotFoundException({ code: 'NOT_FOUND', message: 'Not found.' });
        }
        const upstream = await this.storage.fetchObject(key, req.headers['range']);
        res.status(upstream.status);
        for (const h of ['content-length', 'accept-ranges', 'content-range', 'cache-control', 'etag', 'last-modified']) {
            const v = upstream.headers.get(h);
            if (v)
                res.setHeader(h, v);
        }
        const type = media_file_type_1.MEDIA_TYPES[(0, path_1.extname)(key).toLowerCase()];
        res.setHeader('content-type', type ?? 'application/octet-stream');
        if (!type)
            res.setHeader('content-disposition', 'attachment');
        res.setHeader('x-content-type-options', 'nosniff');
        res.setHeader('content-security-policy', "sandbox; default-src 'none'");
        res.setHeader('cache-control', 'private, max-age=3600');
        if (!upstream.body) {
            res.end();
            return;
        }
        try {
            await (0, promises_1.pipeline)(stream_1.Readable.fromWeb(upstream.body), res);
        }
        catch {
            res.destroy();
        }
    }
};
exports.MediaProxyController = MediaProxyController;
__decorate([
    (0, common_1.Get)('*'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], MediaProxyController.prototype, "get", null);
exports.MediaProxyController = MediaProxyController = __decorate([
    (0, swagger_1.ApiExcludeController)(),
    (0, common_1.Controller)('media'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __metadata("design:paramtypes", [bunny_storage_service_1.BunnyStorageService])
], MediaProxyController);
//# sourceMappingURL=media-proxy.controller.js.map