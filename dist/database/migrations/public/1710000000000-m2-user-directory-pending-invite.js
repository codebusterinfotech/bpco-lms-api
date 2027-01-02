"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.M2UserDirectoryPendingInvite1710000000000 = void 0;
class M2UserDirectoryPendingInvite1710000000000 {
    name = 'M2UserDirectoryPendingInvite1710000000000';
    async up(queryRunner) {
        await queryRunner.query(`ALTER TABLE public.user_directory DROP CONSTRAINT IF EXISTS user_directory_status_check`);
        await queryRunner.query(`ALTER TABLE public.user_directory ADD CONSTRAINT user_directory_status_check
         CHECK (status IN ('active','locked','deactivated','pending_invite'))`);
    }
    async down(queryRunner) {
        await queryRunner.query(`ALTER TABLE public.user_directory DROP CONSTRAINT IF EXISTS user_directory_status_check`);
        await queryRunner.query(`ALTER TABLE public.user_directory ADD CONSTRAINT user_directory_status_check
         CHECK (status IN ('active','locked','deactivated'))`);
    }
}
exports.M2UserDirectoryPendingInvite1710000000000 = M2UserDirectoryPendingInvite1710000000000;
//# sourceMappingURL=1710000000000-m2-user-directory-pending-invite.js.map