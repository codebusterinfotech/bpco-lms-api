"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
const data_source_1 = __importDefault(require("./data-source"));
const tenant_migrations_1 = require("./tenant-migrations");
async function run() {
    await data_source_1.default.initialize();
    try {
        for (const mig of tenant_migrations_1.PUBLIC_MIGRATIONS) {
            await data_source_1.default.query(mig.ddl);
            console.log(`  ✅ public: ${mig.name}`);
        }
        const tenants = await data_source_1.default.query(`SELECT t.schema_name, t.subdomain
         FROM public.tenants t
         JOIN information_schema.schemata s ON s.schema_name = t.schema_name
         WHERE t.deleted_at IS NULL
         ORDER BY t.created_at`);
        const orphans = await data_source_1.default.query(`SELECT t.schema_name, t.subdomain
         FROM public.tenants t
         LEFT JOIN information_schema.schemata s ON s.schema_name = t.schema_name
         WHERE t.deleted_at IS NULL AND s.schema_name IS NULL`);
        for (const o of orphans) {
            console.warn(`  ⚠️  skip ${o.subdomain}: schema "${o.schema_name}" does not exist (stale tenant row)`);
        }
        console.log(`Migrating ${tenants.length} tenant schema(s).`);
        const failures = [];
        for (const t of tenants) {
            try {
                for (const mig of tenant_migrations_1.TENANT_MIGRATIONS) {
                    await data_source_1.default.query(mig.ddl(t.schema_name));
                }
                console.log(`  ✅ ${t.subdomain} (${t.schema_name})`);
            }
            catch (err) {
                failures.push(t.schema_name);
                console.error(`  ❌ ${t.subdomain} (${t.schema_name}): ${err.message}`);
            }
        }
        if (failures.length > 0) {
            throw new Error(`Tenant migration failed for: ${failures.join(', ')}`);
        }
        console.log('Done.');
    }
    finally {
        await data_source_1.default.destroy();
    }
}
run().catch((err) => {
    console.error('❌ tenant migration failed:', err.message ?? err);
    process.exit(1);
});
//# sourceMappingURL=migrate-tenants.js.map