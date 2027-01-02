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
exports.SsoTokenController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const class_validator_1 = require("class-validator");
const redis_service_1 = require("../../common/services/redis.service");
const sso_1 = require("../../common/sso");
const sso_token_1 = require("../../common/sso-token");
const sso_limit_1 = require("./sso-limit");
const sso_token_guard_1 = require("./sso-token.guard");
const sso_service_1 = require("./sso.service");
class SsoTokenDto {
    t;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(2048),
    __metadata("design:type", String)
], SsoTokenDto.prototype, "t", void 0);
let SsoTokenController = class SsoTokenController {
    sso;
    redis;
    constructor(sso, redis) {
        this.sso = sso;
        this.redis = redis;
    }
    async token(dto, req) {
        try {
            return await this.sso.tokenLogin(dto.t);
        }
        catch (err) {
            if (!(err instanceof sso_token_1.SsoTokenError))
                throw err;
            if (err.problem === 'expired') {
                throw new common_1.ForbiddenException({
                    code: 'SSO_TOKEN_EXPIRED',
                    message: "This sign-in link is too old. Open the LMS from your organisation's app again.",
                });
            }
            await (0, sso_limit_1.countBadTry)(this.redis, (0, sso_1.ssoBadTokenCounter)(req.ip || 'unknown'));
            throw new common_1.ForbiddenException({ code: 'SSO_TOKEN_INVALID', message: 'This sign-in link cannot be read.' });
        }
    }
};
exports.SsoTokenController = SsoTokenController;
__decorate([
    (0, common_1.Post)('token'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [SsoTokenDto, Object]),
    __metadata("design:returntype", Promise)
], SsoTokenController.prototype, "token", null);
exports.SsoTokenController = SsoTokenController = __decorate([
    (0, swagger_1.ApiExcludeController)(),
    (0, common_1.UseGuards)(sso_token_guard_1.SsoTokenGuard),
    (0, common_1.Controller)('sso'),
    __metadata("design:paramtypes", [sso_service_1.SsoService,
        redis_service_1.RedisService])
], SsoTokenController);
//# sourceMappingURL=sso-token.controller.js.map