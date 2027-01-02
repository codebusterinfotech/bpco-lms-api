"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var CertificateRequestsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.CertificateRequestsService = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const identity_service_1 = require("../../database/identity/identity.service");
const mail_service_1 = require("../../common/services/mail.service");
const mail_templates_1 = require("../../common/services/mail-templates");
const tenant_url_1 = require("../../common/tenant-url");
const NOBODY = '00000000-0000-0000-0000-000000000000';
const SHUTDOWN_WAIT_MS = 10_000;
let CertificateRequestsService = CertificateRequestsService_1 = class CertificateRequestsService {
    tenantDb;
    identities;
    mail;
    logger = new common_1.Logger(CertificateRequestsService_1.name);
    sending = new Set();
    constructor(tenantDb, identities, mail) {
        this.tenantDb = tenantDb;
        this.identities = identities;
        this.mail = mail;
    }
    async onModuleDestroy() {
        if (this.sending.size === 0)
            return;
        let timer;
        const cap = new Promise((r) => (timer = setTimeout(r, SHUTDOWN_WAIT_MS)));
        await Promise.race([Promise.allSettled([...this.sending]), cap]);
        clearTimeout(timer);
    }
    async record(m, enrolmentId, outcome) {
        if (outcome.status === 'none') {
            await m.query(`DELETE FROM certificate_requests WHERE enrolment_id = $1`, [enrolmentId]);
            return;
        }
        const issued = outcome.status === 'issued';
        await m.query(`INSERT INTO certificate_requests
         (enrolment_id, user_id, course_id, status, reason, last_error, tries, first_waiting_at, last_tried_at, issued_at, certificate_id)
       SELECT e.id, e.user_id, e.course_id, $2, $3, $4, 1, CASE WHEN $5 THEN NULL ELSE now() END, now(),
              CASE WHEN $5 THEN now() END, $6
         FROM enrolments e WHERE e.id = $1
       ON CONFLICT (enrolment_id) DO UPDATE SET
         status = EXCLUDED.status, reason = EXCLUDED.reason, last_error = EXCLUDED.last_error,
         tries = certificate_requests.tries + 1, last_tried_at = now(),
         first_waiting_at = CASE WHEN $5 THEN certificate_requests.first_waiting_at
                                 ELSE COALESCE(certificate_requests.first_waiting_at, now()) END,
         issued_at = EXCLUDED.issued_at, certificate_id = EXCLUDED.certificate_id, updated_at = now()`, [
            enrolmentId,
            outcome.status,
            issued ? null : outcome.reason,
            outcome.status === 'failed' ? (outcome.error ?? null)?.slice(0, 1000) ?? null : null,
            issued,
            issued ? outcome.certificateId : null,
        ]);
        if (outcome.status === 'waiting') {
            await m.query('SAVEPOINT cert_notice');
            try {
                await this.noticeAdminsOnce(m);
                await m.query('RELEASE SAVEPOINT cert_notice');
            }
            catch (err) {
                await m.query('ROLLBACK TO SAVEPOINT cert_notice');
                this.logger.warn(`certificates waiting notice failed: ${err.message}`);
            }
        }
    }
    async noticeAdminsOnce(m) {
        const result = await m.query(`UPDATE public.tenants SET certificates_waiting_notified_at = now()
        WHERE schema_name = current_schema() AND certificates_waiting_notified_at IS NULL
        RETURNING name, subdomain, schema_name`);
        const rows = (Array.isArray(result[0]) ? result[0] : result);
        const row = rows[0];
        if (!row)
            return;
        const send = this.sendWaitingMail(row.schema_name, row.name, (0, tenant_url_1.tenantUrl)(row.subdomain, '/admin/settings/certificates'))
            .finally(() => this.sending.delete(send));
        this.sending.add(send);
    }
    async sendWaitingMail(schema, workspace, link) {
        try {
            const emails = await this.identities.workspaceAdminEmails(schema, NOBODY);
            for (const to of emails)
                await this.mail.send({ to, ...(0, mail_templates_1.certificatesWaitingMail)(workspace, link) });
        }
        catch (err) {
            this.logger.warn(`certificates waiting email failed for ${schema}: ${err.message}`);
        }
    }
    async clearNoticeIfNothingWaits(m) {
        await m.query(`UPDATE public.tenants SET certificates_waiting_notified_at = NULL
        WHERE schema_name = current_schema() AND certificates_waiting_notified_at IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM certificate_requests WHERE status = 'waiting')`);
    }
    async counts(m) {
        const r = (await m.query(`SELECT count(*) FILTER (WHERE status = 'waiting')::int AS waiting,
              count(*) FILTER (WHERE status = 'failed')::int  AS failed
         FROM certificate_requests`))[0];
        return { waiting: r?.waiting ?? 0, failed: r?.failed ?? 0 };
    }
    async learnerState(m, enrolmentId) {
        const cert = await m.query(`SELECT 1 FROM certificates WHERE enrolment_id = $1 AND status = 'active' LIMIT 1`, [enrolmentId]);
        if (cert.length)
            return 'issued';
        const req = (await m.query(`SELECT status FROM certificate_requests WHERE enrolment_id = $1`, [enrolmentId]))[0];
        return req && req.status !== 'issued' ? 'preparing' : 'none';
    }
    async open(schema, onlyWaiting) {
        const rows = (await this.tenantDb.runInSchema(schema, (m) => m.query(`SELECT enrolment_id FROM certificate_requests
          WHERE status = 'waiting' OR (status = 'failed' AND NOT $1)
          ORDER BY first_waiting_at NULLS FIRST, created_at`, [onlyWaiting])));
        return rows.map((r) => r.enrolment_id);
    }
};
exports.CertificateRequestsService = CertificateRequestsService;
exports.CertificateRequestsService = CertificateRequestsService = CertificateRequestsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        identity_service_1.IdentityService,
        mail_service_1.MailService])
], CertificateRequestsService);
//# sourceMappingURL=certificate-requests.service.js.map