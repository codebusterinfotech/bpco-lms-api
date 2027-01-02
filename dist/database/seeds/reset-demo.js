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
const EXTRA_TABLES = [
    'public.certificate_registry',
    'public.certificate_verification_index',
    'public.certificate_id_counters',
    'public.identity_password_reset_tokens',
    'public.identity_logins',
    'public.identities',
];
async function run() {
    const dbName = process.env.DATABASE_NAME ?? '';
    if (!dbName || process.env.SEED_RESET_CONFIRM !== dbName) {
        console.error('Refusing to wipe anything.\n' +
            `   This seed deletes every tenant in '${dbName || '(DATABASE_NAME unset)'}' on ` +
            `${process.env.DATABASE_HOST ?? '?'}.\n` +
            `   Re-run as:  SEED_RESET_CONFIRM=${dbName || '<database name>'} npm run seed:reset-demo`);
        process.exit(1);
    }
    if (process.env.NODE_ENV === 'production' && process.env.SEED_RESET_ALLOW_PROD !== '1') {
        console.error('NODE_ENV=production. This seed destroys every tenant.\n' +
            '   If that is genuinely what you want, set SEED_RESET_ALLOW_PROD=1 as well.');
        process.exit(1);
    }
    const subdomain = (process.env.SEED_RESET_SUBDOMAIN || 'demo-box').toLowerCase();
    const password = process.env.SEED_RESET_PASSWORD || '123456';
    const adminEmail = (0, email_crypto_1.normalizeEmail)(process.env.SEED_RESET_ADMIN_EMAIL || 'admin@gmail.com');
    const learnerEmail = (0, email_crypto_1.normalizeEmail)(process.env.SEED_RESET_LEARNER_EMAIL || 'learner@gmail.com');
    const failed = new password_service_1.PasswordService().validatePolicy(password);
    if (failed.length > 0) {
        console.warn(`WARNING: '${password}' fails the app's own password policy (${failed.join(', ')}).\n` +
            '   Login accepts it, but neither account can re-set it to the same value\n' +
            '   through Forgot Password. Fine for a demo box, not for anything real.\n');
    }
    const app = await core_1.NestFactory.createApplicationContext(app_module_1.AppModule, {
        logger: ['error', 'warn'],
    });
    try {
        const ds = app.get(typeorm_1.DataSource);
        const schemas = (await ds.query(`SELECT schema_name FROM information_schema.schemata
       WHERE starts_with(schema_name, 'tenant_')`));
        for (const row of schemas) {
            await ds.query(`DROP SCHEMA IF EXISTS "${row.schema_name}" CASCADE`);
        }
        const names = schemas.map((r) => r.schema_name).join(', ');
        console.log(`Dropped ${schemas.length} tenant schema(s)${names ? `: ${names}` : ''}`);
        await ds.query('TRUNCATE public.tenants CASCADE');
        await ds.query(`TRUNCATE ${EXTRA_TABLES.join(', ')} CASCADE`);
        console.log('Cleared tenants + dependent public rows (catalog and migrations kept).');
        const passwordHash = await bcrypt.hash(password, 10);
        const tenant = await app.get(tenant_provisioning_service_1.TenantProvisioningService).provision({
            subdomain,
            name: `${subdomain[0].toUpperCase()}${subdomain.slice(1)} Workspace`,
            kind: 'paid',
            authMode: 'both',
            firstAdminEmail: adminEmail,
            firstAdminName: 'Admin User',
            firstAdminPasswordHash: passwordHash,
        });
        console.log(`Provisioned tenant '${tenant.subdomain}' with admin ${adminEmail}.`);
        const s = `"${tenant.schemaName}"`;
        const learnerHash = (0, email_crypto_1.emailHash)(learnerEmail);
        const learnerIdentityId = await (0, identity_seed_util_1.upsertSeedIdentity)(ds, learnerEmail, passwordHash);
        const inserted = (await ds.query(`INSERT INTO ${s}.users (email_hash, email_enc, name, status, identity_id)
       VALUES ($1, $2, $3, 'active', $4) RETURNING id`, [learnerHash, (0, email_crypto_1.encryptEmail)(learnerEmail), 'Learner Demo', learnerIdentityId]));
        const learnerId = inserted[0].id;
        await ds.query(`INSERT INTO ${s}.user_roles (user_id, role) VALUES ($1, 'learner')`, [
            learnerId,
        ]);
        await ds.query(`INSERT INTO public.user_directory (email_hash, email_enc, tenant_id, tenant_user_id, status, identity_id)
       VALUES ($1, $2, $3, $4, 'active', $5)`, [learnerHash, (0, email_crypto_1.encryptEmail)(learnerEmail), tenant.id, learnerId, learnerIdentityId]);
        console.log(`Created learner ${learnerEmail}.`);
        console.log(`\nFresh '${subdomain}' workspace - log in at https://${subdomain}.localtest.me\n` +
            `   ${adminEmail.padEnd(20)} / ${password}   (tenant_admin)\n` +
            `   ${learnerEmail.padEnd(20)} / ${password}   (learner)`);
    }
    finally {
        await app.close();
    }
}
run().catch((err) => {
    console.error('reset-demo failed:', err);
    process.exit(1);
});
//# sourceMappingURL=reset-demo.js.map