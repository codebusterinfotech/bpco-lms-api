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
exports.RateLimitModule = exports.RateLimit = exports.RateLimitInterceptor = exports.RateLimitService = void 0;
exports.rateLimitSettings = rateLimitSettings;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const rxjs_1 = require("rxjs");
const async_context_1 = require("../context/async-context");
const email_crypto_1 = require("../crypto/email-crypto");
const redis_service_1 = require("../services/redis.service");
function rateLimitSettings() {
    const num = (v, fallback) => {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
    };
    const env = process.env;
    const cap = num(env.RATE_LIMIT_IP_CAP, 300);
    return {
        disabled: env.RATE_LIMITS_DISABLED === 'true' && env.NODE_ENV !== 'production',
        windowSec: num(env.RATE_LIMIT_WINDOW_MIN, 15) * 60,
        groups: {
            signin: { ipFails: num(env.RATE_LIMIT_SIGNIN_IP_FAILS, 20), perPerson: num(env.RATE_LIMIT_SIGNIN_PER_EMAIL, 10), perPersonByIp: true, cap },
            reset: { ipFails: num(env.RATE_LIMIT_RESET_IP_FAILS, 20), perPerson: num(env.RATE_LIMIT_RESET_PER_EMAIL, 5), cap },
            invite: { ipFails: num(env.RATE_LIMIT_INVITE_IP_FAILS, 30), perPerson: 0, cap },
            refresh: { ipFails: 0, perPerson: 0, cap: num(env.RATE_LIMIT_REFRESH_IP, 300) },
            verify: { ipFails: 0, perPerson: 0, cap: num(env.RATE_LIMIT_VERIFY_IP, 120) },
            password: { ipFails: num(env.RATE_LIMIT_PASSWORD_IP_FAILS, 20), perPerson: num(env.RATE_LIMIT_PASSWORD_PER_USER, 10), cap },
        },
    };
}
const RATE_LIMIT_KEY = 'rateLimitGroup';
const PREFIX = 'rl:';
let RateLimitService = class RateLimitService {
    redis;
    constructor(redis) {
        this.redis = redis;
    }
    async before(group, req, res) {
        const s = rateLimitSettings();
        if (s.disabled)
            return;
        const limits = s.groups[group];
        const ip = req.ip || 'unknown';
        await this.hit(`${PREFIX}${group}:cap:${ip}`, limits.cap, s.windowSec, res);
        if (limits.ipFails)
            await this.check(`${PREFIX}${group}:fail:${ip}`, limits.ipFails, res);
        const who = limits.perPerson ? this.person(req, !!limits.perPersonByIp) : null;
        if (who)
            await this.hit(`${PREFIX}${group}:who:${who}`, limits.perPerson, s.windowSec, res);
    }
    async failed(group, req, err) {
        const s = rateLimitSettings();
        if (s.disabled || !s.groups[group].ipFails)
            return;
        const status = err instanceof common_1.HttpException ? err.getStatus() : 500;
        if (status < 400 || status >= 500 || status === 429)
            return;
        const key = `${PREFIX}${group}:fail:${req.ip || 'unknown'}`;
        const n = await this.redis.incr(key);
        if (n === 1)
            await this.redis.expire(key, s.windowSec);
    }
    person(req, byIp) {
        const email = req.body?.email;
        if (typeof email === 'string' && email.trim()) {
            const e = `e:${(0, email_crypto_1.emailHash)(email.trim().toLowerCase())}`;
            return byIp ? `${e}:${req.ip || 'unknown'}` : e;
        }
        const userId = (0, async_context_1.getContext)().userId;
        return userId ? `u:${userId}` : null;
    }
    async hit(key, limit, windowSec, res) {
        const n = await this.redis.incr(key);
        if (n === 1)
            await this.redis.expire(key, windowSec);
        if (n > limit)
            await this.tooMany(key, res);
    }
    async check(key, limit, res) {
        if (Number((await this.redis.get(key)) ?? 0) >= limit)
            await this.tooMany(key, res);
    }
    async tooMany(key, res) {
        const ttl = Math.max(1, await this.redis.ttl(key));
        const minutes = Math.ceil(ttl / 60);
        res.setHeader('Retry-After', String(ttl));
        throw new common_1.HttpException({
            statusCode: common_1.HttpStatus.TOO_MANY_REQUESTS,
            code: 'AUTH_RATE_LIMITED',
            message: `Too many attempts, try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
            details: { retryAfterSec: ttl },
        }, common_1.HttpStatus.TOO_MANY_REQUESTS);
    }
};
exports.RateLimitService = RateLimitService;
exports.RateLimitService = RateLimitService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [redis_service_1.RedisService])
], RateLimitService);
let RateLimitInterceptor = class RateLimitInterceptor {
    reflector;
    limits;
    constructor(reflector, limits) {
        this.reflector = reflector;
        this.limits = limits;
    }
    async intercept(context, next) {
        const group = this.reflector.getAllAndOverride(RATE_LIMIT_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);
        if (!group)
            return next.handle();
        const http = context.switchToHttp();
        const req = http.getRequest();
        await this.limits.before(group, req, http.getResponse());
        return next.handle().pipe((0, rxjs_1.catchError)((err) => (0, rxjs_1.from)(this.limits.failed(group, req, err)).pipe((0, rxjs_1.switchMap)(() => (0, rxjs_1.throwError)(() => err)))));
    }
};
exports.RateLimitInterceptor = RateLimitInterceptor;
exports.RateLimitInterceptor = RateLimitInterceptor = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.Reflector,
        RateLimitService])
], RateLimitInterceptor);
const RateLimit = (group) => (0, common_1.applyDecorators)((0, common_1.SetMetadata)(RATE_LIMIT_KEY, group), (0, common_1.UseInterceptors)(RateLimitInterceptor));
exports.RateLimit = RateLimit;
let RateLimitModule = class RateLimitModule {
};
exports.RateLimitModule = RateLimitModule;
exports.RateLimitModule = RateLimitModule = __decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({
        providers: [redis_service_1.RedisService, RateLimitService, RateLimitInterceptor],
        exports: [RateLimitService, RateLimitInterceptor],
    })
], RateLimitModule);
//# sourceMappingURL=rate-limit.js.map