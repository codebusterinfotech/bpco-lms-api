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
var TwoFactorService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.TwoFactorService = void 0;
const lockout_notice_1 = require("../lockout-notice");
const captcha_service_1 = require("./captcha.service");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const crypto_1 = require("crypto");
const async_context_1 = require("../../../common/context/async-context");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const user_entity_1 = require("../../../entities/tenant/user.entity");
const identity_service_1 = require("../../../database/identity/identity.service");
const redis_service_1 = require("../../../common/services/redis.service");
const password_service_1 = require("./password.service");
const current_password_1 = require("../current-password");
const totp_service_1 = require("./totp.service");
const session_service_1 = require("./session.service");
const sign_in_event_service_1 = require("../../../common/services/sign-in-event.service");
const sign_in_reason_1 = require("../sign-in-reason");
const RECENT_SIGN_IN_MS = 15 * 60_000;
const auth_constants_1 = require("../auth.constants");
const mail_service_1 = require("../../../common/services/mail.service");
const mail_templates_1 = require("../../../common/services/mail-templates");
const email_crypto_1 = require("../../../common/crypto/email-crypto");
const tenant_url_1 = require("../../../common/tenant-url");
let TwoFactorService = TwoFactorService_1 = class TwoFactorService {
    tenantDb;
    redis;
    totp;
    passwords;
    identities;
    mail;
    captcha;
    sessions;
    signInEvents;
    logger = new common_1.Logger(TwoFactorService_1.name);
    constructor(tenantDb, redis, totp, passwords, identities, mail, captcha, sessions, signInEvents) {
        this.tenantDb = tenantDb;
        this.redis = redis;
        this.totp = totp;
        this.passwords = passwords;
        this.identities = identities;
        this.mail = mail;
        this.captcha = captcha;
        this.sessions = sessions;
        this.signInEvents = signInEvents;
    }
    async status(userId) {
        const { identity } = await this.requireIdentity(userId);
        return {
            enabled: !!identity.totpEnabledAt,
            enabledAt: identity.totpEnabledAt?.toISOString() ?? null,
            pendingSetup: !!identity.totpSecretEnc && !identity.totpEnabledAt,
            recoveryCodesRemaining: identity.totpRecoveryCodes?.length ?? 0,
            hasPassword: !!identity.passwordHash,
        };
    }
    async setup(userId, password, jti) {
        const { identity } = await this.requireIdentity(userId);
        if (identity.totpEnabledAt) {
            throw new common_1.BadRequestException({
                code: 'AUTH_2FA_ALREADY_ENABLED',
                message: 'Two-factor authentication is already on. Turn it off first to re-enrol.',
            });
        }
        if (identity.passwordHash) {
            await this.assertPassword(identity, password ?? '');
        }
        else {
            const session = await this.sessions.findActiveByJti(jti);
            if (!session || Date.now() - session.createdAt.getTime() > RECENT_SIGN_IN_MS) {
                throw new common_1.UnauthorizedException({
                    code: 'AUTH_RECENT_SIGN_IN_REQUIRED',
                    message: 'For your safety, please sign in again to set up two-factor authentication.',
                });
            }
        }
        const enrolment = await this.totp.createEnrolment(identity.email, (0, auth_constants_1.totpIssuer)());
        await this.identities.update(identity.id, { totpSecretEnc: this.totp.encryptSeed(enrolment.secret) });
        await this.recordHere(userId, identity, { event: 'two_factor_setup', result: 'success' });
        return enrolment;
    }
    async enable(userId, code) {
        const { identity } = await this.requireIdentity(userId);
        if (identity.totpEnabledAt) {
            throw new common_1.BadRequestException({
                code: 'AUTH_2FA_ALREADY_ENABLED',
                message: 'Two-factor authentication is already on.',
            });
        }
        if (!identity.totpSecretEnc) {
            throw new common_1.BadRequestException({
                code: 'AUTH_2FA_SETUP_REQUIRED',
                message: 'Start the setup before confirming a code.',
            });
        }
        const { valid, step } = await this.totp.verify(code, identity.totpSecretEnc);
        if (!valid)
            throw this.invalidCode();
        const { plain, hashed } = this.totp.generateRecoveryCodes();
        await this.identities.update(identity.id, {
            totpEnabledAt: new Date(),
            totpRecoveryCodes: hashed,
            totpLastStep: String(step),
        });
        await this.recordPerson(identity, { event: 'two_factor_enabled', result: 'success', method: 'code' });
        return { recoveryCodes: plain };
    }
    async disable(userId, password) {
        const { identity } = await this.requireIdentity(userId);
        await this.assertPassword(identity, password);
        await this.identities.clearTwoFactor(identity.id);
        await this.recordPerson(identity, { event: 'two_factor_disabled', result: 'success', method: 'password' });
    }
    async regenerateRecoveryCodes(userId, password) {
        const { identity } = await this.requireIdentity(userId);
        await this.assertPassword(identity, password);
        if (!identity.totpEnabledAt) {
            throw new common_1.BadRequestException({
                code: 'AUTH_2FA_NOT_ENABLED',
                message: 'Two-factor authentication is not enabled.',
            });
        }
        const { plain, hashed } = this.totp.generateRecoveryCodes();
        await this.identities.update(identity.id, { totpRecoveryCodes: hashed });
        await this.recordPerson(identity, { event: 'recovery_codes_new', result: 'success', method: 'password' });
        return { recoveryCodes: plain };
    }
    async createChallenge(userId, tenantId, method, keepSignedIn = true, joiningByInvite = false, signIn) {
        const challengeToken = (0, crypto_1.randomBytes)(32).toString('base64url');
        const payload = {
            userId,
            tenantId,
            method,
            keep: keepSignedIn,
            ...(joiningByInvite ? { joiningByInvite } : {}),
            ...(signIn ? { signIn } : {}),
        };
        await this.redis.setEx(auth_constants_1.TWO_FACTOR_KEY_PREFIX + challengeToken, JSON.stringify(payload), auth_constants_1.TWO_FACTOR_TTL_SEC);
        return { challengeToken, expiresInSec: auth_constants_1.TWO_FACTOR_TTL_SEC };
    }
    async verifyChallenge(challengeToken, code) {
        const key = auth_constants_1.TWO_FACTOR_KEY_PREFIX + challengeToken;
        const raw = await this.redis.get(key);
        if (!raw)
            throw this.challengeInvalid();
        const payload = JSON.parse(raw);
        const ctx = (0, async_context_1.getContext)();
        if (ctx.tenantId && payload.tenantId !== ctx.tenantId)
            throw this.challengeInvalid();
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id: payload.userId, deletedAt: (0, typeorm_1.IsNull)() } }));
        const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
        if (!user || !identity || !identity.totpEnabledAt || !identity.totpSecretEnc) {
            await this.redis.del(key);
            throw this.challengeInvalid();
        }
        const refuseLocked = async () => {
            await this.redis.del(key);
            await this.recordHere(user.id, identity, { event: 'two_factor_verify', result: 'failed', reason: 'locked' });
            return new common_1.ForbiddenException({
                code: 'AUTH_ACCOUNT_LOCKED',
                message: 'Your account is locked. Contact your administrator.',
            });
        };
        if (user.status === 'deactivated' ||
            user.status === 'locked' ||
            identity.status === 'disabled' ||
            this.identities.isLocked(identity)) {
            throw await refuseLocked();
        }
        const tries = await this.redis.takeTry(this.triesKey(key), auth_constants_1.TWO_FACTOR_TTL_SEC);
        if (tries > auth_constants_1.MAX_TWO_FACTOR_ATTEMPTS) {
            await this.redis.del(key);
            throw this.challengeInvalid();
        }
        const personKey = `${auth_constants_1.TWO_FACTOR_PERSON_TRIES_PREFIX}${identity.id}:${identity.passwordChangedAt?.getTime() ?? 0}`;
        if ((await this.redis.takeTry(personKey, auth_constants_1.LOCK_DURATION_MIN * 60)) > auth_constants_1.MAX_FAILED_LOGINS)
            throw await refuseLocked();
        const cleaned = code.replace(/\s/g, '');
        let accepted = false;
        let codeKind = /^\d{6}$/.test(cleaned) ? 'code' : 'recovery_code';
        const usedCode = async () => {
            await this.registerFailedAttempt(key, tries);
            await this.recordHere(user.id, identity, { event: 'two_factor_verify', result: 'failed', reason: 'wrong_code', method: codeKind });
            return this.invalidCode();
        };
        const { valid, step } = await this.totp.verify(cleaned, identity.totpSecretEnc);
        if (valid) {
            codeKind = 'code';
            if (identity.totpLastStep && Number(identity.totpLastStep) >= step)
                throw await usedCode();
            if (!(await this.identities.claimTwoFactorUse(identity.id, { step: String(step) })))
                throw await usedCode();
            accepted = true;
        }
        else {
            const before = identity.totpRecoveryCodes ?? [];
            const remaining = this.totp.consumeRecoveryCode(cleaned, before);
            if (remaining) {
                codeKind = 'recovery_code';
                if (!(await this.identities.claimTwoFactorUse(identity.id, { codesBefore: before, codesAfter: remaining })))
                    throw await usedCode();
                accepted = true;
                this.logger.warn(`Recovery code used for identity ${identity.id}; ${remaining.length} left.`);
            }
        }
        if (!accepted) {
            await this.registerFailedAttempt(key, tries);
            await this.recordHere(user.id, identity, {
                event: 'two_factor_verify',
                result: 'failed',
                reason: 'wrong_code',
                method: codeKind,
                attemptNo: (0, sign_in_reason_1.nextAttemptNo)(identity),
            });
            if (await this.identities.recordFailedPassword(identity.id)) {
                await this.redis.del(key);
                await this.recordPerson(identity, { event: 'account_locked', result: 'success', method: codeKind });
                await (0, lockout_notice_1.sendLockoutNotice)(this.mail, identity.email);
            }
            throw this.invalidCode();
        }
        await this.redis.del(key);
        await this.redis.del(this.triesKey(key));
        await this.redis.del(personKey);
        await this.recordHere(user.id, identity, { event: 'two_factor_verify', result: 'success', method: codeKind });
        return {
            user,
            method: payload.method ?? 'password',
            keepSignedIn: payload.keep ?? true,
            joiningByInvite: payload.joiningByInvite === true,
            signIn: payload.signIn ?? { method: payload.method ?? 'password', source: 'workspace' },
        };
    }
    async requestReset(email, password, ip, captchaToken) {
        const generic = { message: 'If the details are correct, we have emailed you a code.' };
        const normEmail = email.trim().toLowerCase();
        await this.captcha.assertPassed(normEmail, ip, captchaToken);
        const identity = await this.resetCandidate(email);
        if (!identity || !identity.passwordHash || this.identities.isLocked(identity))
            return generic;
        if (!(await this.passwords.compare(password, identity.passwordHash))) {
            await this.captcha.recordFailure(normEmail, ip);
            if (await this.identities.recordFailedPassword(identity.id))
                await (0, lockout_notice_1.sendLockoutNotice)(this.mail, identity.email);
            return generic;
        }
        await this.captcha.clearFailures(normEmail, ip);
        if (!identity.totpEnabledAt)
            return generic;
        const code = String((0, crypto_1.randomInt)(0, 1_000_000)).padStart(6, '0');
        const codeKey = auth_constants_1.TWO_FACTOR_RESET_OTP_PREFIX + identity.id;
        await this.redis.setEx(codeKey, JSON.stringify({ hash: this.sha(code) }), auth_constants_1.PASSWORD_OTP_TTL_MIN * 60);
        await this.redis.del(this.triesKey(codeKey));
        await this.mail.send({ to: identity.email, ...(0, mail_templates_1.twoFactorResetCodeMail)(code, auth_constants_1.PASSWORD_OTP_TTL_MIN) });
        void this.recordPerson(identity, { event: 'two_factor_reset_requested', result: 'success', method: 'password' });
        return generic;
    }
    async confirmReset(email, code) {
        const identity = await this.resetCandidate(email);
        const key = identity ? auth_constants_1.TWO_FACTOR_RESET_OTP_PREFIX + identity.id : '';
        const raw = identity ? await this.redis.get(key) : null;
        if (!identity || !raw)
            throw this.resetCodeInvalid();
        const payload = JSON.parse(raw);
        const tries = await this.redis.takeTry(this.triesKey(key), auth_constants_1.PASSWORD_OTP_TTL_MIN * 60);
        if (tries > auth_constants_1.MAX_PASSWORD_OTP_ATTEMPTS) {
            await this.redis.del(key);
            throw this.resetCodeInvalid();
        }
        if (payload.hash !== this.sha(code.trim())) {
            if (tries >= auth_constants_1.MAX_PASSWORD_OTP_ATTEMPTS)
                await this.redis.del(key);
            throw this.resetCodeInvalid();
        }
        await this.redis.del(key);
        await this.redis.del(this.triesKey(key));
        const { cancelToken, resetAt } = await this.identities.scheduleTwoFactorReset(identity.id, (0, auth_constants_1.twoFactorSettings)().resetWaitHours);
        await this.recordPerson(identity, {
            event: 'two_factor_reset_confirmed',
            result: 'success',
            method: 'code',
            details: { resetAt: resetAt.toISOString() },
        });
        const ctx = (0, async_context_1.getContext)();
        const cancelLink = (0, tenant_url_1.tenantUrl)(ctx.subdomain, `/2fa-reset/cancel?token=${cancelToken}`);
        await this.mail.send({ to: identity.email, ...(0, mail_templates_1.twoFactorResetScheduledMail)(cancelLink, resetAt) });
        await this.notifyAdmins(identity, (workspace) => (0, mail_templates_1.twoFactorResetAdminNoticeMail)((0, email_crypto_1.maskEmail)(identity.email), workspace, resetAt));
        return { resetAt: resetAt.toISOString() };
    }
    async cancelReset(token) {
        const identity = await this.identities.cancelTwoFactorReset(token);
        if (!identity) {
            throw new common_1.BadRequestException({
                code: 'AUTH_2FA_RESET_TOKEN_INVALID',
                message: 'This cancel link is invalid, already used, or the reset has completed.',
            });
        }
        await this.recordPerson(identity, { event: 'two_factor_reset_cancelled', result: 'success', method: 'link' });
        return { cancelled: true };
    }
    async approvePendingReset(email) {
        const identity = await this.identities.findByEmail(email);
        if (!identity)
            throw new common_1.NotFoundException({ code: 'IDENTITY_NOT_FOUND', message: 'No login with this email.' });
        if (!identity.totpResetAt) {
            throw new common_1.ConflictException({ code: 'NO_PENDING_RESET', message: 'This person has no pending two-factor reset.' });
        }
        await this.removeNow(identity, 'approved early by ElevityHub support');
        await this.recordPerson(identity, { event: 'two_factor_reset_approved', result: 'success' });
        return identity;
    }
    async recordResetDone(identityId) {
        const identity = await this.identities.findById(identityId).catch(() => null);
        await (0, sign_in_reason_1.recordForPerson)(this.signInEvents, this.identities, identityId, {
            event: 'two_factor_reset_done',
            result: 'success',
            email: identity?.email ?? null,
        });
    }
    async removeNow(identity, how) {
        await this.identities.clearTwoFactor(identity.id);
        await this.mail.send({ to: identity.email, ...(0, mail_templates_1.twoFactorRemovedMail)(how) });
    }
    async notifyAdmins(identity, build) {
        for (const mem of await this.identities.memberships(identity.id)) {
            for (const to of await this.identities.workspaceAdminEmails(mem.schemaName, identity.id)) {
                await this.mail.send({ to, ...build(mem.tenantName) });
            }
        }
    }
    async resetCandidate(email) {
        const identity = await this.identities.findByEmail(email);
        if (!identity || identity.status === 'disabled')
            return null;
        const member = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { emailHash: (0, email_crypto_1.emailHash)(email.toLowerCase()), deletedAt: (0, typeorm_1.IsNull)() } }));
        if (!member || member.status === 'deactivated' || member.identityId !== identity.id)
            return null;
        return identity;
    }
    sha(v) {
        return (0, crypto_1.createHash)('sha256').update(v).digest('hex');
    }
    resetCodeInvalid() {
        return new common_1.BadRequestException({
            code: 'AUTH_OTP_INVALID',
            message: 'That code is not valid or has expired. Request a new one.',
        });
    }
    recordHere(userId, identity, entry) {
        return this.signInEvents.record({ ...entry, userId, email: identity.email });
    }
    recordPerson(identity, entry) {
        return (0, sign_in_reason_1.recordForPerson)(this.signInEvents, this.identities, identity.id, { ...entry, email: identity.email });
    }
    async registerFailedAttempt(key, tries) {
        if (tries >= auth_constants_1.MAX_TWO_FACTOR_ATTEMPTS)
            await this.redis.del(key);
    }
    triesKey(codeKey) {
        return `${codeKey}:tries`;
    }
    async requireIdentity(userId) {
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id: userId, deletedAt: (0, typeorm_1.IsNull)() } }));
        const identity = user?.identityId ? await this.identities.findById(user.identityId) : null;
        if (!user || !identity) {
            throw new common_1.UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Authentication required.' });
        }
        return { user, identity };
    }
    async assertPassword(identity, password) {
        await (0, current_password_1.assertCurrentPassword)(this.identities, this.passwords, identity, password);
    }
    invalidCode() {
        return new common_1.BadRequestException({
            code: 'AUTH_2FA_CODE_INVALID',
            message: 'That code is not valid. Check your authenticator app and try again.',
        });
    }
    challengeInvalid() {
        return new common_1.UnauthorizedException({
            code: 'AUTH_2FA_CHALLENGE_INVALID',
            message: 'This sign-in attempt expired. Please enter your password again.',
        });
    }
};
exports.TwoFactorService = TwoFactorService;
exports.TwoFactorService = TwoFactorService = TwoFactorService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        redis_service_1.RedisService,
        totp_service_1.TotpService,
        password_service_1.PasswordService,
        identity_service_1.IdentityService,
        mail_service_1.MailService,
        captcha_service_1.CaptchaService,
        session_service_1.SessionService,
        sign_in_event_service_1.SignInEventService])
], TwoFactorService);
//# sourceMappingURL=two-factor.service.js.map