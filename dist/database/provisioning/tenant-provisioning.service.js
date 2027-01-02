"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var TenantProvisioningService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.TenantProvisioningService = void 0;
const workspace_names_1 = require("../../common/workspace-names");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const email_crypto_1 = require("../../common/crypto/email-crypto");
const tenant_migrations_1 = require("../tenant-migrations");
const identity_service_1 = require("../identity/identity.service");
let TenantProvisioningService = TenantProvisioningService_1 = class TenantProvisioningService {
    ds;
    identities;
    logger = new common_1.Logger(TenantProvisioningService_1.name);
    constructor(ds, identities) {
        this.ds = ds;
        this.identities = identities;
    }
    static schemaNameFor(subdomain) {
        return (0, workspace_names_1.schemaNameFor)(subdomain);
    }
    async provision(input) {
        const subdomain = input.subdomain.toLowerCase();
        const schemaName = TenantProvisioningService_1.schemaNameFor(subdomain);
        return this.ds.transaction(async (manager) => {
            const check = await (0, workspace_names_1.checkWorkspaceName)(manager, subdomain);
            if (!check.ok) {
                throw new common_1.ConflictException({ code: `NAME_${check.code}`, message: check.message, details: { name: check.name } });
            }
            const tenant = manager.create(tenant_entity_1.Tenant, {
                name: input.name,
                subdomain,
                schemaName,
                kind: input.kind,
                status: input.status ?? 'active',
                trialEndsAt: input.status === 'trial' ? input.trialEndsAt ?? null : null,
                orderId: input.orderId ?? null,
                planId: input.planId ?? null,
                authMode: input.authMode ?? 'both',
                expiresAt: input.expiresAt ?? null,
                deletesAt: input.kind === 'sandbox' && input.expiresAt
                    ? new Date(input.expiresAt.getTime() + 24 * 60 * 60 * 1000)
                    : null,
            });
            await manager.save(tenant);
            if (tenant.planId) {
                await manager.query(`UPDATE public.tenants t SET max_users = NULLIF(p.max_users, 0), storage_gb = NULLIF(p.storage_gb, 0)
             FROM public.plans p WHERE p.id = $2 AND t.id = $1`, [tenant.id, tenant.planId]);
            }
            if (input.limits) {
                await manager.query(`UPDATE public.tenants SET max_users = $2, storage_gb = $3, features = $4 WHERE id = $1`, [tenant.id, input.limits.maxUsers, input.limits.storageGb, JSON.stringify(input.limits.features ?? {})]);
            }
            await manager.query(`CREATE SCHEMA "${schemaName}"`);
            const ddlPath = path.join(process.cwd(), 'sql', 'tenant-schema-template.sql');
            const ddl = fs
                .readFileSync(ddlPath, 'utf-8')
                .replace(/tenant_template/g, schemaName);
            await manager.query(ddl);
            await (0, tenant_migrations_1.applyTenantMigrations)(manager, schemaName);
            await manager.query(`UPDATE public.tenants SET certificate_prefix = ${tenant_migrations_1.CERTIFICATE_PREFIX_SQL} WHERE id = $1`, [tenant.id]);
            await manager.query(`SET LOCAL search_path TO "${schemaName}", public`);
            await manager.query(`INSERT INTO tenant_settings (auth_mode, registered_name) VALUES ($1, $2)`, [input.authMode ?? 'both', input.name]);
            const steps = [
                'upload_logo',
                'set_color',
                'config_auth',
                'create_dept',
                'invite_users',
                'build_course',
                'first_enrol',
            ];
            for (const stepKey of steps) {
                await manager.query(`INSERT INTO tenant_onboarding (step_key) VALUES ($1)`, [stepKey]);
            }
            await manager.query(`
        INSERT INTO tenant_notification_settings (event_key, in_app_enabled, email_enabled)
        SELECT
          event_key,
          ('in_app' = ANY(SELECT jsonb_array_elements_text(default_channels)))::boolean,
          ('email'  = ANY(SELECT jsonb_array_elements_text(default_channels)))::boolean
        FROM public.notification_event_types
      `);
            const adminEmail = (0, email_crypto_1.normalizeEmail)(input.firstAdminEmail);
            const found = await this.identities.findOrCreate(manager, adminEmail, input.firstAdminPasswordHash ?? null);
            const identity = found.created ? found.identity : await this.identities.clearUnprovenLogin(manager, found.identity);
            if (!found.created && !identity.passwordHash && input.firstAdminPasswordHash) {
                await this.identities.setPasswordInTransaction(manager, identity.id, input.firstAdminPasswordHash);
            }
            const userRows = await manager.query(`INSERT INTO users (email_hash, email_enc, name, status, identity_id)
         VALUES ($1, $2, $3, 'active', $4) RETURNING id`, [(0, email_crypto_1.emailHash)(adminEmail), (0, email_crypto_1.encryptEmail)(adminEmail), input.firstAdminName, identity.id]);
            const firstAdminUserId = userRows[0].id;
            await manager.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'tenant_admin'), ($1, 'learner')`, [firstAdminUserId]);
            await manager.query(`INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
         VALUES ($1, $2, $3, $4, 'active', $5)`, [(0, email_crypto_1.emailHash)(adminEmail), (0, email_crypto_1.encryptEmail)(adminEmail), tenant.id, firstAdminUserId, identity.id]);
            this.logger.log(`Provisioned tenant '${subdomain}' (schema ${schemaName}, admin ${(0, email_crypto_1.maskEmail)(adminEmail)})`);
            return tenant;
        });
    }
};
exports.TenantProvisioningService = TenantProvisioningService;
exports.TenantProvisioningService = TenantProvisioningService = TenantProvisioningService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectDataSource)('default')),
    __metadata("design:paramtypes", [typeorm_2.DataSource,
        identity_service_1.IdentityService])
], TenantProvisioningService);
//# sourceMappingURL=tenant-provisioning.service.js.map