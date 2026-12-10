// src/modules/enrolments/enrolment-rollup.service.ts
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Enrolment } from '../../entities/tenant/enrolment.entity';
import { Course } from '../../entities/tenant/course.entity';
import { CourseModule } from '../../entities/tenant/course-module.entity';
import { Lesson } from '../../entities/tenant/lesson.entity';
import { LessonProgress } from '../../entities/tenant/lesson-progress.entity';
import { ModuleProgress } from '../../entities/tenant/module-progress.entity';
import { NotificationService } from '../notifications/notification.service';
import { CertificateIssuerService } from '../certificates/certificate-issuer.service';

export type DueDateMode = 'relative' | 'absolute' | 'course_default' | 'none';

/**
 * Recomputes the derived progress state of an enrolment from lesson_progress:
 * per-module rollup rows, the enrolment counters/percent, and the active →
 * completed transition (emitting `course_completed`). Called by the learner
 * complete/position endpoints and by quiz submit, all inside a tenant tx.
 */
@Injectable()
export class EnrolmentRollupService {
  constructor(
    private readonly notifications: NotificationService,
    private readonly certIssuer: CertificateIssuerService,
  ) {}

  /** Resolve a due_date payload to an absolute Date (or null). */
  static resolveDueDate(mode: DueDateMode | undefined, value: unknown, course?: Course | null): Date | null {
    switch (mode) {
      case 'relative': {
        const days = Number(value);
        if (!isFinite(days)) return null;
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

  /**
   * Recompute module_progress + enrolment rollup. Returns the saved enrolment
   * and whether this call transitioned it to completed.
   */
  async recompute(
    m: EntityManager,
    enrolmentId: string,
  ): Promise<{ enrolment: Enrolment; justCompleted: boolean; modules: ModuleProgress[] }> {
    const enrolment = await m.getRepository(Enrolment).findOne({ where: { id: enrolmentId } });
    if (!enrolment) throw new Error(`enrolment ${enrolmentId} not found in rollup`);

    // OP245 (user 2026-12-07 a): a finished enrolment (completed, cancelled, expired) is a record.
    // Later course changes, or a lesson finished while reviewing, do not recount it: a completed
    // one keeps 100%. Its lesson progress rows are still saved by the caller.
    if (enrolment.status !== 'active') {
      const modules = await m.getRepository(ModuleProgress).find({ where: { enrolmentId } });
      return { enrolment, justCompleted: false, modules };
    }

    const courseId = enrolment.courseId;
    const modules = await m
      .getRepository(CourseModule)
      .find({ where: { courseId }, order: { sortOrder: 'ASC' } });
    const lessons = await m.getRepository(Lesson).find({ where: { courseId } });
    const completedIds = new Set(
      (
        await m.getRepository(LessonProgress).find({
          where: { enrolmentId, status: 'completed' },
          select: { lessonId: true },
        })
      ).map((p) => p.lessonId),
    );

    // Per-module rollup
    const mpRepo = m.getRepository(ModuleProgress);
    const mpRows: ModuleProgress[] = [];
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
      if (status === 'completed' && !wasCompleted) mp.completedAt = mp.completedAt ?? new Date();
      if (status !== 'completed') mp.completedAt = null;
      mpRows.push(await mpRepo.save(mp));
    }

    // Enrolment rollup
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
      // LF5 (DEC-106): a completion counts for the course's validity period, then it expires.
      const validity = (await m.getRepository(Course).findOne({ where: { id: enrolment.courseId }, select: { id: true, validityPeriodDays: true } }))?.validityPeriodDays;
      enrolment.expiresAt = validity ? new Date(enrolment.completedAt.getTime() + validity * 86_400_000) : null;
      justCompleted = true;
    }
    await m.getRepository(Enrolment).save(enrolment);

    if (justCompleted) {
      const course = await m.getRepository(Course).findOne({ where: { id: courseId } });
      await m.getRepository(Course).increment({ id: courseId }, 'completionCount', 1);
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
      // M6: mint a completion certificate (best-effort; no-ops if disabled/no signatory).
      await this.certIssuer.issueForCompletedEnrolment(m, enrolment.id);
    }

    return { enrolment, justCompleted, modules: mpRows };
  }
}
