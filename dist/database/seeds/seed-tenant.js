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
const tenant_provisioning_service_1 = require("../provisioning/tenant-provisioning.service");
async function run() {
    const subdomain = (process.env.SEED_TENANT_SUBDOMAIN ||
        process.argv[2] ||
        'dev').toLowerCase();
    const adminEmail = process.env.SEED_TENANT_ADMIN_EMAIL || `admin@${subdomain}.test`;
    const adminPassword = process.env.SEED_TENANT_ADMIN_PASSWORD;
    if (!adminPassword) {
        console.error('❌ SEED_TENANT_ADMIN_PASSWORD is required (no default).\n' +
            '   e.g. SEED_TENANT_ADMIN_PASSWORD="$(openssl rand -base64 18)" npm run seed:tenant -- dev');
        process.exit(1);
    }
    const name = process.env.SEED_TENANT_NAME ||
        `${subdomain[0].toUpperCase()}${subdomain.slice(1)} Workspace`;
    const app = await core_1.NestFactory.createApplicationContext(app_module_1.AppModule, {
        logger: ['error', 'warn'],
    });
    try {
        const ds = app.get(typeorm_1.DataSource);
        const existing = await ds.query('SELECT 1 FROM public.tenants WHERE subdomain = $1 LIMIT 1', [subdomain]);
        if (existing.length > 0) {
            console.log(`ℹ️  Tenant '${subdomain}' already exists — skipping.`);
            return;
        }
        const provisioning = app.get(tenant_provisioning_service_1.TenantProvisioningService);
        const passwordHash = await bcrypt.hash(adminPassword, 10);
        const tenant = await provisioning.provision({
            subdomain,
            name,
            kind: 'paid',
            authMode: 'both',
            firstAdminEmail: adminEmail,
            firstAdminName: 'Admin User',
            firstAdminPasswordHash: passwordHash,
        });
        console.log(`✅ Seeded tenant '${tenant.subdomain}' (schema ${tenant.schemaName}); admin ${adminEmail}`);
    }
    finally {
        await app.close();
    }
}
run().catch((err) => {
    console.error('❌ seed-tenant failed:', err);
    process.exit(1);
});
//# sourceMappingURL=seed-tenant.js.map