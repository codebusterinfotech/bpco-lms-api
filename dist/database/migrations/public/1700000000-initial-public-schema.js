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
exports.InitialPublicSchema1700000000000 = void 0;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
class InitialPublicSchema1700000000000 {
    name = 'InitialPublicSchema1700000000000';
    async up(queryRunner) {
        const ddlPath = path.join(process.cwd(), 'sql', 'public-schema.sql');
        const ddl = fs.readFileSync(ddlPath, 'utf-8');
        await queryRunner.query(ddl);
    }
    async down(queryRunner) {
        const tables = [
            'sandbox_signups',
            'demo_signups',
            'certificate_registry',
            'notification_templates',
            'notification_event_types',
            'platform_audit_logs',
            'system_config',
            'platform_settings',
            'invoice_payments',
            'invoices',
            'billing_overrides',
            'tenant_subscriptions',
            'plans',
            'super_admin_sessions',
            'super_admins',
            'user_directory',
            'subdomain_reservations',
            'tenants',
        ];
        for (const t of tables) {
            await queryRunner.query(`DROP TABLE IF EXISTS public."${t}" CASCADE`);
        }
    }
}
exports.InitialPublicSchema1700000000000 = InitialPublicSchema1700000000000;
//# sourceMappingURL=1700000000-initial-public-schema.js.map