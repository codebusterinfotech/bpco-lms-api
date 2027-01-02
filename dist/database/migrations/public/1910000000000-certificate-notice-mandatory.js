"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CertificateNoticeMandatory1910000000000 = void 0;
class CertificateNoticeMandatory1910000000000 {
    name = 'CertificateNoticeMandatory1910000000000';
    async up(queryRunner) {
        await queryRunner.query(`UPDATE public.notification_event_types SET is_mandatory = true WHERE event_key = 'certificate_issued'`);
    }
    async down() {
    }
}
exports.CertificateNoticeMandatory1910000000000 = CertificateNoticeMandatory1910000000000;
//# sourceMappingURL=1910000000000-certificate-notice-mandatory.js.map