"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CertificatesWaitingNotified1890000000000 = void 0;
class CertificatesWaitingNotified1890000000000 {
    name = 'CertificatesWaitingNotified1890000000000';
    async up(queryRunner) {
        await queryRunner.query(`ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS certificates_waiting_notified_at TIMESTAMPTZ`);
    }
    async down(queryRunner) {
        await queryRunner.query(`ALTER TABLE public.tenants DROP COLUMN IF EXISTS certificates_waiting_notified_at`);
    }
}
exports.CertificatesWaitingNotified1890000000000 = CertificatesWaitingNotified1890000000000;
//# sourceMappingURL=1890000000000-certificates-waiting-notified.js.map