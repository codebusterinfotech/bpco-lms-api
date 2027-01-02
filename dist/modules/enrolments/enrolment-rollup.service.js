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
Object.defineProperty(exports, "__esModule", { value: true });
exports.EnrolmentRollupService = void 0;
const common_1 = require("@nestjs/common");
const enrolment_entity_1 = require("../../entities/tenant/enrolment.entity");
const course_entity_1 = require("../../entities/tenant/course.entity");
const course_module_entity_1 = require("../../entities/tenant/course-module.entity");
const lesson_entity_1 = require("../../entities/tenant/lesson.entity");
const lesson_progress_entity_1 = require("../../entities/tenant/lesson-progress.entity");
const module_progress_entity_1 = require("../../entities/tenant/module-progress.entity");
const notification_service_1 = require("../notifications/notification.service");
const certificate_issuer_service_1 = require("../certificates/certificate-issuer.service");
let EnrolmentRollupService = class EnrolmentRollupService {
    notifications;
    certIssuer;
    constructor(notifications, certIssuer) {
        this.notifications = notifications;
        this.certIssuer = certIssuer;
    }
    static resolveDueDate(mode, value, course) {
        switch (mode) {
            case 'relative': {
                const days = Number(value);
                if (!isFinite(days))
                    return null;
                return new Date(Date.now() + days * 86_400_000);
            }
            case 'absolute': {
                const d = new Date(String(value));
                return isNaN(d.getTime()) ? null : d;
            }
            case 'course_default': {
                const off = course?.defaultDueDateOffsetDays;
                return off != null ? new Date(Date.now() + off * 86_400_000) : null;
            }
            case 'none':
            default:
                return null;
        }
    }
    async recompute(m, enrolmentId) {
        const enrolment = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: enrolmentId } });
        if (!enrolment)
            throw new Error(`enrolment ${enrolmentId} not found in rollup`);
        if (enrolment.status !== 'active') {
            const modules = await m.getRepository(module_progress_entity_1.ModuleProgress).find({ where: { enrolmentId } });
            return { enrolment, justCompleted: false, modules };
        }
        const courseId = enrolment.courseId;
        const modules = await m
            .getRepository(course_module_entity_1.CourseModule)
            .find({ where: { courseId }, order: { sortOrder: 'ASC' } });
        const lessons = await m.getRepository(lesson_entity_1.Lesson).find({ where: { courseId } });
        const completedIds = new Set((await m.getRepository(lesson_progress_entity_1.LessonProgress).find({
            where: { enrolmentId, status: 'completed' },
            select: { lessonId: true },
        })).map((p) => p.lessonId));
        const mpRepo = m.getRepository(module_progress_entity_1.ModuleProgress);
        const mpRows = [];
        for (const mod of modules) {
            const modLessons = lessons.filter((l) => l.moduleId === mod.id && l.isRequired);
            const total = modLessons.length;
            const completed = modLessons.filter((l) => completedIds.has(l.id)).length;
            const status = total === 0 ? 'completed' : completed >= total ? 'completed' : completed > 0 ? 'in_progress' : 'not_started';
            let mp = await mpRepo.findOne({ where: { enrolmentId, moduleId: mod.id } });
            if (!mp) {
                mp = mpRepo.create({
                    enrolmentId,
                    moduleId: mod.id,
                    userId: enrolment.userId,
                    courseId,
                    totalRequiredLessons: total,
                });
            }
            mp.lessonsCompleted = completed;
            mp.totalRequiredLessons = total;
            const wasCompleted = mp.status === 'completed';
            mp.status = status;
            if (status === 'completed' && !wasCompleted)
                mp.completedAt = mp.completedAt ?? new Date();
            if (status !== 'completed')
                mp.completedAt = null;
            mpRows.push(await mpRepo.save(mp));
        }
        const requiredLessons = lessons.filter((l) => l.isRequired);
        const total = requiredLessons.length;
        const completed = requiredLessons.filter((l) => completedIds.has(l.id)).length;
        enrolment.totalRequiredLessons = total;
        enrolment.lessonsCompletedCount = completed;
        enrolment.progressPercent = String(total ? Math.round((completed / total) * 10000) / 100 : 0);
        let justCompleted = false;
        if (total > 0 && completed >= total && enrolment.status === 'active') {
            enrolment.status = 'completed';
            enrolment.completedAt = enrolment.completedAt ?? new Date();
            enrolment.isOverdue = false;
            enrolment.overdueFlaggedAt = null;
            const validity = (await m.getRepository(course_entity_1.Course).findOne({ where: { id: enrolment.courseId }, select: { id: true, validityPeriodDays: true } }))?.validityPeriodDays;
            enrolment.expiresAt = validity ? new Date(enrolment.completedAt.getTime() + validity * 86_400_000) : null;
            justCompleted = true;
        }
        await m.getRepository(enrolment_entity_1.Enrolment).save(enrolment);
        if (justCompleted) {
            const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: courseId } });
            await m.getRepository(course_entity_1.Course).increment({ id: courseId }, 'completionCount', 1);
            await this.notifications.create(m, {
                userId: enrolment.userId,
                eventKey: 'course_completed',
                title: 'Course completed',
                body: `You've completed ${course?.title ?? 'a course'}.`,
                icon: 'award',
                priority: 'high',
                actionUrl: `/courses/${enrolment.id}/complete`,
                actionLabel: 'View summary',
                metadata: { course_id: courseId, enrolment_id: enrolment.id },
            });
            await this.certIssuer.issueForCompletedEnrolment(m, enrolment.id);
        }
        return { enrolment, justCompleted, modules: mpRows };
    }
};
exports.EnrolmentRollupService = EnrolmentRollupService;
exports.EnrolmentRollupService = EnrolmentRollupService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [notification_service_1.NotificationService,
        certificate_issuer_service_1.CertificateIssuerService])
], EnrolmentRollupService);
//# sourceMappingURL=enrolment-rollup.service.js.map