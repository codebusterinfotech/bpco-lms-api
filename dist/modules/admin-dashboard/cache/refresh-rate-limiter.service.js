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
exports.RefreshRateLimiterService = void 0;
const common_1 = require("@nestjs/common");
const redis_service_1 = require("../../../common/services/redis.service");
let RefreshRateLimiterService = class RefreshRateLimiterService {
    redis;
    WINDOW_SECONDS = 60;
    MAX_REQUESTS = 6;
    constructor(redis) {
        this.redis = redis;
    }
    async check(adminUserId) {
        const key = `dashboard_refresh_rate:${adminUserId}`;
        try {
            const count = await this.redis.incr(key);
            if (count === 1)
                await this.redis.expire(key, this.WINDOW_SECONDS);
            return { allowed: count <= this.MAX_REQUESTS, retryAfterSeconds: this.WINDOW_SECONDS };
        }
        catch {
            return { allowed: true, retryAfterSeconds: 0 };
        }
    }
};
exports.RefreshRateLimiterService = RefreshRateLimiterService;
exports.RefreshRateLimiterService = RefreshRateLimiterService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [redis_service_1.RedisService])
], RefreshRateLimiterService);
//# sourceMappingURL=refresh-rate-limiter.service.js.map