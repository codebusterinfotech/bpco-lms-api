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
var BunnyWebhookController_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.BunnyWebhookController = void 0;
exports.bunnySignatureValid = bunnySignatureValid;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const crypto_1 = require("crypto");
const video_status_service_1 = require("../services/video-status.service");
function bunnySignatureValid(raw, key, h) {
    if (!raw || !key || h.version !== 'v1' || h.algorithm !== 'hmac-sha256' || !/^[0-9a-f]{64}$/.test(h.signature ?? ''))
        return false;
    const expected = Buffer.from((0, crypto_1.createHmac)('sha256', key).update(raw).digest('hex'));
    const given = Buffer.from(h.signature);
    return expected.length === given.length && (0, crypto_1.timingSafeEqual)(expected, given);
}
let BunnyWebhookController = BunnyWebhookController_1 = class BunnyWebhookController {
    videoStatus;
    logger = new common_1.Logger(BunnyWebhookController_1.name);
    constructor(videoStatus) {
        this.videoStatus = videoStatus;
    }
    async bunnyStream(req, version, algorithm, signature) {
        const key = process.env.BUNNY_STREAM_WEBHOOK_KEY ?? '';
        if (!key)
            this.logger.warn('Bunny webhook refused: BUNNY_STREAM_WEBHOOK_KEY is not set');
        if (!bunnySignatureValid(req.rawBody, key, { version, algorithm, signature })) {
            if (key)
                this.logger.warn('Bunny webhook refused: bad or missing signature');
            throw new common_1.UnauthorizedException({ code: 'bad_signature', message: 'Signature check failed.' });
        }
        try {
            await this.videoStatus.handleWebhook((req.body ?? {}));
        }
        catch (err) {
            this.logger.error(`Bunny webhook handling failed: ${err?.message ?? err}`);
            throw err;
        }
        return { ok: true };
    }
};
exports.BunnyWebhookController = BunnyWebhookController;
__decorate([
    (0, common_1.Post)('bunny-stream'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Headers)('x-bunnystream-signature-version')),
    __param(2, (0, common_1.Headers)('x-bunnystream-signature-algorithm')),
    __param(3, (0, common_1.Headers)('x-bunnystream-signature')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, String]),
    __metadata("design:returntype", Promise)
], BunnyWebhookController.prototype, "bunnyStream", null);
exports.BunnyWebhookController = BunnyWebhookController = BunnyWebhookController_1 = __decorate([
    (0, swagger_1.ApiExcludeController)(),
    (0, common_1.Controller)('webhooks'),
    __metadata("design:paramtypes", [video_status_service_1.VideoStatusService])
], BunnyWebhookController);
//# sourceMappingURL=bunny-webhook.controller.js.map