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
exports.SsoKeyGuard = void 0;
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const redis_service_1 = require("../../common/services/redis.service");
const sso_1 = require("../../common/sso");
const sso_limit_1 = require("./sso-limit");
let SsoKeyGuard = class SsoKeyGuard {
    redis;
    constructor(redis) {
        this.redis = redis;
    }
    async canActivate(context) {
        const key = (0, sso_1.ssoApiKey)();
        if (!key)
            throw new common_1.NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
        const http = context.switchToHttp();
        const req = http.getRequest();
        const counter = (0, sso_1.ssoBadKeyCounter)(req.ip || 'unknown');
        await (0, sso_limit_1.refuseOverLimit)(this.redis, counter, http.getResponse());
        const header = req.headers.authorization ?? '';
        const sent = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
        const digest = (v) => (0, crypto_1.createHash)('sha256').update(v).digest();
        if (!sent || !(0, crypto_1.timingSafeEqual)(digest(sent), digest(key))) {
            await (0, sso_limit_1.countBadTry)(this.redis, counter);
            throw new common_1.UnauthorizedException({ code: 'SSO_KEY_INVALID', message: 'Missing or wrong key.' });
        }
        return true;
    }
};
exports.SsoKeyGuard = SsoKeyGuard;
exports.SsoKeyGuard = SsoKeyGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [redis_service_1.RedisService])
], SsoKeyGuard);
//# sourceMappingURL=sso-key.guard.js.map