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
var CaptchaService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.CaptchaService = void 0;
const common_1 = require("@nestjs/common");
const redis_service_1 = require("../../../common/services/redis.service");
const email_crypto_1 = require("../../../common/crypto/email-crypto");
const auth_constants_1 = require("../auth.constants");
const VERIFY_URL = 'https://www.google.com/recaptcha/api/siteverify';
let CaptchaService = CaptchaService_1 = class CaptchaService {
    redis;
    logger = new common_1.Logger(CaptchaService_1.name);
    constructor(redis) {
        this.redis = redis;
    }
    get enabled() {
        return !!process.env.RECAPTCHA_SECRET_KEY;
    }
    get siteKey() {
        return process.env.RECAPTCHA_SITE_KEY || null;
    }
    get minScore() {
        const raw = Number(process.env.RECAPTCHA_MIN_SCORE);
        return Number.isFinite(raw) && raw > 0 && raw <= 1 ? raw : 0.5;
    }
    keys(email, ip) {
        return [
            `${auth_constants_1.CAPTCHA_FAIL_KEY_PREFIX}e:${(0, email_crypto_1.emailHash)(email)}`,
            `${auth_constants_1.CAPTCHA_FAIL_KEY_PREFIX}i:${ip}`,
        ];
    }
    async failureCount(email, ip) {
        const counts = await Promise.all(this.keys(email, ip).map(async (k) => Number((await this.redis.get(k)) ?? 0)));
        return Math.max(...counts);
    }
    async isRequired(email, ip) {
        if (!this.enabled)
            return false;
        return (await this.failureCount(email, ip)) >= auth_constants_1.CAPTCHA_AFTER_FAILURES;
    }
    async recordFailure(email, ip) {
        for (const k of this.keys(email, ip)) {
            const n = await this.redis.incr(k);
            if (n === 1)
                await this.redis.expire(k, auth_constants_1.CAPTCHA_FAIL_WINDOW_SEC);
        }
    }
    async clearFailures(email, ip) {
        for (const k of this.keys(email, ip))
            await this.redis.del(k);
    }
    async assertPassed(email, ip, token) {
        if (!(await this.isRequired(email, ip)))
            return;
        if (!token) {
            throw new common_1.BadRequestException({
                code: 'AUTH_CAPTCHA_REQUIRED',
                message: 'Please complete the security check and try again.',
                details: { siteKey: this.siteKey },
            });
        }
        if (!(await this.verifyToken(token, ip))) {
            throw new common_1.BadRequestException({
                code: 'AUTH_CAPTCHA_FAILED',
                message: 'The security check failed. Please try again.',
                details: { siteKey: this.siteKey },
            });
        }
    }
    async verifyToken(token, ip) {
        try {
            const body = new URLSearchParams({
                secret: process.env.RECAPTCHA_SECRET_KEY,
                response: token,
                remoteip: ip,
            });
            const res = await fetch(VERIFY_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body,
            });
            const data = (await res.json());
            if (!data.success) {
                this.logger.warn(`reCAPTCHA rejected: ${(data['error-codes'] ?? []).join(',')}`);
                return false;
            }
            return data.score === undefined || data.score >= this.minScore;
        }
        catch (err) {
            this.logger.error(`reCAPTCHA verify failed: ${err.message}`);
            return false;
        }
    }
};
exports.CaptchaService = CaptchaService;
exports.CaptchaService = CaptchaService = CaptchaService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [redis_service_1.RedisService])
], CaptchaService);
//# sourceMappingURL=captcha.service.js.map