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
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
require("dotenv/config");
const core_1 = require("@nestjs/core");
const typeorm_1 = require("typeorm");
const bcrypt = __importStar(require("bcrypt"));
const app_module_1 = require("../../app.module");
const email_crypto_1 = require("../../common/crypto/email-crypto");
const password_service_1 = require("../../modules/auth/services/password.service");
const tenant_provisioning_service_1 = require("../provisioning/tenant-provisioning.service");
const identity_seed_util_1 = require("./identity-seed.util");
async function run() {
    const subdomain = (process.env.SEED_TENANT_SUBDOMAIN ||
        process.argv[2] ||
        'dev').toLowerCase();
    const email = (0, email_crypto_1.normalizeEmail)(process.env.SEED_ADMIN_EMAIL || 'admin@gmail.com');
    const password = process.env.SEED_ADMIN_PASSWORD;
    if (!password) {
        console.error('❌ SEED_ADMIN_PASSWORD is required (no default).\n' +
            '   e.g. SEED_ADMIN_PASSWORD="$(openssl rand -base64 18)" npm run seed:admin -- ' +
            subdomain);
        process.exit(1);
    }
    const name = process.env.SEED_ADMIN_NAME || 'Admin User';
    const createTenant = process.env.SEED_ADMIN_CREATE_TENANT === '1';
    const failed = new password_service_1.PasswordService().validatePolicy(password);
    if (failed.length > 0) {
        console.warn(`⚠️  This password fails the app's own policy (${failed.join(', ')}).\n` +
            "   Login will still accept it, but the user cannot re-set it to the same\n" +
            '   value through Forgot Password. Do not use it on a live tenant.');
    }
    const app = await core_1.NestFactory.createApplicationContext(app_module_1.AppModule, {
        logger: ['error', 'warn'],
    });
    try {
        const ds = app.get(typeorm_1.DataSource);
        const lookup = async () => (await ds.query('SELECT id, schema_name FROM public.tenants WHERE subdomain = $1 AND deleted_at IS NULL LIMIT 1', [subdomain]));
        const hash = (0, email_crypto_1.emailHash)(email);
        const passwordHash = await bcrypt.hash(password, 10);
        let tenant = await lookup();
        if (!tenant.length) {
            if (!createTenant) {
                console.error(`❌ Tenant '${subdomain}' not found.
` +
                    `   Provision it first (npm run seed:tenant -- ${subdomain}), or re-run this
` +
                    '   seed with SEED_ADMIN_CREATE_TENANT=1 to have it created here.');
                process.exit(1);
            }
            await app.get(tenant_provisioning_service_1.TenantProvisioningService).provision({
                subdomain,
                name: `${subdomain[0].toUpperCase()}${subdomain.slice(1)} Workspace`,
                kind: 'paid',
                authMode: 'both',
                firstAdminEmail: email,
                firstAdminName: name,
                firstAdminPasswordHash: passwordHash,
            });
            console.log(`✅ Provisioned tenant '${subdomain}'.`);
            tenant = await lookup();
        }
        const s = `"${tenant[0].schema_name}"`;
        const tenantId = tenant[0].id;
        const existing = (await ds.query(`SELECT id FROM ${s}.users WHERE email_hash = $1 LIMIT 1`, [hash]));
        const identityId = await (0, identity_seed_util_1.upsertSeedIdentity)(ds, email, passwordHash);
        let userId;
        if (existing.length) {
            userId = existing[0].id;
            await ds.query(`UPDATE ${s}.users
         SET name = $2, status = 'active', identity_id = $3, updated_at = now()
         WHERE id = $1`, [userId, name, identityId]);
            console.log(`ℹ️  User ${email} already existed — password reset, lockout cleared.`);
        }
        else {
            const inserted = (await ds.query(`INSERT INTO ${s}.users (email_hash, email_enc, name, status, identity_id)
         VALUES ($1, $2, $3, 'active', $4) RETURNING id`, [hash, (0, email_crypto_1.encryptEmail)(email), name, identityId]));
            userId = inserted[0].id;
            console.log(`✅ Created user ${email}.`);
        }
        for (const role of ['tenant_admin', 'learner']) {
            await ds.query(`INSERT INTO ${s}.user_roles (user_id, role) VALUES ($1, $2)
         ON CONFLICT (user_id, role) DO NOTHING`, [userId, role]);
        }
        await ds.query(`INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)
       ON CONFLICT (email_hash, tenant_id)
       DO UPDATE SET tenant_user_id = EXCLUDED.tenant_user_id,
                     identity_id = EXCLUDED.identity_id,
                     status = 'active',
                     updated_at = now()`, [hash, (0, email_crypto_1.encryptEmail)(email), tenantId, userId, identityId]);
        const [, revokedCount] = (await ds.query(`UPDATE ${s}.sessions SET revoked_at = now(), revoked_reason = 'user_revoked'
       WHERE user_id = $1 AND revoked_at IS NULL`, [userId]));
        if (revokedCount > 0)
            console.log(`ℹ️  Revoked ${revokedCount} active session(s).`);
        console.log(`\n🎉 Tenant admin ready — log in at https://${subdomain}.localtest.me with ${email} / ${password}`);
    }
    finally {
        await app.close();
    }
}
run().catch((err) => {
    console.error('❌ seed-admin failed:', err);
    process.exit(1);
});
//# sourceMappingURL=seed-admin.js.map