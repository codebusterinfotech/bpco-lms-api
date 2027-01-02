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
exports.InvitesController = void 0;
const rate_limit_1 = require("../../../common/rate-limit/rate-limit");
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const public_decorator_1 = require("../../../common/decorators/public.decorator");
const invites_service_1 = require("../services/invites.service");
const profile_dto_1 = require("../dto/profile.dto");
let InvitesController = class InvitesController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    validate(token) {
        return this.svc.validate(token);
    }
    accept(token, dto, req, res) {
        return this.svc.accept(token, dto, req, res);
    }
};
exports.InvitesController = InvitesController;
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Get)(':token'),
    (0, rate_limit_1.RateLimit)('invite'),
    (0, swagger_1.ApiOperation)({ summary: 'Validate an invite token; returns prefill info' }),
    __param(0, (0, common_1.Param)('token')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], InvitesController.prototype, "validate", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)(':token/accept'),
    (0, rate_limit_1.RateLimit)('invite'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Accept invite: set password, activate, log in' }),
    __param(0, (0, common_1.Param)('token')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, profile_dto_1.AcceptInviteDto, Object, Object]),
    __metadata("design:returntype", void 0)
], InvitesController.prototype, "accept", null);
exports.InvitesController = InvitesController = __decorate([
    (0, swagger_1.ApiTags)('invites (public)'),
    (0, common_1.Controller)('invites'),
    __metadata("design:paramtypes", [invites_service_1.InvitesService])
], InvitesController);
//# sourceMappingURL=invites.controller.js.map