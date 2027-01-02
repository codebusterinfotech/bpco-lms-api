"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SyncSystemNames1790000000000 = void 0;
const workspace_names_1 = require("../../../common/workspace-names");
class SyncSystemNames1790000000000 {
    name = 'SyncSystemNames1790000000000';
    async up(queryRunner) {
        for (const n of workspace_names_1.SYSTEM_NAMES) {
            await queryRunner.query(`INSERT INTO public.reserved_names (name, name_group, match_anywhere) VALUES ($1, 'system', false)
         ON CONFLICT (name) DO NOTHING`, [n]);
        }
    }
    async down() {
    }
}
exports.SyncSystemNames1790000000000 = SyncSystemNames1790000000000;
//# sourceMappingURL=1790000000000-sync-system-names.js.map