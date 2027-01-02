"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReservedNames1770000000000 = void 0;
const workspace_names_1 = require("../../../common/workspace-names");
class ReservedNames1770000000000 {
    name = 'ReservedNames1770000000000';
    async up(queryRunner) {
        await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.reserved_names (
        name            VARCHAR(30) PRIMARY KEY,
        name_group      VARCHAR(10) NOT NULL CHECK (name_group IN ('system','brand','abuse')),
        match_anywhere  BOOLEAN NOT NULL DEFAULT false,
        note            TEXT,
        added_by        VARCHAR(100) NOT NULL DEFAULT 'seed',
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
        const rows = [
            ...workspace_names_1.SYSTEM_NAMES.map((n) => [n, 'system', false, null]),
            ...workspace_names_1.BRAND_NAMES.map((n) => [n, 'brand', false, null]),
            ...workspace_names_1.ABUSE_BRANDS.map((n) => [n, 'abuse', false, 'famous brand']),
            ...workspace_names_1.OFFENSIVE_WORDS.map((w) => [w.word, 'abuse', w.anywhere, 'offensive']),
        ];
        for (const [n, g, anywhere, note] of rows) {
            await queryRunner.query(`INSERT INTO public.reserved_names (name, name_group, match_anywhere, note) VALUES ($1, $2, $3, $4)
         ON CONFLICT (name) DO NOTHING`, [n, g, anywhere, note]);
        }
    }
    async down(queryRunner) {
        await queryRunner.query(`DROP TABLE IF EXISTS public.reserved_names`);
    }
}
exports.ReservedNames1770000000000 = ReservedNames1770000000000;
//# sourceMappingURL=1770000000000-reserved-names.js.map