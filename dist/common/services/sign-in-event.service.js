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
var SignInEventService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.SignInEventService = void 0;
const common_1 = require("@nestjs/common");
const net_1 = require("net");
const async_context_1 = require("../context/async-context");
const email_crypto_1 = require("../crypto/email-crypto");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
let SignInEventService = SignInEventService_1 = class SignInEventService {
    tenantDb;
    logger = new common_1.Logger(SignInEventService_1.name);
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async record(entry, schema) {
        try {
            if (schema)
                await this.tenantDb.runInSchema(schema, (m) => this.insert(m, entry));
            else
                await this.tenantDb.runInTenant((m) => this.insert(m, entry));
        }
        catch (err) {
            this.logger.error(`sign-in event write failed: ${err.message}`);
        }
    }
    async recordWith(manager, entry) {
        try {
            await this.insert(manager, entry);
        }
        catch (err) {
            this.logger.error(`sign-in event write failed: ${err.message}`);
        }
    }
    async recordInEach(entry, userIdBySchema) {
        for (const { schema, userId } of userIdBySchema) {
            await this.record({ ...entry, userId }, schema);
        }
    }
    async recordPlatform(entry) {
        try {
            const v = this.values(entry);
            await this.tenantDb.runInSchema('public', (m) => m.query(`INSERT INTO public.platform_sign_in_events
             (email_masked, email_hash, event, result, reason, method, source, ip_address, user_agent, details)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [v.emailMasked, v.emailHash, entry.event, entry.result, entry.reason ?? null, entry.method ?? null, entry.source ?? null, v.ip, v.userAgent, v.details]));
        }
        catch (err) {
            this.logger.error(`platform sign-in event write failed: ${err.message}`);
        }
    }
    async insert(m, e) {
        const v = this.values(e);
        await m.query(`INSERT INTO sign_in_events
         (user_id, email_masked, email_hash, event, result, reason, method, source, attempt_no, session_id, ip_address, user_agent, details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [
            e.userId ?? null,
            v.emailMasked,
            v.emailHash,
            e.event,
            e.result,
            e.reason ?? null,
            e.method ?? null,
            e.source ?? null,
            e.attemptNo ?? null,
            e.sessionId ?? null,
            v.ip,
            v.userAgent,
            v.details,
        ]);
    }
    values(e) {
        const ctx = async_context_1.requestContext.getStore();
        const ip = e.ip ?? ctx?.ip ?? null;
        const email = e.email?.trim().toLowerCase() || null;
        return {
            emailMasked: email ? (0, email_crypto_1.maskEmail)(email) : null,
            emailHash: email ? (0, email_crypto_1.emailHash)(email) : null,
            ip: ip && (0, net_1.isIP)(ip) ? ip : null,
            userAgent: (e.userAgent ?? ctx?.userAgent ?? null)?.slice(0, 500) ?? null,
            details: e.details ? JSON.stringify(e.details) : null,
        };
    }
};
exports.SignInEventService = SignInEventService;
exports.SignInEventService = SignInEventService = SignInEventService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], SignInEventService);
//# sourceMappingURL=sign-in-event.service.js.map