// src/modules/courses/modules/modules.service.ts
import {
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager, Repository } from 'typeorm';
import { AuditService } from '../../../common/services/audit.service';
import { KEEP_UPDATED_AT } from '../../../common/keep-updated-at';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { CourseModule } from '../../../entities/tenant/course-module.entity';
import { Course } from '../../../entities/tenant/course.entity';
import { Lesson } from '../../../entities/tenant/lesson.entity';
import {
  CreateModuleDto,
  ReorderModulesDto,
  UpdateModuleDto,
} from '../dto/module.dto';
import { assertRoomToRestore, recomputeCourseStorage } from './course-storage';
import { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';
import { EnrolmentRollupService } from '../../enrolments/enrolment-rollup.service';
import { recalcCourseEnrolments } from './course-enrolments';
import { assertRequiredLessonLeft } from './required-lessons';

@Injectable()
export class ModulesService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
    private readonly rollup: EnrolmentRollupService,
    private readonly limits: WorkspaceLimitsService,
  ) {}

  async create(courseId: string, dto: CreateModuleDto) {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(CourseModule);
      await this.assertCourseMutable(m, courseId);
      const sortOrder = dto.sort_order ?? (await this.nextSortOrder(repo, courseId));

      const saved = await repo.save(
        repo.create({
          courseId,
          title: dto.title,
          description: dto.description ?? null,
          sortOrder,
        }),
      );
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

  async update(moduleId: string, dto: UpdateModuleDto) {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(CourseModule);
      const current = await this.getRow(repo, moduleId);
      await this.assertCourseMutable(m, current.courseId);

      const patch: Partial<CourseModule> = {};
      if (dto.title !== undefined) patch.title = dto.title;
      if (dto.description !== undefined) patch.description = dto.description;
      if (dto.unlock_offset_days !== undefined)
        patch.unlockOffsetDays = dto.unlock_offset_days;
      if (dto.unlock_absolute_at !== undefined)
        patch.unlockAbsoluteAt = dto.unlock_absolute_at
          ? new Date(dto.unlock_absolute_at)
          : null;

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

  async remove(moduleId: string): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(CourseModule);
      const current = await this.getRow(repo, moduleId);
      await this.assertCourseMutable(m, current.courseId);
      // OP176: a published course keeps at least one required lesson, so a module holding all of them stays.
      const moduleLessons: Array<{ id: string }> = await m.query(`SELECT id FROM lessons WHERE module_id = $1 AND deleted_at IS NULL`, [moduleId]);
      await assertRequiredLessonLeft(m, current.courseId, moduleLessons.map((l) => l.id));

      // Learner progress on any lesson in this module blocks the cascade (FK RESTRICT).
      const progress = await m.query(
        `SELECT COUNT(*)::int c FROM lesson_progress lp
         JOIN lessons l ON l.id = lp.lesson_id WHERE l.module_id = $1`,
        [moduleId],
      );
      if (progress[0].c > 0) {
        throw new ConflictException({
          error: {
            code: 'module_has_learner_progress',
            message: `This module can't be deleted because learners have already made progress on its lessons.`,
            details: { learner_progress_count: progress[0].c },
          },
        });
      }

      // Soft delete, and soft-delete this module's lessons in the same breath
      // with the SAME timestamp. Letting Postgres cascade would physically
      // remove them and destroy the Bunny video reference before the retention
      // job could act; marking them instead keeps those videos in scope.
      //
      // The shared timestamp is what makes restore precise: only lessons
      // deleted *with* the module come back, not ones an admin had already
      // deleted individually beforehand.
      const deletedAt = new Date();
      // OP96: "continue where you left off" must not point at a lesson that is going away.
      await m.query(
        `UPDATE enrolments SET current_lesson_id = NULL
          WHERE current_lesson_id IN (SELECT id FROM lessons WHERE module_id = $1 AND deleted_at IS NULL)`,
        [moduleId],
      );
      await m.query(
        `UPDATE lessons SET deleted_at = $2 WHERE module_id = $1 AND deleted_at IS NULL`,
        [moduleId, deletedAt],
      );
      await m.query(`UPDATE modules SET deleted_at = $2 WHERE id = $1`, [moduleId, deletedAt]);
      await this.recomputeCourseCounts(m, current.courseId);
      // OP96 (user 1a): the course's lesson total changed, so every enrolment is re-rolled;
      // a learner who has finished every lesson left completes now.
      await recalcCourseEnrolments(m, this.rollup, current.courseId);
      await this.audit.logWith(m, {
        action: 'module.deleted',
        category: 'module',
        entityType: 'module',
        entityId: moduleId,
        entityLabel: current.title,
      });
    });
  }

  async reorder(courseId: string, dto: ReorderModulesDto) {
    return this.tenantDb.runInTenant(async (m) => {
      const repo = m.getRepository(CourseModule);
      await this.assertCourseMutable(m, courseId);
      const current = await repo.find({ where: { courseId }, select: { id: true } });
      const currentIds = current.map((r) => r.id).sort();
      const suppliedIds = [...dto.module_ids].sort();
      if (
        currentIds.length !== suppliedIds.length ||
        JSON.stringify(currentIds) !== JSON.stringify(suppliedIds)
      ) {
        throw new ConflictException({
          error: {
            code: 'module_set_mismatch',
            message: 'Supplied module set does not match the course.',
            details: { expected_ids: currentIds, received_ids: suppliedIds },
          },
        });
      }
      for (let i = 0; i < dto.module_ids.length; i++) {
        await repo.update({ id: dto.module_ids[i] }, { sortOrder: i, updatedAt: KEEP_UPDATED_AT });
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

  private async nextSortOrder(
    repo: Repository<CourseModule>,
    courseId: string,
  ): Promise<number> {
    const raw = await repo
      .createQueryBuilder('m')
      .select('COALESCE(MAX(m.sort_order), -1) + 1', 'next')
      .where('m.course_id = :courseId', { courseId })
      .getRawOne<{ next: number }>();
    return Number(raw?.next ?? 0);
  }

  private async getRow(
    repo: Repository<CourseModule>,
    moduleId: string,
  ): Promise<CourseModule> {
    const row = await repo.findOne({ where: { id: moduleId } });
    if (!row)
      throw new NotFoundException({
        error: { code: 'module_not_found', message: 'Module not found.' },
      });
    return row;
  }

  private async assertCourseMutable(m: EntityManager, courseId: string): Promise<void> {
    const course = await m.getRepository(Course).findOne({
      where: { id: courseId },
      select: { id: true, status: true },
    });
    if (!course)
      throw new NotFoundException({
        error: { code: 'course_not_found', message: 'Course not found.' },
      });
    if (course.status === 'archived')
      throw new GoneException({
        error: { code: 'course_archived', message: 'Archived courses are read-only.' },
      });
  }

  /** Modules deleted but still restorable, newest first. */
  async listDeleted(courseId: string): Promise<
    Array<{ id: string; title: string; deleted_at: string; lesson_count: number }>
  > {
    return this.tenantDb.runInTenant(async (m) => {
      const rows = await m.query(
        `SELECT mo.id, mo.title, mo.deleted_at,
                (SELECT COUNT(*)::int FROM lessons l
                  WHERE l.module_id = mo.id AND l.deleted_at = mo.deleted_at) AS lesson_count
           FROM modules mo
          WHERE mo.course_id = $1 AND mo.deleted_at IS NOT NULL
          ORDER BY mo.deleted_at DESC`,
        [courseId],
      );
      return rows.map((r: { id: string; title: string; deleted_at: Date; lesson_count: number }) => ({
        id: r.id,
        title: r.title,
        deleted_at: new Date(r.deleted_at).toISOString(),
        lesson_count: Number(r.lesson_count),
      }));
    });
  }

  /**
   * Undo a module delete, bringing back only the lessons that were deleted
   * alongside it — matched on the shared timestamp, so a lesson deleted on its
   * own beforehand stays deleted.
   */
  async restore(moduleId: string): Promise<void> {
    await this.tenantDb.runInTenant(async (m) => {
      const row = await m
        .getRepository(CourseModule)
        .findOne({ where: { id: moduleId }, withDeleted: true });
      if (!row) {
        throw new NotFoundException({
          error: { code: 'module_not_found', message: 'Module not found.' },
        });
      }
      if (!row.deletedAt) return; // already live — idempotent

      await this.assertCourseMutable(m, row.courseId);
      // OP79: past the retention days its lessons' videos and files are removed from storage,
      // so the module can no longer come back (same rule as a lesson or a course).
      const [{ gone }] = await m.query(
        `SELECT COUNT(*)::int AS gone FROM lessons l LEFT JOIN lesson_video v ON v.lesson_id = l.id
          WHERE l.module_id = $1 AND l.deleted_at = $2 AND (l.files_queued_at IS NOT NULL OR v.bunny_purged_at IS NOT NULL)`,
        [moduleId, row.deletedAt],
      );
      if (gone > 0) {
        throw new ConflictException({
          error: {
            code: 'module_files_purged',
            message:
              'This module cannot be restored: its videos and files were removed from storage after the retention period. Re-create it and upload the files again.',
          },
        });
      }
      // SEC68: the lessons that come back with the module count again, so they must fit.
      const [{ bytes }] = await m.query(
        `SELECT COALESCE(SUM(storage_bytes), 0)::bigint AS bytes FROM lessons WHERE module_id = $1 AND deleted_at = $2`,
        [moduleId, row.deletedAt],
      );
      await assertRoomToRestore(m, this.limits, Number(bytes) || 0);

      await m.query(
        `UPDATE lessons SET deleted_at = NULL WHERE module_id = $1 AND deleted_at = $2`,
        [moduleId, row.deletedAt],
      );
      await m.query(`UPDATE modules SET deleted_at = NULL WHERE id = $1`, [moduleId]);
      await this.recomputeCourseCounts(m, row.courseId);
      await recalcCourseEnrolments(m, this.rollup, row.courseId); // OP96: its lessons count again
      await this.audit.logWith(m, {
        action: 'module.restored',
        category: 'module',
        entityType: 'module',
        entityId: moduleId,
        entityLabel: row.title,
      });
    });
  }

  private async recomputeCourseCounts(m: EntityManager, courseId: string): Promise<void> {
    const moduleRepo = m.getRepository(CourseModule);
    const moduleCount = await moduleRepo.count({ where: { courseId } });
    const lessonCount = await m.getRepository(Lesson).count({ where: { courseId } });
    await m.getRepository(Course).update({ id: courseId }, { moduleCount, lessonCount });
    await recomputeCourseStorage(m, courseId); // LF22: modules + the course's own bytes
  }
}

function toModuleDto(r: CourseModule) {
  return {
    id: r.id,
    course_id: r.courseId,
    title: r.title,
    description: r.description,
    sort_order: r.sortOrder,
    lesson_count: r.lessonCount,
    storage_bytes: Number(r.storageBytes),
    unlock_offset_days: r.unlockOffsetDays,
    unlock_absolute_at: r.unlockAbsoluteAt
      ? new Date(r.unlockAbsoluteAt).toISOString()
      : null,
    is_required: true,
    completion_rule_override: null,
    created_at: new Date(r.createdAt).toISOString(),
    updated_at: new Date(r.updatedAt).toISOString(),
  };
}
