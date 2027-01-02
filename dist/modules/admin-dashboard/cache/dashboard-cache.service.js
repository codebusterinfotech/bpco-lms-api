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
exports.DashboardCacheService = void 0;
const common_1 = require("@nestjs/common");
const redis_service_1 = require("../../../common/services/redis.service");
let DashboardCacheService = class DashboardCacheService {
    redis;
    TTL_SECONDS = 300;
    logger = new common_1.Logger('AdminDashboardCache');
    constructor(redis) {
        this.redis = redis;
    }
    key(tenantId) {
        return `dashboard:tenant:${tenantId}`;
    }
    async get(tenantId) {
        try {
            const raw = await this.redis.get(this.key(tenantId));
            if (!raw)
                return null;
            return JSON.parse(raw);
        }
        catch (e) {
            this.logger.warn(`Cache get failed for tenant ${tenantId}: ${e.message}`);
            return null;
        }
    }
    async set(tenantId, payload) {
        try {
            await this.redis.setEx(this.key(tenantId), JSON.stringify(payload), this.TTL_SECONDS);
        }
        catch (e) {
            this.logger.warn(`Cache set failed for tenant ${tenantId}: ${e.message}`);
        }
    }
    async delete(tenantId) {
        try {
            await this.redis.del(this.key(tenantId));
        }
        catch (e) {
            this.logger.warn(`Cache delete failed for tenant ${tenantId}: ${e.message}`);
        }
    }
};
exports.DashboardCacheService = DashboardCacheService;
exports.DashboardCacheService = DashboardCacheService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [redis_service_1.RedisService])
], DashboardCacheService);
//# sourceMappingURL=dashboard-cache.service.js.map