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
var EnrolmentExpiryService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.EnrolmentExpiryService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const course_entity_1 = require("../../entities/tenant/course.entity");
const enrolment_entity_1 = require("../../entities/tenant/enrolment.entity");
const notification_service_1 = require("../notifications/notification.service");
const admin_enrolments_service_1 = require("./admin-enrolments.service");
let EnrolmentExpiryService = EnrolmentExpiryService_1 = class EnrolmentExpiryService {
    tenantDb;
    tenantRepo;
    enrolments;
    notifications;
    logger = new common_1.Logger(EnrolmentExpiryService_1.name);
    running = false;
    constructor(tenantDb, tenantRepo, enrolments, notifications) {
        this.tenantDb = tenantDb;
        this.tenantRepo = tenantRepo;
        this.enrolments = enrolments;
        this.notifications = notifications;
    }
    async syncAll() {
        if (this.running) {
            this.logger.warn('Previous expiry run still in progress: skipping this tick.');
            return;
        }
        this.running = true;
        try {
            const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
            for (const tenant of tenants) {
                if (!tenant.schemaName)
                    continue;
                try {
                    const { expired } = await this.syncTenant(tenant.schemaName);
                    if (expired)
                        this.logger.log(`[${tenant.subdomain}] ${expired} completion(s) expired`);
                }
                catch (err) {
                    this.logger.error(`[${tenant.subdomain}] expiry run failed: ${err.message}`);
                }
            }
        }
        finally {
            this.running = false;
        }
    }
    async syncTenant(schema) {
        return this.tenantDb.runInSchema(schema, async (m) => {
            const res = await m.query(`UPDATE enrolments SET status = 'expired', updated_at = now()
          WHERE status = 'completed' AND expires_at IS NOT NULL AND expires_at < now()
          RETURNING id`);
            const ids = this.rowsOf(res).map((r) => r.id);
            for (const id of ids)
                await this.applyPolicy(m, id);
            return { expired: ids.length };
        });
    }
    async applyPolicy(m, enrolmentId) {
        const prior = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: enrolmentId } });
        if (!prior)
            return;
        const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: prior.courseId } });
        if (!course || course.reEnrolmentPolicy === 'none')
            return;
        const learner = (await m.query(`SELECT name, status FROM users WHERE id = $1`, [prior.userId]))[0];
        const name = learner?.name ?? 'A learner';
        const meta = { course_id: course.id, enrolment_id: prior.id };
        const adminLink = `/courses/${course.id}/enrolments/${prior.id}`;
        if (course.reEnrolmentPolicy === 'notify_only') {
            await this.notifications.create(m, {
                userId: prior.userId, eventKey: 'completion_expired', title: 'Training expired',
                body: `Your training in ${course.title} has expired. Your admin will re-enrol you.`, icon: 'clock',
                actionUrl: `/courses/${prior.id}`, actionLabel: 'View course', metadata: meta,
            });
            await this.notifyAdmins(m, {
                eventKey: 'learner_completion_expired', title: 'Training expired',
                body: `${name}'s completion of ${course.title} has expired. Re-enrol them from the enrolment page.`,
                actionUrl: adminLink, metadata: meta,
            });
            return;
        }
        if (course.reEnrolmentPolicy === 'auto_renew') {
            const active = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { userId: prior.userId, courseId: course.id, status: 'active' } });
            const reason = learner?.status !== 'active' ? 'the learner is not active'
                : course.status !== 'published' ? 'the course is not published'
                    : active ? 'the learner already has an active enrolment in it'
                        : null;
            if (reason) {
                await this.notifyAdmins(m, {
                    eventKey: 'auto_reenrol_skipped', title: 'Auto re-enrol skipped',
                    body: `${name}'s completion of ${course.title} has expired, but they were not re-enrolled because ${reason}.`,
                    actionUrl: adminLink, metadata: meta,
                });
                return;
            }
            const fresh = await this.enrolments.createAutoRenewal(m, prior, course);
            await this.notifications.create(m, {
                userId: prior.userId, eventKey: 're_enrolled', title: 'Re-enrolled in course',
                body: `Your training in ${course.title} has expired, so you have been enrolled again. Please complete it again.`, icon: 'refresh',
                actionUrl: `/courses/${fresh.id}`, actionLabel: 'Start course',
                metadata: { ...meta, new_enrolment_id: fresh.id, previous_enrolment_id: prior.id },
            });
        }
    }
    async notifyAdmins(m, n) {
        const admins = (await m.query(`SELECT DISTINCT ur.user_id FROM user_roles ur JOIN users u ON u.id = ur.user_id
        WHERE ur.role = 'tenant_admin' AND u.status = 'active'`));
        for (const a of admins) {
            await this.notifications.create(m, { userId: a.user_id, icon: 'clock', actionLabel: 'Open enrolment', ...n });
        }
    }
    rowsOf(result) {
        if (!Array.isArray(result))
            return [];
        return Array.isArray(result[0]) ? result[0] : result;
    }
};
exports.EnrolmentExpiryService = EnrolmentExpiryService;
__decorate([
    (0, schedule_1.Cron)('20 * * * *', { name: 'enrolment-expiry' }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], EnrolmentExpiryService.prototype, "syncAll", null);
exports.EnrolmentExpiryService = EnrolmentExpiryService = EnrolmentExpiryService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        typeorm_2.Repository,
        admin_enrolments_service_1.AdminEnrolmentsService,
        notification_service_1.NotificationService])
], EnrolmentExpiryService);
//# sourceMappingURL=enrolment-expiry.service.js.map