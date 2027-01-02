"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReserveTechNames1870000000000 = void 0;
const workspace_names_1 = require("../../../common/workspace-names");
const NOTE = 'technical / third-party word (2026-10-30)';
class ReserveTechNames1870000000000 {
    name = 'ReserveTechNames1870000000000';
    async up(queryRunner) {
        for (const n of workspace_names_1.TECH_RESERVED_NAMES) {
            await queryRunner.query(`INSERT INTO public.reserved_names (name, name_group, match_anywhere, note) VALUES ($1, 'system', false, $2)
         ON CONFLICT (name) DO NOTHING`, [n, NOTE]);
        }
    }
    async down(queryRunner) {
        await queryRunner.query(`DELETE FROM public.reserved_names WHERE note = $1 AND added_by = 'seed'`, [NOTE]);
    }
}
exports.ReserveTechNames1870000000000 = ReserveTechNames1870000000000;
//# sourceMappingURL=1870000000000-reserve-tech-names.js.map