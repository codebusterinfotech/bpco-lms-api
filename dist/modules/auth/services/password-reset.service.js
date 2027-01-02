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
exports.PasswordResetService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const crypto_1 = require("crypto");
const async_context_1 = require("../../../common/context/async-context");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const user_entity_1 = require("../../../entities/tenant/user.entity");
const identity_service_1 = require("../../../database/identity/identity.service");
const redis_service_1 = require("../../../common/services/redis.service");
const mail_service_1 = require("../../../common/services/mail.service");
const tenant_url_1 = require("../../../common/tenant-url");
const mail_templates_1 = require("../../../common/services/mail-templates");
const email_crypto_1 = require("../../../common/crypto/email-crypto");
const password_service_1 = require("./password.service");
const token_service_1 = require("./token.service");
const sign_in_event_service_1 = require("../../../common/services/sign-in-event.service");
const sign_in_reason_1 = require("../sign-in-reason");
const auth_constants_1 = require("../auth.constants");
let PasswordResetService = class PasswordResetService {
    tenantDb;
    redis;
    tokens;
    passwords;
    mail;
    identities;
    signInEvents;
    constructor(tenantDb, redis, tokens, passwords, mail, identities, signInEvents) {
        this.tenantDb = tenantDb;
        this.redis = redis;
        this.tokens = tokens;
        this.passwords = passwords;
        this.mail = mail;
        this.identities = identities;
        this.signInEvents = signInEvents;
    }
    async sendResetLink(userId) {
        await this.requireUser(userId);
        const identity = await this.identities.findForTenantUser(userId);
        if (!identity)
            throw new common_1.NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
        const { rawToken, expiresInMin } = await this.identities.createResetToken(identity.id);
        const ctx = (0, async_context_1.getContext)();
        const link = (0, tenant_url_1.tenantUrl)(ctx.subdomain, `/admin/reset-password?token=${rawToken}`);
        await this.mail.send({ to: identity.email, ...(0, mail_templates_1.passwordResetMail)(link, expiresInMin) });
        return { method: 'link', sentTo: (0, email_crypto_1.maskEmail)(identity.email), expiresInMin };
    }
    async sendResetOtp(userId) {
        const user = await this.requireUser(userId);
        const otp = String((0, crypto_1.randomInt)(0, 1_000_000)).padStart(6, '0');
        const payload = { hash: this.hashOtp(otp) };
        await this.redis.setEx(this.otpKey(userId), JSON.stringify(payload), auth_constants_1.PASSWORD_OTP_TTL_MIN * 60);
        await this.redis.del(this.triesKey(userId));
        await this.mail.send({ to: user.email, ...(0, mail_templates_1.passwordOtpMail)(otp, auth_constants_1.PASSWORD_OTP_TTL_MIN) });
        return { method: 'otp', sentTo: (0, email_crypto_1.maskEmail)(user.email), expiresInMin: auth_constants_1.PASSWORD_OTP_TTL_MIN };
    }
    async confirmOtp(userId, otp, newPassword) {
        const key = this.otpKey(userId);
        const raw = await this.redis.get(key);
        if (!raw) {
            await this.recordOwnChange(userId, 'failed', 'expired_code');
            throw this.otpInvalid();
        }
        const payload = JSON.parse(raw);
        const tries = await this.redis.takeTry(this.triesKey(userId), auth_constants_1.PASSWORD_OTP_TTL_MIN * 60);
        if (tries > auth_constants_1.MAX_PASSWORD_OTP_ATTEMPTS) {
            await this.redis.del(key);
            await this.recordOwnChange(userId, 'failed', 'wrong_code');
            throw this.otpInvalid();
        }
        if (payload.hash !== this.hashOtp(otp)) {
            if (tries >= auth_constants_1.MAX_PASSWORD_OTP_ATTEMPTS)
                await this.redis.del(key);
            await this.recordOwnChange(userId, 'failed', 'wrong_code');
            throw this.otpInvalid();
        }
        const failed = this.passwords.validatePolicy(newPassword);
        if (failed.length > 0) {
            await this.redis.giveBackTry(this.triesKey(userId));
            throw new common_1.BadRequestException({
                code: 'AUTH_PASSWORD_TOO_WEAK',
                message: 'Password does not meet the requirements.',
                details: { rules: failed },
            });
        }
        const identity = await this.identities.findForTenantUser(userId);
        if (!identity)
            throw this.otpInvalid();
        await this.identities.setPassword(identity.id, await this.passwords.hash(newPassword), 'password_changed_self');
        await this.redis.del(key);
        await this.redis.del(this.triesKey(userId));
        await (0, sign_in_reason_1.recordForPerson)(this.signInEvents, this.identities, identity.id, {
            event: 'password_changed',
            result: 'success',
            method: 'code',
            email: identity.email,
        });
    }
    recordOwnChange(userId, result, reason) {
        return this.signInEvents.record({ event: 'password_changed', result, reason, method: 'code', userId });
    }
    triesKey(userId) {
        return `${this.otpKey(userId)}:tries`;
    }
    otpKey(userId) {
        return `${auth_constants_1.PASSWORD_OTP_KEY_PREFIX}${(0, async_context_1.getContext)().tenantId ?? 'unknown'}:${userId}`;
    }
    hashOtp(otp) {
        return (0, crypto_1.createHash)('sha256').update(otp.trim()).digest('hex');
    }
    async requireUser(userId) {
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id: userId, deletedAt: (0, typeorm_1.IsNull)() } }));
        if (!user)
            throw new common_1.NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
        return user;
    }
    otpInvalid() {
        return new common_1.BadRequestException({
            code: 'AUTH_OTP_INVALID',
            message: 'That code is not valid or has expired. Request a new one.',
        });
    }
};
exports.PasswordResetService = PasswordResetService;
exports.PasswordResetService = PasswordResetService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        redis_service_1.RedisService,
        token_service_1.TokenService,
        password_service_1.PasswordService,
        mail_service_1.MailService,
        identity_service_1.IdentityService,
        sign_in_event_service_1.SignInEventService])
], PasswordResetService);
//# sourceMappingURL=password-reset.service.js.map