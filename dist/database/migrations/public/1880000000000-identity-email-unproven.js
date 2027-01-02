"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IdentityEmailUnproven1880000000000 = void 0;
class IdentityEmailUnproven1880000000000 {
    name = 'IdentityEmailUnproven1880000000000';
    async up(queryRunner) {
        await queryRunner.query(`ALTER TABLE public.identities ADD COLUMN IF NOT EXISTS email_unproven BOOLEAN NOT NULL DEFAULT false`);
    }
    async down(queryRunner) {
        await queryRunner.query(`ALTER TABLE public.identities DROP COLUMN IF EXISTS email_unproven`);
    }
}
exports.IdentityEmailUnproven1880000000000 = IdentityEmailUnproven1880000000000;
//# sourceMappingURL=1880000000000-identity-email-unproven.js.map