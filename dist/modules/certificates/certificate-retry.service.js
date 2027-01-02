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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var CertificateRetryService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.CertificateRetryService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const async_context_1 = require("../../common/context/async-context");
const team_alert_service_1 = require("../../common/services/team-alert.service");
const certificate_issuer_service_1 = require("./certificate-issuer.service");
const certificate_requests_service_1 = require("./certificate-requests.service");
const ALERT_AFTER_DAYS = 3;
const SHUTDOWN_WAIT_MS = 10_000;
let CertificateRetryService = CertificateRetryService_1 = class CertificateRetryService {
    tenantDb;
    issuer;
    requests;
    alerts;
    tenantRepo;
    logger = new common_1.Logger(CertificateRetryService_1.name);
    running = new Map();
    dailyRunning = false;
    constructor(tenantDb, issuer, requests, alerts, tenantRepo) {
        this.tenantDb = tenantDb;
        this.issuer = issuer;
        this.requests = requests;
        this.alerts = alerts;
        this.tenantRepo = tenantRepo;
    }
    async onModuleDestroy() {
        if (this.running.size === 0)
            return;
        let timer;
        const cap = new Promise((r) => (timer = setTimeout(r, SHUTDOWN_WAIT_MS)));
        await Promise.race([Promise.allSettled([...this.running.values()]), cap]);
        clearTimeout(timer);
    }
    kick() {
        void this.runSchema((0, async_context_1.getTenantSchemaOrThrow)(), true);
    }
    isRunning(schema) {
        return this.running.has(schema);
    }
    runSchema(schema, onlyWaiting) {
        const current = this.running.get(schema);
        if (current)
            return current;
        const run = this.retrySchema(schema, onlyWaiting).finally(() => this.running.delete(schema));
        this.running.set(schema, run);
        return run;
    }
    async retrySchema(schema, onlyWaiting) {
        try {
            for (const enrolmentId of await this.requests.open(schema, onlyWaiting)) {
                await this.tenantDb.runInSchema(schema, async (m) => {
                    await m.query(`SELECT 1 FROM enrolments WHERE id = $1 FOR UPDATE`, [enrolmentId]);
                    const req = (await m.query(`SELECT status FROM certificate_requests WHERE enrolment_id = $1`, [enrolmentId]))[0];
                    if (!req || req.status === 'issued')
                        return;
                    await this.issuer.issueForCompletedEnrolment(m, enrolmentId);
                });
            }
            await this.tenantDb.runInSchema(schema, (m) => this.requests.clearNoticeIfNothingWaits(m));
        }
        catch (err) {
            this.logger.error(`[${schema}] certificate retry failed: ${err.message}`);
        }
    }
    async daily() {
        if (this.dailyRunning) {
            this.logger.warn('Previous certificate retry still in progress, skipping this tick.');
            return;
        }
        this.dailyRunning = true;
        try {
            const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
            for (const tenant of tenants) {
                if (!tenant.schemaName)
                    continue;
                await this.runSchema(tenant.schemaName, false);
                await this.alertLongFailures(tenant.schemaName, tenant.subdomain);
            }
        }
        finally {
            this.dailyRunning = false;
        }
    }
    async alertLongFailures(schema, subdomain) {
        try {
            const result = await this.tenantDb.runInSchema(schema, (m) => m.query(`UPDATE certificate_requests SET alerted_at = now()
            WHERE status = 'failed' AND alerted_at IS NULL
              AND first_waiting_at < now() - make_interval(days => $1)
            RETURNING enrolment_id, reason, last_error`, [ALERT_AFTER_DAYS]));
            const rows = (Array.isArray(result[0]) ? result[0] : result);
            if (!rows.length)
                return;
            await this.alerts.send(`LMS: ${rows.length} certificate(s) failing in ${subdomain}`, `${rows.length} certificate(s) in workspace ${subdomain} have failed for more than ${ALERT_AFTER_DAYS} days ` +
                `(retried daily). First: enrolment ${rows[0].enrolment_id}, reason ${rows[0].reason}` +
                (rows[0].last_error ? `, error: ${rows[0].last_error.slice(0, 300)}` : '') +
                `. See certificate_requests in ${schema}.`);
        }
        catch (err) {
            this.logger.warn(`[${schema}] certificate failure alert check failed: ${err.message}`);
        }
    }
};
exports.CertificateRetryService = CertificateRetryService;
__decorate([
    (0, schedule_1.Cron)('0 4 * * *', { name: 'certificate-retry', timeZone: 'UTC' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], CertificateRetryService.prototype, "daily", null);
exports.CertificateRetryService = CertificateRetryService = CertificateRetryService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(4, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        certificate_issuer_service_1.CertificateIssuerService,
        certificate_requests_service_1.CertificateRequestsService,
        team_alert_service_1.TeamAlertService,
        typeorm_2.Repository])
], CertificateRetryService);
//# sourceMappingURL=certificate-retry.service.js.map