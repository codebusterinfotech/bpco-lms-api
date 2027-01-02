"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReserveAcmeValidation1850000000000 = void 0;
class ReserveAcmeValidation1850000000000 {
    name = 'ReserveAcmeValidation1850000000000';
    async up(queryRunner) {
        await queryRunner.query(`INSERT INTO public.reserved_names (name, name_group, match_anywhere, note)
       VALUES ('acme-validation', 'system', false, 'DNS zone for SSL renewal (deSEC)')
       ON CONFLICT (name) DO NOTHING`);
    }
    async down() {
    }
}
exports.ReserveAcmeValidation1850000000000 = ReserveAcmeValidation1850000000000;
//# sourceMappingURL=1850000000000-reserve-acme-validation.js.map