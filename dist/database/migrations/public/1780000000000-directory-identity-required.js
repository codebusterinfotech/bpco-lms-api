"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DirectoryIdentityRequired1780000000000 = void 0;
class DirectoryIdentityRequired1780000000000 {
    name = 'DirectoryIdentityRequired1780000000000';
    async up(queryRunner) {
        const [{ n }] = await queryRunner.query(`SELECT count(*)::int AS n FROM public.user_directory WHERE identity_id IS NULL`);
        if (n > 0) {
            throw new Error(`BP-1.12: ${n} user_directory row(s) have no identity_id; link them before this migration`);
        }
        await queryRunner.query(`ALTER TABLE public.user_directory ALTER COLUMN identity_id SET NOT NULL`);
    }
    async down(queryRunner) {
        await queryRunner.query(`ALTER TABLE public.user_directory ALTER COLUMN identity_id DROP NOT NULL`);
    }
}
exports.DirectoryIdentityRequired1780000000000 = DirectoryIdentityRequired1780000000000;
//# sourceMappingURL=1780000000000-directory-identity-required.js.map