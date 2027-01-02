"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IdentityLastWorkspace1820000000000 = void 0;
class IdentityLastWorkspace1820000000000 {
    name = 'IdentityLastWorkspace1820000000000';
    async up(queryRunner) {
        await queryRunner.query(`ALTER TABLE public.identities ADD COLUMN IF NOT EXISTS last_tenant_id UUID REFERENCES public.tenants(id) ON DELETE SET NULL`);
    }
    async down(queryRunner) {
        await queryRunner.query(`ALTER TABLE public.identities DROP COLUMN IF EXISTS last_tenant_id`);
    }
}
exports.IdentityLastWorkspace1820000000000 = IdentityLastWorkspace1820000000000;
//# sourceMappingURL=1820000000000-identity-last-workspace.js.map