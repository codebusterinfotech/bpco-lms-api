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
exports.LearnerCertificatesController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const learner_certificates_service_1 = require("./learner-certificates.service");
let LearnerCertificatesController = class LearnerCertificatesController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    list(u, q) {
        return this.svc.list(u.sub, q);
    }
    async download(u, certId, res) {
        const r = await this.svc.download(certId, u.sub, u.roles ?? []);
        if ('generating' in r) {
            res.status(202).json({ status: 'generating', retry_after_ms: 5000 });
            return;
        }
        res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${r.filename}"`, 'Cache-Control': 'no-store' });
        res.end(r.buffer);
    }
    async preview(u, certId, res) {
        const r = await this.svc.preview(certId, u.sub, u.roles ?? []);
        if ('generating' in r) {
            res.status(202).json({ status: 'generating', retry_after_ms: 5000 });
            return;
        }
        res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' });
        res.end(r.buffer);
    }
};
exports.LearnerCertificatesController = LearnerCertificatesController;
__decorate([
    (0, common_1.Get)(),
    (0, swagger_1.ApiOperation)({ summary: 'List my certificates' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], LearnerCertificatesController.prototype, "list", null);
__decorate([
    (0, common_1.Get)(':certId/download'),
    (0, swagger_1.ApiOperation)({ summary: 'Download my certificate PDF' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('certId')),
    __param(2, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", Promise)
], LearnerCertificatesController.prototype, "download", null);
__decorate([
    (0, common_1.Get)(':certId/preview.png'),
    (0, swagger_1.ApiOperation)({ summary: 'Certificate preview PNG' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('certId')),
    __param(2, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", Promise)
], LearnerCertificatesController.prototype, "preview", null);
exports.LearnerCertificatesController = LearnerCertificatesController = __decorate([
    (0, swagger_1.ApiTags)('learner-certificates'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('learner/certificates'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    __metadata("design:paramtypes", [learner_certificates_service_1.LearnerCertificatesService])
], LearnerCertificatesController);
//# sourceMappingURL=learner-certificates.controller.js.map