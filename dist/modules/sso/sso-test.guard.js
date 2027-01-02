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
Object.defineProperty(exports, "__esModule", { value: true });
exports.SsoTestPageGuard = void 0;
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const redis_service_1 = require("../../common/services/redis.service");
const sso_1 = require("../../common/sso");
const sso_limit_1 = require("./sso-limit");
let SsoTestPageGuard = class SsoTestPageGuard {
    redis;
    constructor(redis) {
        this.redis = redis;
    }
    async canActivate(context) {
        const code = (0, sso_1.ssoTestCode)();
        if (!(0, sso_1.ssoTestPage)() || !code)
            throw new common_1.NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
        const http = context.switchToHttp();
        const req = http.getRequest();
        const counter = (0, sso_1.ssoBadTestCodeCounter)(req.ip || 'unknown');
        await (0, sso_limit_1.refuseOverLimit)(this.redis, counter, http.getResponse());
        const sent = req.body?.code;
        const digest = (v) => (0, crypto_1.createHash)('sha256').update(v).digest();
        if (typeof sent !== 'string' || !(0, crypto_1.timingSafeEqual)(digest(sent.trim()), digest(code))) {
            await (0, sso_limit_1.countBadTry)(this.redis, counter);
            throw new common_1.ForbiddenException({ code: 'SSO_TEST_CODE_WRONG', message: 'This access code is not right.' });
        }
        return true;
    }
};
exports.SsoTestPageGuard = SsoTestPageGuard;
exports.SsoTestPageGuard = SsoTestPageGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [redis_service_1.RedisService])
], SsoTestPageGuard);
//# sourceMappingURL=sso-test.guard.js.map