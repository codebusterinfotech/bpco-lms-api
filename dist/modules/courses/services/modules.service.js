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
exports.ModulesService = void 0;
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../../../common/services/audit.service");
const keep_updated_at_1 = require("../../../common/keep-updated-at");
const unlock_date_1 = require("../unlock-date");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const course_module_entity_1 = require("../../../entities/tenant/course-module.entity");
const course_entity_1 = require("../../../entities/tenant/course.entity");
const lesson_entity_1 = require("../../../entities/tenant/lesson.entity");
const course_storage_1 = require("./course-storage");
const workspace_limits_service_1 = require("../../workspace/workspace-limits.service");
const enrolment_rollup_service_1 = require("../../enrolments/enrolment-rollup.service");
const course_enrolments_1 = require("./course-enrolments");
const required_lessons_1 = require("./required-lessons");
let ModulesService = class ModulesService {
    tenantDb;
    audit;
    rollup;
    limits;
    constructor(tenantDb, audit, rollup, limits) {
        this.tenantDb = tenantDb;
        this.audit = audit;
        this.rollup = rollup;
        this.limits = limits;
    }
    async create(courseId, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(course_module_entity_1.CourseModule);
            await this.assertCourseMutable(m, courseId);
            const sortOrder = dto.sort_order ?? (await this.nextSortOrder(repo, courseId));
            const saved = await repo.save(repo.create({
                courseId,
                title: dto.title,
                description: dto.description ?? null,
                sortOrder,
            }));
            await this.recomputeCourseCounts(m, courseId);
            await this.audit.logWith(m, {
                action: 'module.created',
                category: 'module',
                entityType: 'module',
                entityId: saved.id,
                entityLabel: dto.title,
            });
            return toModuleDto(await this.getRow(repo, saved.id));
        });
    }
    async update(moduleId, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(course_module_entity_1.CourseModule);
            const current = await this.getRow(repo, moduleId);
            await this.assertCourseMutable(m, current.courseId);
            const patch = {};
            if (dto.title !== undefined)
                patch.title = dto.title;
            if (dto.description !== undefined)
                patch.description = dto.description;
            if (dto.unlock_offset_days !== undefined)
                patch.unlockOffsetDays = dto.unlock_offset_days;
            if (dto.unlock_date !== undefined)
                patch.unlockDate = (0, unlock_date_1.checkUnlockDate)(dto.unlock_date);
            if (Object.keys(patch).length > 0) {
                await repo.update({ id: moduleId }, patch);
                await this.audit.logWith(m, {
                    action: 'module.updated',
                    category: 'module',
                    entityType: 'module',
                    entityId: moduleId,
                    entityLabel: dto.title ?? current.title,
                });
            }
            return toModuleDto(await this.getRow(repo, moduleId));
        });
    }
    async remove(moduleId) {
        await this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(course_module_entity_1.CourseModule);
            const current = await this.getRow(repo, moduleId);
            await this.assertCourseMutable(m, current.courseId);
            const moduleLessons = await m.query(`SELECT id FROM lessons WHERE module_id = $1 AND deleted_at IS NULL`, [moduleId]);
            await (0, required_lessons_1.assertRequiredLessonLeft)(m, current.courseId, moduleLessons.map((l) => l.id));
            const progress = await m.query(`SELECT COUNT(*)::int c FROM lesson_progress lp
         JOIN lessons l ON l.id = lp.lesson_id WHERE l.module_id = $1`, [moduleId]);
            if (progress[0].c > 0) {
                throw new common_1.ConflictException({
                    error: {
                        code: 'module_has_learner_progress',
                        message: `This module can't be deleted because learners have already made progress on its lessons.`,
                        details: { learner_progress_count: progress[0].c },
                    },
                });
            }
            const deletedAt = new Date();
            await m.query(`UPDATE enrolments SET current_lesson_id = NULL
          WHERE current_lesson_id IN (SELECT id FROM lessons WHERE module_id = $1 AND deleted_at IS NULL)`, [moduleId]);
            await m.query(`UPDATE lessons SET deleted_at = $2 WHERE module_id = $1 AND deleted_at IS NULL`, [moduleId, deletedAt]);
            await m.query(`UPDATE modules SET deleted_at = $2 WHERE id = $1`, [moduleId, deletedAt]);
            await this.recomputeCourseCounts(m, current.courseId);
            await (0, course_enrolments_1.recalcCourseEnrolments)(m, this.rollup, current.courseId);
            await this.audit.logWith(m, {
                action: 'module.deleted',
                category: 'module',
                entityType: 'module',
                entityId: moduleId,
                entityLabel: current.title,
            });
        });
    }
    async reorder(courseId, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(course_module_entity_1.CourseModule);
            await this.assertCourseMutable(m, courseId);
            const current = await repo.find({ where: { courseId }, select: { id: true } });
            const currentIds = current.map((r) => r.id).sort();
            const suppliedIds = [...dto.module_ids].sort();
            if (currentIds.length !== suppliedIds.length ||
                JSON.stringify(currentIds) !== JSON.stringify(suppliedIds)) {
                throw new common_1.ConflictException({
                    error: {
                        code: 'module_set_mismatch',
                        message: 'Supplied module set does not match the course.',
                        details: { expected_ids: currentIds, received_ids: suppliedIds },
                    },
                });
            }
            for (let i = 0; i < dto.module_ids.length; i++) {
                await repo.update({ id: dto.module_ids[i] }, { sortOrder: i, updatedAt: keep_updated_at_1.KEEP_UPDATED_AT });
            }
            await this.audit.logWith(m, {
                action: 'modules.reordered',
                category: 'course',
                entityType: 'course',
                entityId: courseId,
            });
            const rows = await repo.find({ where: { courseId }, order: { sortOrder: 'ASC' } });
            return rows.map(toModuleDto);
        });
    }
    async nextSortOrder(repo, courseId) {
        const raw = await repo
            .createQueryBuilder('m')
            .select('COALESCE(MAX(m.sort_order), -1) + 1', 'next')
            .where('m.course_id = :courseId', { courseId })
            .getRawOne();
        return Number(raw?.next ?? 0);
    }
    async getRow(repo, moduleId) {
        const row = await repo.findOne({ where: { id: moduleId } });
        if (!row)
            throw new common_1.NotFoundException({
                error: { code: 'module_not_found', message: 'Module not found.' },
            });
        return row;
    }
    async assertCourseMutable(m, courseId) {
        const course = await m.getRepository(course_entity_1.Course).findOne({
            where: { id: courseId },
            select: { id: true, status: true },
        });
        if (!course)
            throw new common_1.NotFoundException({
                error: { code: 'course_not_found', message: 'Course not found.' },
            });
        if (course.status === 'archived')
            throw new common_1.GoneException({
                error: { code: 'course_archived', message: 'Archived courses are read-only.' },
            });
    }
    async listDeleted(courseId) {
        return this.tenantDb.runInTenant(async (m) => {
            const rows = await m.query(`SELECT mo.id, mo.title, mo.deleted_at,
                (SELECT COUNT(*)::int FROM lessons l
                  WHERE l.module_id = mo.id AND l.deleted_at = mo.deleted_at) AS lesson_count
           FROM modules mo
          WHERE mo.course_id = $1 AND mo.deleted_at IS NOT NULL
          ORDER BY mo.deleted_at DESC`, [courseId]);
            return rows.map((r) => ({
                id: r.id,
                title: r.title,
                deleted_at: new Date(r.deleted_at).toISOString(),
                lesson_count: Number(r.lesson_count),
            }));
        });
    }
    async restore(moduleId) {
        await this.tenantDb.runInTenant(async (m) => {
            const row = await m
                .getRepository(course_module_entity_1.CourseModule)
                .findOne({ where: { id: moduleId }, withDeleted: true });
            if (!row) {
                throw new common_1.NotFoundException({
                    error: { code: 'module_not_found', message: 'Module not found.' },
                });
            }
            if (!row.deletedAt)
                return;
            await this.assertCourseMutable(m, row.courseId);
            const [{ gone }] = await m.query(`SELECT COUNT(*)::int AS gone FROM lessons l LEFT JOIN lesson_video v ON v.lesson_id = l.id
          WHERE l.module_id = $1 AND l.deleted_at = $2 AND (l.files_queued_at IS NOT NULL OR v.bunny_purged_at IS NOT NULL)`, [moduleId, row.deletedAt]);
            if (gone > 0) {
                throw new common_1.ConflictException({
                    error: {
                        code: 'module_files_purged',
                        message: 'This module cannot be restored: its videos and files were removed from storage after the retention period. Re-create it and upload the files again.',
                    },
                });
            }
            const [{ bytes }] = await m.query(`SELECT COALESCE(SUM(storage_bytes), 0)::bigint AS bytes FROM lessons WHERE module_id = $1 AND deleted_at = $2`, [moduleId, row.deletedAt]);
            await (0, course_storage_1.assertRoomToRestore)(m, this.limits, Number(bytes) || 0);
            await m.query(`UPDATE lessons SET deleted_at = NULL WHERE module_id = $1 AND deleted_at = $2`, [moduleId, row.deletedAt]);
            await m.query(`UPDATE modules SET deleted_at = NULL WHERE id = $1`, [moduleId]);
            await this.recomputeCourseCounts(m, row.courseId);
            await (0, course_enrolments_1.recalcCourseEnrolments)(m, this.rollup, row.courseId);
            await this.audit.logWith(m, {
                action: 'module.restored',
                category: 'module',
                entityType: 'module',
                entityId: moduleId,
                entityLabel: row.title,
            });
        });
    }
    async recomputeCourseCounts(m, courseId) {
        const moduleRepo = m.getRepository(course_module_entity_1.CourseModule);
        const moduleCount = await moduleRepo.count({ where: { courseId } });
        const lessonCount = await m.getRepository(lesson_entity_1.Lesson).count({ where: { courseId } });
        await m.getRepository(course_entity_1.Course).update({ id: courseId }, { moduleCount, lessonCount });
        await (0, course_storage_1.recomputeCourseStorage)(m, courseId);
    }
};
exports.ModulesService = ModulesService;
exports.ModulesService = ModulesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        audit_service_1.AuditService,
        enrolment_rollup_service_1.EnrolmentRollupService,
        workspace_limits_service_1.WorkspaceLimitsService])
], ModulesService);
function toModuleDto(r) {
    return {
        id: r.id,
        course_id: r.courseId,
        title: r.title,
        description: r.description,
        sort_order: r.sortOrder,
        lesson_count: r.lessonCount,
        storage_bytes: Number(r.storageBytes),
        unlock_offset_days: r.unlockOffsetDays,
        unlock_date: r.unlockDate ?? null,
        is_required: true,
        completion_rule_override: null,
        created_at: new Date(r.createdAt).toISOString(),
        updated_at: new Date(r.updatedAt).toISOString(),
    };
}
//# sourceMappingURL=modules.service.js.map