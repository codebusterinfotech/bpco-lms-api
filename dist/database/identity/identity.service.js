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
var IdentityService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.IdentityService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const crypto_1 = require("crypto");
const typeorm_2 = require("typeorm");
const email_crypto_1 = require("../../common/crypto/email-crypto");
const identity_entity_1 = require("../../entities/public/identity.entity");
const identity_login_entity_1 = require("../../entities/public/identity-login.entity");
const identity_password_reset_token_entity_1 = require("../../entities/public/identity-password-reset-token.entity");
const identity_trusted_device_entity_1 = require("../../entities/public/identity-trusted-device.entity");
const auth_constants_1 = require("../../modules/auth/auth.constants");
const tenant_data_source_factory_1 = require("../tenant-data-source.factory");
let IdentityService = IdentityService_1 = class IdentityService {
    ds;
    tenantDb;
    logger = new common_1.Logger(IdentityService_1.name);
    constructor(ds, tenantDb) {
        this.ds = ds;
        this.tenantDb = tenantDb;
    }
    repo(m) {
        return (m ?? this.ds.manager).getRepository(identity_entity_1.Identity);
    }
    findByEmail(email, m) {
        return this.repo(m).findOne({ where: { emailHash: (0, email_crypto_1.emailHash)((0, email_crypto_1.normalizeEmail)(email)) } });
    }
    findById(id, m) {
        return this.repo(m).findOne({ where: { id } });
    }
    async findForTenantUser(tenantUserId) {
        const rows = await this.tenantDb.runInTenant((m) => m.query(`SELECT identity_id FROM users WHERE id = $1`, [tenantUserId]));
        const id = rows[0]?.identity_id;
        return id ? this.findById(id) : null;
    }
    async findOrCreate(m, email, passwordHash = null) {
        const norm = (0, email_crypto_1.normalizeEmail)(email);
        const existing = await this.findByEmail(norm, m);
        if (existing)
            return { identity: existing, created: false };
        const repo = this.repo(m);
        const identity = await repo.save(repo.create({
            email: norm,
            emailHash: (0, email_crypto_1.emailHash)(norm),
            passwordHash,
            passwordChangedAt: passwordHash ? new Date() : null,
        }));
        return { identity, created: true };
    }
    async clearUnprovenLogin(m, identity) {
        if (!identity.emailUnproven)
            return identity;
        const patch = {
            passwordHash: null,
            passwordChangedAt: null,
            mustChangePassword: false,
            emailUnproven: false,
            totpSecretEnc: null,
            totpEnabledAt: null,
            totpRecoveryCodes: null,
            totpLastStep: null,
            totpResetRequestedAt: null,
            totpResetAt: null,
            totpResetCancelHash: null,
        };
        await this.repo(m).update(identity.id, patch);
        await m.getRepository(identity_trusted_device_entity_1.IdentityTrustedDevice).update({ identityId: identity.id, revokedAt: (0, typeorm_2.IsNull)() }, { revokedAt: new Date() });
        for (const mem of await this.memberships(identity.id, m)) {
            await m.query(`UPDATE "${mem.schemaName}".sessions SET revoked_at = now(), revoked_reason = 'password_set_by_admin'
          WHERE user_id = $1 AND revoked_at IS NULL`, [mem.tenantUserId]);
        }
        return Object.assign(identity, patch);
    }
    async setPasswordInTransaction(m, identityId, passwordHash) {
        await this.repo(m).update(identityId, { passwordHash, passwordChangedAt: new Date() });
    }
    isLocked(identity) {
        return !!identity.lockedUntil && identity.lockedUntil > new Date();
    }
    async recordFailedPassword(identityId) {
        const result = await this.ds.query(`WITH old AS (
         SELECT id, locked_until,
                CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_login_count + 1 END AS next
           FROM public.identities WHERE id = $1 FOR UPDATE
       )
       UPDATE public.identities i SET
         failed_login_count = old.next,
         last_failed_login_at = now(),
         locked_until = CASE
           WHEN old.next >= $2 THEN now() + make_interval(mins => $3)
           WHEN old.locked_until IS NOT NULL AND old.locked_until <= now() THEN NULL
           ELSE old.locked_until END
         FROM old WHERE i.id = old.id
       RETURNING old.next AS count, (old.locked_until IS NOT NULL AND old.locked_until > now()) AS was_locked`, [identityId, auth_constants_1.MAX_FAILED_LOGINS, auth_constants_1.LOCK_DURATION_MIN]);
        const rows = (Array.isArray(result[0]) ? result[0] : result);
        const row = rows[0];
        return !!row && row.count >= auth_constants_1.MAX_FAILED_LOGINS && !row.was_locked;
    }
    async touchDevice(identityId, tokenHash) {
        const rows = await this.ds.query(`UPDATE public.identity_devices SET last_seen_at = now()
        WHERE identity_id = $1 AND token_hash = $2 RETURNING id`, [identityId, tokenHash]);
        return (Array.isArray(rows[0]) ? rows[0] : rows).length > 0;
    }
    async hasDevices(identityId) {
        const [row] = await this.ds.query(`SELECT 1 FROM public.identity_devices WHERE identity_id = $1 LIMIT 1`, [identityId]);
        return !!row;
    }
    async addDevice(identityId, tokenHash, userAgent) {
        await this.ds.query(`INSERT INTO public.identity_devices (identity_id, token_hash, user_agent) VALUES ($1, $2, $3)
       ON CONFLICT (identity_id, token_hash) DO UPDATE SET last_seen_at = now()`, [identityId, tokenHash, userAgent]);
    }
    async clearFailures(identityId) {
        await this.repo().update(identityId, { failedLoginCount: 0, lastFailedLoginAt: null });
    }
    async stampLogin(identityId) {
        await this.repo().update(identityId, {
            failedLoginCount: 0,
            lastFailedLoginAt: null,
            lastLoginAt: new Date(),
        });
    }
    async update(identityId, patch) {
        await this.repo().update(identityId, patch);
    }
    async setPassword(identityId, passwordHash, revokeReason, keepJti) {
        await this.repo().update(identityId, {
            passwordHash,
            passwordChangedAt: new Date(),
            mustChangePassword: false,
            failedLoginCount: 0,
            lastFailedLoginAt: null,
            lockedUntil: null,
        });
        await this.revokeTrustedDevices(identityId);
        await this.revokeAllSessions(identityId, revokeReason, keepJti);
    }
    async adminSetPassword(identityId, passwordHash, mustChange) {
        await this.repo().update(identityId, {
            passwordHash,
            passwordChangedAt: new Date(),
            mustChangePassword: mustChange,
            emailUnproven: true,
            failedLoginCount: 0,
            lastFailedLoginAt: null,
            lockedUntil: null,
        });
        await this.revokeTrustedDevices(identityId);
        await this.revokeAllSessions(identityId, 'password_set_by_admin');
    }
    async memberships(identityId, m) {
        const rows = await (m ?? this.ds.manager).query(`SELECT d.tenant_id, d.tenant_user_id, d.status AS membership_status,
              t.subdomain, t.schema_name, t.name AS tenant_name, t.status AS tenant_status,
              t.logo_url, t.primary_color
         FROM public.user_directory d
         JOIN public.tenants t ON t.id = d.tenant_id
        WHERE d.identity_id = $1 AND t.deleted_at IS NULL AND t.status <> 'deleted'
        ORDER BY t.name`, [identityId]);
        return rows.map((r) => ({
            tenantId: r.tenant_id,
            tenantUserId: r.tenant_user_id,
            membershipStatus: r.membership_status,
            subdomain: r.subdomain,
            schemaName: r.schema_name,
            tenantName: r.tenant_name,
            tenantStatus: r.tenant_status,
            logoUrl: r.logo_url ?? null,
            primaryColor: r.primary_color,
        }));
    }
    async memberSchemas(identityId) {
        return (await this.memberships(identityId)).map((m) => ({ schema: m.schemaName, userId: m.tenantUserId, tenantId: m.tenantId }));
    }
    async revokeAllSessions(identityId, reason, keepJti) {
        for (const mem of await this.memberships(identityId)) {
            await this.tenantDb.runInSchema(mem.schemaName, (m) => m.query(`UPDATE sessions SET revoked_at = now(), revoked_reason = $2
            WHERE user_id = $1 AND revoked_at IS NULL
              AND ($3::text IS NULL OR access_token_jti <> $3::text)`, [mem.tenantUserId, reason, keepJti ?? null]));
        }
    }
    findLogin(provider, subject, tenantId = null) {
        return this.ds.getRepository(identity_login_entity_1.IdentityLogin).findOne({
            where: { provider, subject, tenantId: tenantId ?? (0, typeorm_2.IsNull)() },
        });
    }
    loginsFor(identityId, provider) {
        return this.ds.getRepository(identity_login_entity_1.IdentityLogin).find({ where: { identityId, provider } });
    }
    async linkLogin(identityId, provider, subject, tenantId = null) {
        const repo = this.ds.getRepository(identity_login_entity_1.IdentityLogin);
        await repo.save(repo.create({ identityId, provider, subject, tenantId, lastUsedAt: new Date() }));
    }
    async touchLogin(loginId) {
        await this.ds.getRepository(identity_login_entity_1.IdentityLogin).update(loginId, { lastUsedAt: new Date() });
    }
    async createResetToken(identityId) {
        const rawToken = (0, crypto_1.randomBytes)(48).toString('hex');
        const repo = this.ds.getRepository(identity_password_reset_token_entity_1.IdentityPasswordResetToken);
        await repo.save(repo.create({
            identityId,
            tokenHash: this.hash(rawToken),
            expiresAt: new Date(Date.now() + auth_constants_1.RESET_TOKEN_TTL_MIN * 60 * 1000),
        }));
        return { rawToken, expiresInMin: auth_constants_1.RESET_TOKEN_TTL_MIN };
    }
    async consumeResetToken(rawToken) {
        const repo = this.ds.getRepository(identity_password_reset_token_entity_1.IdentityPasswordResetToken);
        const row = await repo.findOne({ where: { tokenHash: this.hash(rawToken), usedAt: (0, typeorm_2.IsNull)() } });
        if (!row || row.expiresAt < new Date())
            return null;
        const owner = await this.repo().findOne({ where: { id: row.identityId } });
        if (owner?.passwordChangedAt && row.createdAt <= owner.passwordChangedAt)
            return null;
        const burned = await repo.update({ id: row.id, usedAt: (0, typeorm_2.IsNull)() }, { usedAt: new Date() });
        if (!burned.affected)
            return null;
        const identity = await this.repo().findOne({ where: { id: row.identityId } });
        if (identity?.emailUnproven) {
            await this.clearTwoFactor(row.identityId);
            await this.repo().update(row.identityId, { emailUnproven: false });
        }
        return row.identityId;
    }
    async createTrustedDevice(identityId, tenantId, userAgent, days) {
        const rawToken = (0, crypto_1.randomBytes)(32).toString('hex');
        const maxAgeMs = days * 24 * 60 * 60 * 1000;
        const repo = this.ds.getRepository(identity_trusted_device_entity_1.IdentityTrustedDevice);
        await repo.save(repo.create({
            identityId,
            tenantId,
            tokenHash: this.hash(rawToken),
            userAgent: userAgent ? userAgent.slice(0, 500) : null,
            expiresAt: new Date(Date.now() + maxAgeMs),
        }));
        return { rawToken, maxAgeMs };
    }
    async isTrustedDevice(identityId, tenantId, rawToken) {
        if (!rawToken)
            return false;
        const repo = this.ds.getRepository(identity_trusted_device_entity_1.IdentityTrustedDevice);
        const row = await repo.findOne({
            where: { tokenHash: this.hash(rawToken), identityId, tenantId, revokedAt: (0, typeorm_2.IsNull)() },
        });
        if (!row || row.expiresAt < new Date())
            return false;
        await repo.update(row.id, { lastUsedAt: new Date() });
        return true;
    }
    async revokeTrustedDevices(identityId) {
        await this.ds
            .getRepository(identity_trusted_device_entity_1.IdentityTrustedDevice)
            .update({ identityId, revokedAt: (0, typeorm_2.IsNull)() }, { revokedAt: new Date() });
    }
    async claimTwoFactorUse(identityId, use) {
        const result = 'step' in use
            ? await this.ds.query(`UPDATE public.identities SET totp_last_step = $2
              WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2::bigint) RETURNING id`, [identityId, use.step])
            : await this.ds.query(`UPDATE public.identities SET totp_recovery_codes = $2::jsonb
              WHERE id = $1 AND totp_recovery_codes = $3::jsonb RETURNING id`, [identityId, JSON.stringify(use.codesAfter), JSON.stringify(use.codesBefore)]);
        const rows = (Array.isArray(result[0]) ? result[0] : result);
        return rows.length > 0;
    }
    async clearTwoFactor(identityId) {
        await this.repo().update(identityId, {
            totpSecretEnc: null,
            totpEnabledAt: null,
            totpRecoveryCodes: null,
            totpLastStep: null,
            totpResetRequestedAt: null,
            totpResetAt: null,
            totpResetCancelHash: null,
        });
        await this.revokeTrustedDevices(identityId);
    }
    async scheduleTwoFactorReset(identityId, waitHours) {
        const cancelToken = (0, crypto_1.randomBytes)(32).toString('hex');
        const resetAt = new Date(Date.now() + waitHours * 60 * 60 * 1000);
        await this.repo().update(identityId, {
            totpResetRequestedAt: new Date(),
            totpResetAt: resetAt,
            totpResetCancelHash: this.hash(cancelToken),
        });
        return { cancelToken, resetAt };
    }
    async cancelTwoFactorReset(cancelToken) {
        const identity = await this.repo().findOne({
            where: { totpResetCancelHash: this.hash(cancelToken), totpResetAt: (0, typeorm_2.Not)((0, typeorm_2.IsNull)()) },
        });
        if (!identity)
            return null;
        await this.repo().update(identity.id, {
            totpResetRequestedAt: null,
            totpResetAt: null,
            totpResetCancelHash: null,
        });
        return identity;
    }
    async finalizeDueReset(identity) {
        if (!identity.totpResetAt || identity.totpResetAt > new Date())
            return identity;
        await this.clearTwoFactor(identity.id);
        this.logger.log(`2FA reset completed for identity ${identity.id}`);
        return (await this.findById(identity.id)) ?? identity;
    }
    async finalizeAllDueResets(onDone) {
        const due = await this.repo().find({
            where: { totpResetAt: (0, typeorm_2.LessThanOrEqual)(new Date()) },
            select: { id: true },
        });
        for (const row of due) {
            await this.clearTwoFactor(row.id);
            if (onDone)
                await onDone(row.id);
        }
        return due.length;
    }
    async signInRequirements(tenantUserId, roles, authMethod) {
        const rows = await this.tenantDb.runInTenant((m) => m.query(`SELECT (SELECT require_admin_2fa FROM tenant_settings LIMIT 1) AS required,
                  i.totp_enabled_at AS enabled,
                  i.must_change_password AS must_change
             FROM users u
             LEFT JOIN public.identities i ON i.id = u.identity_id
            WHERE u.id = $1`, [tenantUserId]));
        const row = rows[0];
        const isAdmin = roles.some((r) => auth_constants_1.TWO_FACTOR_ADMIN_ROLES.includes(r));
        return {
            passwordChangeRequired: !!row?.must_change && authMethod !== 'google' && authMethod !== 'sso',
            twoFactorSetupRequired: isAdmin && !!row?.required && !row.enabled,
        };
    }
    async twoFactorSetupRequired(tenantUserId, roles) {
        if (!roles.some((r) => auth_constants_1.TWO_FACTOR_ADMIN_ROLES.includes(r)))
            return false;
        const rows = await this.tenantDb.runInTenant((m) => m.query(`SELECT (SELECT require_admin_2fa FROM tenant_settings LIMIT 1) AS required,
                i.totp_enabled_at AS enabled
           FROM users u
           LEFT JOIN public.identities i ON i.id = u.identity_id
          WHERE u.id = $1`, [tenantUserId]));
        const row = rows[0];
        return !!row?.required && !row.enabled;
    }
    async workspaceAdminEmails(schemaName, excludeIdentityId) {
        const rows = await this.tenantDb.runInSchema(schemaName, (m) => m.query(`SELECT DISTINCT i.email_enc
           FROM users u
           JOIN user_roles r ON r.user_id = u.id AND r.role = 'tenant_admin'
           JOIN public.identities i ON i.id = u.identity_id
          WHERE u.status = 'active' AND u.deleted_at IS NULL AND i.id <> $1`, [excludeIdentityId]));
        return rows.map((r) => (0, email_crypto_1.decryptEmailSafe)(r.email_enc)).filter(Boolean);
    }
    hash(token) {
        return (0, crypto_1.createHash)('sha256').update(token).digest('hex');
    }
};
exports.IdentityService = IdentityService;
exports.IdentityService = IdentityService = IdentityService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectDataSource)('default')),
    __metadata("design:paramtypes", [typeorm_2.DataSource,
        tenant_data_source_factory_1.TenantDataSourceService])
], IdentityService);
//# sourceMappingURL=identity.service.js.map