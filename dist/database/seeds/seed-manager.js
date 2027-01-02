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
const identity_seed_util_1 = require("./identity-seed.util");
async function run() {
    const subdomain = (process.env.SEED_TENANT_SUBDOMAIN || process.argv[2] || 'dev').toLowerCase();
    const email = (process.env.SEED_MANAGER_EMAIL || 'manager@gmail.com').toLowerCase();
    const password = process.env.SEED_MANAGER_PASSWORD;
    if (!password) {
        console.error('❌ SEED_MANAGER_PASSWORD is required (no default).\n' +
            '   e.g. SEED_MANAGER_PASSWORD="$(openssl rand -base64 18)" npm run seed:manager');
        process.exit(1);
    }
    const name = process.env.SEED_MANAGER_NAME || 'Manager Demo';
    const reportCount = Math.max(0, Number(process.env.SEED_MANAGER_REPORTS ?? 4));
    const app = await core_1.NestFactory.createApplicationContext(app_module_1.AppModule, { logger: ['error', 'warn'] });
    try {
        const ds = app.get(typeorm_1.DataSource);
        const tenant = (await ds.query('SELECT schema_name FROM public.tenants WHERE subdomain = $1 AND deleted_at IS NULL LIMIT 1', [subdomain]));
        if (!tenant.length) {
            console.error(`❌ Tenant '${subdomain}' not found. Seed the tenant first (npm run seed:tenant -- ${subdomain}).`);
            process.exit(1);
        }
        const s = `"${tenant[0].schema_name}"`;
        const passwordHash = await bcrypt.hash(password, 10);
        const existing = (await ds.query(`SELECT id FROM ${s}.users WHERE email_hash = $1 LIMIT 1`, [(0, email_crypto_1.emailHash)(email)]));
        const identityId = await (0, identity_seed_util_1.upsertSeedIdentity)(ds, email, passwordHash);
        let userId;
        if (existing.length) {
            userId = existing[0].id;
            await ds.query(`UPDATE ${s}.users SET name = $2, status = 'active', identity_id = $3, updated_at = now() WHERE id = $1`, [userId, name, identityId]);
            console.log(`ℹ️  User ${email} already existed — password + name refreshed.`);
        }
        else {
            const inserted = (await ds.query(`INSERT INTO ${s}.users (email_hash, email_enc, name, status, identity_id) VALUES ($1, $2, $3, 'active', $4) RETURNING id`, [(0, email_crypto_1.emailHash)(email), (0, email_crypto_1.encryptEmail)(email), name, identityId]));
            userId = inserted[0].id;
            console.log(`✅ Created user ${email}.`);
        }
        await ds.query(`INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       SELECT $1, $2, t.id, $3, 'active', $4 FROM public.tenants t WHERE t.schema_name = $5
       ON CONFLICT (email_hash, tenant_id)
       DO UPDATE SET tenant_user_id = EXCLUDED.tenant_user_id, identity_id = EXCLUDED.identity_id,
                     status = 'active', updated_at = now()`, [(0, email_crypto_1.emailHash)(email), (0, email_crypto_1.encryptEmail)(email), userId, identityId, tenant[0].schema_name]);
        for (const role of ['manager', 'learner']) {
            await ds.query(`INSERT INTO ${s}.user_roles (user_id, role) VALUES ($1, $2) ON CONFLICT (user_id, role) DO NOTHING`, [userId, role]);
        }
        const current = (await ds.query(`SELECT count(*)::int c FROM ${s}.users WHERE manager_id = $1`, [userId]));
        if (current[0].c === 0 && reportCount > 0) {
            const assigned = (await ds.query(`UPDATE ${s}.users SET manager_id = $1, updated_at = now()
         WHERE id IN (
           SELECT id FROM ${s}.users
           WHERE status = 'active' AND id <> $1 AND manager_id IS DISTINCT FROM $1
           ORDER BY created_at
           LIMIT $2
         ) RETURNING name`, [userId, reportCount]));
            console.log(`✅ Assigned ${assigned.length} direct report(s): ${assigned.map((r) => r.name).join(', ') || '(none available)'}`);
        }
        else {
            console.log(`ℹ️  Manager already has ${current[0].c} direct report(s) — leaving as-is.`);
        }
        console.log(`\n🎉 Manager ready — log in at https://${subdomain}.localtest.me with ${email} / ${password}`);
    }
    finally {
        await app.close();
    }
}
run().catch((err) => {
    console.error('❌ seed-manager failed:', err);
    process.exit(1);
});
//# sourceMappingURL=seed-manager.js.map