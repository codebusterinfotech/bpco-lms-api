// src/modules/enrolments/admin-enrolments.service.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { workspaceTimeZone } from '../../common/workspace-time-zone';
import { EntityManager, In } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Course } from '../../entities/tenant/course.entity';
import { Enrolment } from '../../entities/tenant/enrolment.entity';
import { EnrolmentIntent } from '../../entities/tenant/enrolment-intent.entity';
import { Lesson } from '../../entities/tenant/lesson.entity';
import { LessonProgress } from '../../entities/tenant/lesson-progress.entity';
import { CourseModule } from '../../entities/tenant/course-module.entity';
import { NotificationService } from '../notifications/notification.service';
import { EnrolmentRollupService, DueDateMode } from './enrolment-rollup.service';
import { AccessTokenPayload } from '../auth/auth.constants';
import { decryptEmailSafe, nameOrEmailSearchSql } from '../../common/crypto/email-crypto';
import { isUUID } from 'class-validator';
import { AuditService } from '../../common/services/audit.service';
import { attemptLimit, loadQuizGrants } from '../learner/quiz-attempt-limits';

/** Learner names saved on one enrol row (OP71); the counts always cover everyone. */
const NAMES_ON_ROW = 50;

interface AssignBody {
  course_id: string;
  targets?: { user_ids?: string[]; department_ids?: string[]; cohort_ids?: string[] };
  due_date_mode?: DueDateMode;
  due_date_value?: unknown;
  /** Manager-initiated enrolments are sourced as 'manager' (M5 §7). */
  source_type_override?: 'manager';
  /** Suppress the in-app new-enrolment notification (wizard toggle, default on). */
  notify_in_app?: boolean;
  /**
   * OP159 (user 1a): internal only (the Users page "Enrol in course", which has no due date
   * choice). Already-enrolled people are left exactly as they are; never set from a request.
   */
  leave_enrolled_as_is?: boolean;
}

/** OP159 (user 2a): an earlier enrolment in these states means "skip; use Re-enrol". */
const ENDED_STATUSES = ['completed', 'expired', 'cancelled'];

interface ResolvedTarget {
  userId: string;
  sourceType: 'individual' | 'department' | 'cohort' | 'manager';
  sourceDepartmentId: string | null;
  sourceCohortId: string | null;
}

// Simple per-process idempotency cache (24h). A Redis-backed store is the
// multi-instance path; documented as a known single-instance limitation.
const IDEMPOTENCY = new Map<string, { at: number; body: unknown }>();
const IDEMPOTENCY_TTL_MS = 24 * 3600 * 1000;

@Injectable()
export class AdminEnrolmentsService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly notifications: NotificationService,
    private readonly rollup: EnrolmentRollupService,
    private readonly audit: AuditService,
  ) {}

  /** "Course → learner", the item shown on an enrolment's audit row (OP71). */
  private async enrolmentLabel(m: EntityManager, e: Enrolment): Promise<string> {
    const [r] = await m.query(
      `SELECT c.title, u.name FROM courses c, users u WHERE c.id = $1 AND u.id = $2`,
      [e.courseId, e.userId],
    );
    return `${r?.title ?? 'Course'} → ${r?.name ?? 'Learner'}`;
  }

  // ---- create / dry-run -----------------------------------------------------

  async assign(body: AssignBody, actor: AccessTokenPayload, idempotencyKey?: string) {
    if (idempotencyKey) {
      const cached = IDEMPOTENCY.get(`${actor.tenant_id}:${idempotencyKey}`);
      if (cached && Date.now() - cached.at < IDEMPOTENCY_TTL_MS) return cached.body;
    }

    this.checkAssignBody(body);
    const result = await this.tenantDb.runInTenant(async (m) => {
      const course = await this.loadAssignableCourse(m, body.course_id, false);
      const resolved = this.applySourceOverride(await this.resolveTargets(m, body), body);
      if (resolved.length === 0)
        throw new UnprocessableEntityException({
          error: { code: 'no_valid_targets', message: 'No valid users resolved from the supplied targets.' },
        });

      const users = await this.loadUsers(m, resolved.map((r) => r.userId));
      const summary = { created: 0, updated_due_date: 0, skipped_duplicate: 0, skipped_ended: 0, skipped_deactivated_user: 0, intent_count: 0 };
      const createdIds: string[] = [];
      const outcomes: Array<{ user_id: string; user_name: string | null; outcome: string; enrolment_id: string | null; due_date: string | null }> = [];
      const enrolRepo = m.getRepository(Enrolment);
      const intentRepo = m.getRepository(EnrolmentIntent);

      for (const t of resolved) {
        const u = users.get(t.userId);
        const dueDate = EnrolmentRollupService.resolveDueDate(body.due_date_mode, body.due_date_value, course);
        summary.intent_count += 1;

        if (!u || u.status === 'deactivated' || u.deleted_at) {
          summary.skipped_deactivated_user += 1;
          await intentRepo.save(this.intentRow(t, body.course_id, actor.sub, dueDate, 'skipped_unenrolled_user', null));
          outcomes.push({ user_id: t.userId, user_name: u?.name ?? null, outcome: 'skipped_inactive', enrolment_id: null, due_date: null });
          continue;
        }

        const existing = await enrolRepo.findOne({ where: { userId: t.userId, courseId: body.course_id, status: 'active' } });
        if (existing) {
          const changes = !body.leave_enrolled_as_is && this.dueDateDiffers(existing.dueDate, dueDate);
          if (changes) {
            existing.dueDate = dueDate;
            existing.isOverdue = dueDate ? dueDate.getTime() < Date.now() : false;
            await enrolRepo.save(existing);
            summary.updated_due_date += 1;
            await intentRepo.save(this.intentRow(t, body.course_id, actor.sub, dueDate, 'updated_due_date', existing.id));
            outcomes.push({ user_id: t.userId, user_name: u.name, outcome: 'updated_due_date', enrolment_id: existing.id, due_date: dueDate ? dueDate.toISOString() : null });
          } else {
            summary.skipped_duplicate += 1;
            await intentRepo.save(this.intentRow(t, body.course_id, actor.sub, dueDate, 'skipped_duplicate', existing.id));
            outcomes.push({ user_id: t.userId, user_name: u.name, outcome: 'skipped_duplicate', enrolment_id: existing.id, due_date: existing.dueDate ? existing.dueDate.toISOString() : null });
          }
          continue;
        }

        const ended = await enrolRepo.findOne({
          where: { userId: t.userId, courseId: body.course_id, status: In(ENDED_STATUSES) },
          order: { enrolledAt: 'DESC' },
        });
        if (ended) {
          summary.skipped_ended += 1;
          await intentRepo.save(this.intentRow(t, body.course_id, actor.sub, dueDate, 'skipped_ended', ended.id));
          outcomes.push({ user_id: t.userId, user_name: u.name, outcome: 'skipped_ended', enrolment_id: ended.id, due_date: null });
          continue;
        }

        const created = await this.createEnrolment(m, {
          courseId: body.course_id,
          userId: t.userId,
          sourceType: t.sourceType,
          sourceDepartmentId: t.sourceDepartmentId,
          sourceCohortId: t.sourceCohortId,
          enrolledBy: actor.sub,
          dueDate,
          course,
        });
        createdIds.push(created.id);
        summary.created += 1;
        await intentRepo.save(this.intentRow(t, body.course_id, actor.sub, dueDate, 'created', created.id));
        outcomes.push({ user_id: t.userId, user_name: u.name, outcome: 'created', enrolment_id: created.id, due_date: dueDate ? dueDate.toISOString() : null });
        if (body.notify_in_app === false) continue;
        await this.notifications.create(m, {
          userId: t.userId,
          eventKey: 'enrolment_created',
          title: 'New course assigned',
          body: `You've been enrolled in ${course.title}.`,
          icon: 'book-open',
          actionUrl: `/courses/${created.id}`,
          actionLabel: 'Start course',
          metadata: { course_id: body.course_id, enrolment_id: created.id },
        });
      }
      if (summary.created || summary.updated_due_date) {
        const names = (o: string) => outcomes.filter((x) => x.outcome === o).map((x) => x.user_name ?? 'Unnamed');
        const enrolled = names('created');
        const redated = names('updated_due_date');
        await this.audit.logWith(m, {
          action: 'enrolment.assigned',
          category: 'enrolment',
          entityType: 'course',
          entityId: course.id,
          entityLabel: course.title,
          details: {
            enrolled: summary.created,
            due_date_updated: summary.updated_due_date,
            already_enrolled: summary.skipped_duplicate,
            ...(summary.skipped_ended ? { ended_before_skipped: summary.skipped_ended } : {}),
            inactive_skipped: summary.skipped_deactivated_user,
            learners: enrolled.slice(0, NAMES_ON_ROW).join(', ') + (enrolled.length > NAMES_ON_ROW ? ` and ${enrolled.length - NAMES_ON_ROW} more` : ''),
            ...(redated.length ? { due_date_updated_for: redated.slice(0, NAMES_ON_ROW).join(', ') } : {}),
            due_date: outcomes.find((x) => x.due_date)?.due_date ?? null,
          },
        });
      }
      return { summary, created_enrolment_ids: createdIds, outcomes };
    });

    if (idempotencyKey) IDEMPOTENCY.set(`${actor.tenant_id}:${idempotencyKey}`, { at: Date.now(), body: result });
    return result;
  }

  async dryRun(body: AssignBody) {
    this.checkAssignBody(body);
    return this.tenantDb.runInTenant(async (m) => {
      const course = await this.loadAssignableCourse(m, body.course_id, true);
      const resolved = this.applySourceOverride(await this.resolveTargets(m, body), body);
      const users = await this.loadUsers(m, resolved.map((r) => r.userId));

      const preview = { created: 0, updated_due_date: 0, skipped_duplicate: 0, skipped_ended: 0, skipped_deactivated_user: 0, intent_count: 0 };
      const sampleConflicts: unknown[] = [];
      const enrolRepo = m.getRepository(Enrolment);

      for (const t of resolved) {
        const u = users.get(t.userId);
        const dueDate = EnrolmentRollupService.resolveDueDate(body.due_date_mode, body.due_date_value, course);
        preview.intent_count += 1;
        if (!u || u.status === 'deactivated' || u.deleted_at) {
          preview.skipped_deactivated_user += 1;
          if (sampleConflicts.length < 10)
            sampleConflicts.push({ user_id: t.userId, user_name: u?.name ?? null, user_email: u?.email ?? null, reason: 'deactivated_user', existing_status: null, existing_due_date: null });
          continue;
        }
        const existing = await enrolRepo.findOne({ where: { userId: t.userId, courseId: body.course_id, status: 'active' } });
        if (existing) {
          if (!body.leave_enrolled_as_is && this.dueDateDiffers(existing.dueDate, dueDate)) preview.updated_due_date += 1;
          else preview.skipped_duplicate += 1;
          if (sampleConflicts.length < 10)
            sampleConflicts.push({
              user_id: t.userId, user_name: u.name, user_email: u.email, reason: 'already_enrolled',
              existing_status: existing.status, existing_due_date: existing.dueDate ? existing.dueDate.toISOString() : null,
            });
          continue;
        }
        const ended = await enrolRepo.findOne({ where: { userId: t.userId, courseId: body.course_id, status: In(ENDED_STATUSES) }, order: { enrolledAt: 'DESC' } });
        if (ended) {
          preview.skipped_ended += 1;
          if (sampleConflicts.length < 10)
            sampleConflicts.push({
              user_id: t.userId, user_name: u.name, user_email: u.email, reason: 'ended_before',
              existing_status: ended.status, existing_due_date: null,
            });
          continue;
        }
        preview.created += 1;
      }

      const resp: Record<string, unknown> = { preview, sample_conflicts: sampleConflicts, resolved_target_size: resolved.length };
      if (course.status !== 'published')
        resp.warnings = [{ code: 'course_not_published', message: 'This course is in Draft. Publish it before assigning.' }];
      return resp;
    });
  }

  // ---- list / detail --------------------------------------------------------

  async listForCourse(courseId: string, q: Record<string, unknown>, actor: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertCourseVisible(m, courseId, actor);

      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 25));
      const params: unknown[] = [courseId];
      const where: string[] = ['e.course_id = $1'];
      const add = (clause: string, val: unknown) => { params.push(val); where.push(clause.replace('?', `$${params.length}`)); };

      const statuses = this.arr(q.status);
      if (statuses.length) add('e.status = ANY(?)', statuses);
      const sources = this.arr(q.source_type);
      if (sources.length) add('e.source_type = ANY(?)', sources);
      if (q.department_id) add('u.department_id = ?', q.department_id);
      if (q.cohort_id) add('EXISTS (SELECT 1 FROM cohort_members cm WHERE cm.cohort_id = ? AND cm.user_id = e.user_id)', q.cohort_id);
      if (q.is_overdue === 'true') add('e.is_overdue = ?', true);
      if (q.is_overdue === 'false') add('e.is_overdue = ?', false);
      if (q.progress_min != null) add('e.progress_percent >= ?', Number(q.progress_min));
      if (q.progress_max != null) add('e.progress_percent <= ?', Number(q.progress_max));
      if (q.due_before) add('e.due_date < ?', q.due_before);
      if (q.due_after) add('e.due_date > ?', q.due_after);

      let whereSql = where.join(' AND ');
      if (q.search) {
        // Email is encrypted — a full address matches by hash, anything else by name.
        whereSql += ` AND ${nameOrEmailSearchSql('u', String(q.search), params)}`;
      }

      const sortMap: Record<string, string> = {
        enrolled_at: 'e.enrolled_at', due_date: 'e.due_date', progress_percent: 'e.progress_percent', last_accessed_at: 'e.last_accessed_at',
      };
      const sortCol = sortMap[String(q.sort_by)] ?? 'e.enrolled_at';
      const sortDir = String(q.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

      const baseFrom = `FROM enrolments e JOIN users u ON u.id = e.user_id LEFT JOIN departments d ON d.id = u.department_id`;
      const total = Number((await m.query(`SELECT COUNT(*)::int AS c ${baseFrom} WHERE ${whereSql}`, params))[0].c);

      params.push(pageSize); params.push((page - 1) * pageSize);
      const rows = await m.query(
        `SELECT e.*, u.name AS u_name, u.email_enc AS u_email_enc, u.designation AS u_designation,
                u.status AS u_status, u.department_id AS u_dept_id, d.name AS u_dept_name,
                eb.name AS enrolled_by_name,
                CASE WHEN sd.deleted_at IS NOT NULL THEN sd.name || ' (deleted)' ELSE sd.name END AS source_dept_name, sc.name AS source_cohort_name
         ${baseFrom}
         LEFT JOIN users eb ON eb.id = e.enrolled_by
         LEFT JOIN departments sd ON sd.id = e.source_department_id
         LEFT JOIN cohorts sc ON sc.id = e.source_cohort_id
         WHERE ${whereSql}
         ORDER BY ${sortCol} ${sortDir} NULLS LAST
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );

      const agg = await m.query(
        `SELECT status, COUNT(*)::int AS c,
                COUNT(*) FILTER (WHERE is_overdue AND status='active')::int AS overdue,
                COUNT(*) FILTER (WHERE started_at IS NULL AND status='active')::int AS not_started
         FROM enrolments WHERE course_id = $1 GROUP BY status`,
        [courseId],
      );
      const byStatus = { active: 0, completed: 0, expired: 0, cancelled: 0 };
      let overdueCount = 0, notStarted = 0, aggTotal = 0;
      for (const r of agg) {
        byStatus[r.status as keyof typeof byStatus] = r.c;
        overdueCount += r.overdue; notStarted += r.not_started; aggTotal += r.c;
      }

      return {
        data: rows.map((r: Record<string, unknown>) => this.listItem(r)),
        aggregates: { total: aggTotal, by_status: byStatus, overdue_count: overdueCount, not_started_count: notStarted },
        pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
      };
    });
  }

  async detail(enrolmentId: string, actor: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      const e = await m.getRepository(Enrolment).findOne({ where: { id: enrolmentId } });
      if (!e) throw this.notFound();
      const course = await m.getRepository(Course).findOne({ where: { id: e.courseId } });
      if (!course) throw this.notFound();
      // visibility: admin, course owner/collaborator, or the learner themself
      const isSelf = e.userId === actor.sub;
      if (!isSelf) await this.assertCourseVisible(m, e.courseId, actor);

      const listRow = (await m.query(
        `SELECT e.*, u.name AS u_name, u.email_enc AS u_email_enc, u.designation AS u_designation, u.status AS u_status,
                u.department_id AS u_dept_id, d.name AS u_dept_name, eb.name AS enrolled_by_name,
                CASE WHEN sd.deleted_at IS NOT NULL THEN sd.name || ' (deleted)' ELSE sd.name END AS source_dept_name, sc.name AS source_cohort_name
         FROM enrolments e JOIN users u ON u.id = e.user_id LEFT JOIN departments d ON d.id = u.department_id
         LEFT JOIN users eb ON eb.id = e.enrolled_by LEFT JOIN departments sd ON sd.id = e.source_department_id
         LEFT JOIN cohorts sc ON sc.id = e.source_cohort_id WHERE e.id = $1`,
        [enrolmentId],
      ))[0];

      const modules = await m.getRepository(CourseModule).find({ where: { courseId: e.courseId }, order: { sortOrder: 'ASC' } });
      const lessons = await m.getRepository(Lesson).find({ where: { courseId: e.courseId }, order: { sortOrder: 'ASC' } });
      const lp = await m.getRepository(LessonProgress).find({ where: { enrolmentId } });
      const lpByLesson = new Map(lp.map((p) => [p.lessonId, p]));
      const mp: Record<string, unknown>[] = await m.query(`SELECT * FROM module_progress WHERE enrolment_id = $1`, [enrolmentId]);
      const mpByModule = new Map<string, Record<string, unknown>>(mp.map((r) => [String(r.module_id), r]));

      const moduleDtos = modules.map((mod, i) => {
        const modLessons = lessons.filter((l) => l.moduleId === mod.id);
        const mpr = mpByModule.get(mod.id);
        return {
          id: mod.id, title: mod.title, position: i + 1,
          status: (mpr?.status as string) ?? 'not_started',
          lessons_completed: Number(mpr?.lessons_completed ?? 0),
          total_required_lessons: Number(mpr?.total_required_lessons ?? modLessons.filter((l) => l.isRequired).length),
          completed_at: mpr?.completed_at ? new Date(mpr.completed_at as string).toISOString() : null,
          lessons: modLessons.map((l, j) => {
            const p = lpByLesson.get(l.id);
            return {
              id: l.id, title: l.title, content_type: l.contentType, is_required: l.isRequired, position: j + 1,
              status: p?.status ?? 'not_started',
              completion_method: p?.completionMethod ?? null,
              completed_at: p?.completedAt ? p.completedAt.toISOString() : null,
              time_spent_seconds: p?.timeSpentSeconds ?? 0,
              best_score_percent: p?.bestScorePercent != null ? Number(p.bestScorePercent) : null,
            };
          }),
        };
      });

      const attempts = await m.query(
        `SELECT qa.id, qa.quiz_id, q.lesson_id, l.title AS lesson_title, qa.attempt_number, qa.status,
                qa.started_at, qa.submitted_at, qa.score_percent, qa.passed
         FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id LEFT JOIN lessons l ON l.id = q.lesson_id
         WHERE qa.enrolment_id = $1 ORDER BY qa.started_at ASC`,
        [enrolmentId],
      );

      // OP144: the learner's other active enrolment in this course, if any. Re-enrol refuses while one
      // exists (`active_enrolment_exists`), so the admin page greys Re-enrol out and links to it instead.
      const otherActive = e.status === 'active' ? null : await m.getRepository(Enrolment).findOne({
        where: { userId: e.userId, courseId: e.courseId, status: 'active' }, select: { id: true },
      });

      return {
        enrolment: this.listItem(listRow),
        active_enrolment_id: otherActive?.id ?? null,
        course: {
          id: course.id, title: course.title, slug: course.slug, drip_mode: course.dripMode,
          status: course.status, // OP189: Re-enrol is hidden on an archived course
          validity_period_days: course.validityPeriodDays, re_enrolment_policy: course.reEnrolmentPolicy,
          // OP159: Re-enrol on this page offers "Use course default" like the Assign screen.
          default_due_date_offset_days: course.defaultDueDateOffsetDays,
        },
        modules: moduleDtos,
        quiz_attempts: (attempts as Record<string, unknown>[]).map((a) => ({
          id: a.id, quiz_id: a.quiz_id, lesson_id: a.lesson_id, lesson_title: a.lesson_title,
          attempt_number: a.attempt_number, status: a.status,
          started_at: a.started_at ? new Date(a.started_at as string).toISOString() : null,
          submitted_at: a.submitted_at ? new Date(a.submitted_at as string).toISOString() : null,
          score_percent: a.score_percent != null ? Number(a.score_percent) : null, passed: a.passed,
        })),
        // OP160 (user 3a): per quiz, how many attempts are used and whether "Give one more attempt" applies.
        quizzes: await this.quizAttemptStates(m, e),
      };
    });
  }

  // ---- due-date mutations ---------------------------------------------------

  async updateDueDate(enrolmentId: string, body: { due_date_mode?: DueDateMode; due_date_value?: unknown }) {
    return this.tenantDb.runInTenant(async (m) => {
      const e = await m.getRepository(Enrolment).findOne({ where: { id: enrolmentId } });
      if (!e) throw this.notFound();
      if (e.status !== 'active') throw this.enrolmentNotActive();
      const due = EnrolmentRollupService.resolveDueDate(body.due_date_mode, body.due_date_value);
      const was = e.dueDate ? new Date(e.dueDate).toISOString() : null;
      e.dueDate = due;
      e.isOverdue = due ? due.getTime() < Date.now() : false;
      await m.getRepository(Enrolment).save(e);
      await this.audit.logWith(m, {
        action: 'enrolment.due_date_changed',
        category: 'enrolment',
        entityType: 'enrolment',
        entityId: e.id,
        entityLabel: await this.enrolmentLabel(m, e),
        before: { due_date: was },
        after: { due_date: due ? due.toISOString() : null },
      });
      return { id: e.id, due_date: due ? due.toISOString() : null, is_overdue: e.isOverdue };
    });
  }

  async bulkDueDate(body: { enrolment_ids?: string[]; due_date_mode?: DueDateMode; due_date_value?: unknown }) {
    const ids = body.enrolment_ids ?? [];
    if (ids.length > 500)
      throw new UnprocessableEntityException({ error: { code: 'too_many_ids', message: 'Maximum 500 enrolment_ids per request.' } });
    return this.tenantDb.runInTenant(async (m) => {
      const due = EnrolmentRollupService.resolveDueDate(body.due_date_mode, body.due_date_value);
      const repo = m.getRepository(Enrolment);
      let updated = 0, skipped = 0;
      const errors: Array<{ enrolment_id: string; error: string }> = [];
      for (const id of ids) {
        const e = await repo.findOne({ where: { id } });
        if (!e) { errors.push({ enrolment_id: id, error: 'not_found' }); continue; }
        if (e.status !== 'active') { skipped += 1; errors.push({ enrolment_id: id, error: 'enrolment_not_active' }); continue; }
        e.dueDate = due;
        e.isOverdue = due ? due.getTime() < Date.now() : false;
        await repo.save(e);
        updated += 1;
      }
      if (updated) {
        await this.audit.logWith(m, {
          action: 'enrolment.due_date_changed_bulk',
          category: 'enrolment',
          entityLabel: `${updated} enrolment${updated === 1 ? '' : 's'}`,
          after: { due_date: due ? due.toISOString() : null },
          details: { updated, skipped },
        });
      }
      return { updated, skipped, errors };
    });
  }

  // ---- cancel / re-enrol ----------------------------------------------------

  async cancel(enrolmentId: string, body: { reason?: string }, actor: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      const e = await m.getRepository(Enrolment).findOne({ where: { id: enrolmentId } });
      if (!e) throw this.notFound();
      if (e.status !== 'active') throw this.enrolmentNotActive();
      e.status = 'cancelled';
      e.isOverdue = false;
      e.overdueFlaggedAt = null;
      e.cancelledAt = new Date();
      e.cancelledBy = actor.sub;
      await m.getRepository(Enrolment).save(e);
      const admin = await m.query(`SELECT name FROM users WHERE id = $1`, [actor.sub]);
      // The reason has no column of its own: it is kept on the audit row (OP71).
      await this.audit.logWith(m, {
        action: 'enrolment.cancelled',
        category: 'enrolment',
        entityType: 'enrolment',
        entityId: e.id,
        entityLabel: await this.enrolmentLabel(m, e),
        before: { status: 'active' },
        after: { status: 'cancelled' },
        details: typeof body.reason === 'string' && body.reason.trim() ? { reason: body.reason.trim().slice(0, 500) } : undefined,
      });
      return {
        id: e.id, status: 'cancelled', cancelled_at: e.cancelledAt.toISOString(),
        cancelled_by: { id: actor.sub, name: admin[0]?.name ?? null },
      };
    });
  }

  async reEnrol(enrolmentId: string, body: { due_date_mode?: DueDateMode; due_date_value?: unknown; preserve_prior_progress?: boolean }, actor: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      const prior = await m.getRepository(Enrolment).findOne({ where: { id: enrolmentId } });
      if (!prior) throw this.notFound();
      const course = await m.getRepository(Course).findOne({ where: { id: prior.courseId } });
      if (!course) throw this.notFound();
      // OP189 (DEC-218 Q9): an archived course takes no new enrolments, re-enrolments included
      // (normal enrol and auto re-enrol already refuse it).
      if (course.status === 'archived')
        throw new ConflictException({
          error: { code: 'course_archived', message: "Archived courses can't be assigned to new learners. Unarchive the course first." },
        });
      // OP189 (user 2026-12-05): a completed enrolment is re-enrolled fresh. Copying every lesson
      // would complete the new enrolment at once and issue a new certificate, so no refresher happens.
      if (prior.status === 'completed' && body.preserve_prior_progress)
        throw new UnprocessableEntityException({
          error: { code: 'reenrol_completed_starts_fresh', message: 'A completed enrolment is re-enrolled fresh; its lessons are not copied.' },
        });
      const active = await m.getRepository(Enrolment).findOne({ where: { userId: prior.userId, courseId: prior.courseId, status: 'active' } });
      if (active)
        throw new ConflictException({ error: { code: 'active_enrolment_exists', message: 'An active enrolment already exists; cancel it first.' } });

      const dueDate = EnrolmentRollupService.resolveDueDate(body.due_date_mode, body.due_date_value, course);
      const created = await this.createEnrolment(m, {
        courseId: prior.courseId, userId: prior.userId, sourceType: 'individual', sourceDepartmentId: null, sourceCohortId: null,
        enrolledBy: actor.sub, dueDate, course, previousEnrolmentId: prior.id, preservePriorProgress: !!body.preserve_prior_progress,
      });

      if (body.preserve_prior_progress) {
        const priorCompleted = await m.getRepository(LessonProgress).find({ where: { enrolmentId: prior.id, status: 'completed' } });
        const lpRepo = m.getRepository(LessonProgress);
        let copied = 0;
        for (const p of priorCompleted) {
          // Quiz lessons are NOT preserved — re-enrolment is a fresh quiz history
          // (spec §1), so a quiz lesson must be re-passed to count as complete.
          const lesson = await m.getRepository(Lesson).findOne({ where: { id: p.lessonId } });
          if (!lesson || lesson.contentType === 'quiz') continue;
          await lpRepo.save(lpRepo.create({
            enrolmentId: created.id, lessonId: p.lessonId, userId: p.userId, courseId: p.courseId,
            status: 'completed', completionMethod: p.completionMethod ?? 'engagement', completedAt: p.completedAt ?? new Date(),
          }));
          copied += 1;
        }
        // recompute so the new enrolment's counters reflect the copied lessons
        await this.rollup.recompute(m, created.id);
        // OP210 (answers 2026-12-05): kept lessons mean the learner did start this work, so the new
        // enrolment carries the old start and last-opened times; Home then lists it under "Continue
        // learning", not "Not started yet". Only when at least one lesson was really copied.
        if (copied > 0)
          await m.getRepository(Enrolment).update({ id: created.id }, { startedAt: prior.startedAt, lastAccessedAt: prior.lastAccessedAt });
      }

      await this.notifications.create(m, {
        userId: prior.userId, eventKey: 're_enrolled', title: 'Re-enrolled in course',
        body: `You've been re-enrolled in ${course.title}.`, icon: 'refresh',
        actionUrl: `/courses/${created.id}`, actionLabel: 'Start course',
        metadata: { new_enrolment_id: created.id, previous_enrolment_id: prior.id, course_id: prior.courseId },
      });

      await this.audit.logWith(m, {
        action: 'enrolment.re_enrolled',
        category: 'enrolment',
        entityType: 'enrolment',
        entityId: created.id,
        entityLabel: await this.enrolmentLabel(m, created),
        details: { progress_kept: !!body.preserve_prior_progress, due_date: dueDate ? dueDate.toISOString() : null },
      });

      const full = await this.detail(created.id, actor).catch(() => null);
      return { new_enrolment: full?.enrolment ?? { id: created.id }, previous_enrolment_id: prior.id };
    });
  }

  /**
   * LF12 (DEC-107): the new enrolment made by "Auto re-enrol" when a completion expires.
   * Always a fresh start (nothing carried over), due date from the course default, made by
   * the system (enrolled_by empty). The caller checks the learner, course and active-enrolment rules.
   */
  async createAutoRenewal(m: EntityManager, prior: Enrolment, course: Course): Promise<Enrolment> {
    return this.createEnrolment(m, {
      courseId: prior.courseId, userId: prior.userId, sourceType: 'auto_renew', sourceDepartmentId: null, sourceCohortId: null,
      enrolledBy: null, dueDate: EnrolmentRollupService.resolveDueDate('course_default', null, course), course,
      previousEnrolmentId: prior.id, preservePriorProgress: false,
    });
  }

  // ---- intents audit (§2) ---------------------------------------------------

  async listIntents(courseId: string, q: Record<string, unknown>, actor: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.assertCourseVisibleAdmin(m, courseId, actor);
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 25));
      const params: unknown[] = [courseId];
      let where = 'i.course_id = $1';
      const resolutions = this.arr(q.resolution).map((r) => (r === 'skipped_deactivated_user' ? 'skipped_unenrolled_user' : r));
      if (resolutions.length) { params.push(resolutions); where += ` AND i.resolution = ANY($${params.length})`; }
      if (q.requested_by) { params.push(q.requested_by); where += ` AND i.requested_by = $${params.length}`; }
      if (q.from) { params.push(q.from); where += ` AND i.created_at >= $${params.length}`; }
      if (q.to) { params.push(q.to); where += ` AND i.created_at <= $${params.length}`; }
      const dir = String(q.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

      const total = Number((await m.query(`SELECT COUNT(*)::int c FROM enrolment_intents i WHERE ${where}`, params))[0].c);
      params.push(pageSize); params.push((page - 1) * pageSize);
      const rows = await m.query(
        `SELECT i.*, u.name AS u_name, rb.name AS rb_name, sc.name AS source_cohort_name, CASE WHEN sd.deleted_at IS NOT NULL THEN sd.name || ' (deleted)' ELSE sd.name END AS source_dept_name
         FROM enrolment_intents i JOIN users u ON u.id = i.user_id LEFT JOIN users rb ON rb.id = i.requested_by
         LEFT JOIN cohorts sc ON sc.id = i.source_cohort_id LEFT JOIN departments sd ON sd.id = i.source_department_id
         WHERE ${where} ORDER BY i.created_at ${dir} LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return {
        data: (rows as Record<string, unknown>[]).map((r) => ({
          id: r.id,
          user: { id: r.user_id, name: r.u_name },
          source_type: r.source_type,
          source: r.source_cohort_name ? { id: r.source_cohort_id, name: r.source_cohort_name }
            : r.source_dept_name ? { id: r.source_department_id, name: r.source_dept_name } : null,
          requested_by: r.requested_by ? { id: r.requested_by, name: r.rb_name } : null,
          requested_due_date: r.requested_due_date ? new Date(r.requested_due_date as string).toISOString() : null,
          resolution: r.resolution === 'skipped_unenrolled_user' ? 'skipped_deactivated_user' : r.resolution,
          resulting_enrolment_id: r.resulting_enrolment_id,
          created_at: new Date(r.created_at as string).toISOString(),
        })),
        pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
      };
    });
  }

  // ---- helpers --------------------------------------------------------------

  private async createEnrolment(
    m: EntityManager,
    o: { courseId: string; userId: string; sourceType: string; sourceDepartmentId: string | null; sourceCohortId: string | null; enrolledBy: string | null; dueDate: Date | null; course: Course; previousEnrolmentId?: string; preservePriorProgress?: boolean },
  ): Promise<Enrolment> {
    const repo = m.getRepository(Enrolment);
    const total = await m.getRepository(Lesson).count({ where: { courseId: o.courseId, isRequired: true } });
    // LF5 (DEC-106): validity counts from completion, so expires_at is set when the course is completed.
    const expiresAt = null;
    const e = await repo.save(repo.create({
      courseId: o.courseId, userId: o.userId, sourceType: o.sourceType,
      sourceDepartmentId: o.sourceDepartmentId, sourceCohortId: o.sourceCohortId,
      enrolledBy: o.enrolledBy, status: 'active', dueDate: o.dueDate,
      isOverdue: o.dueDate ? o.dueDate.getTime() < Date.now() : false,
      expiresAt, totalRequiredLessons: total,
      previousEnrolmentId: o.previousEnrolmentId ?? null, preservePriorProgress: !!o.preservePriorProgress,
    }));
    await m.getRepository(Course).increment({ id: o.courseId }, 'enrolmentCount', 1);
    return e;
  }

  private intentRow(t: ResolvedTarget, courseId: string, requestedBy: string, dueDate: Date | null, resolution: string, resultingId: string | null) {
    const intent = new EnrolmentIntent();
    Object.assign(intent, {
      courseId, userId: t.userId, sourceType: t.sourceType,
      sourceDepartmentId: t.sourceDepartmentId, sourceCohortId: t.sourceCohortId,
      requestedBy, requestedDueDate: dueDate, resolution, resultingEnrolmentId: resultingId,
    });
    return intent;
  }

  /** Manager-initiated enrolments: re-source resolved targets as 'manager' (drops dept/cohort provenance). */
  private applySourceOverride(resolved: ResolvedTarget[], body: AssignBody): ResolvedTarget[] {
    if (body.source_type_override !== 'manager') return resolved;
    return resolved.map((t) => ({ ...t, sourceType: 'manager', sourceDepartmentId: null, sourceCohortId: null }));
  }

  /**
   * OP89: check the shape of an assign / dry-run body before it reaches the database,
   * so an empty or malformed id gets a clear 400, never a 500 from a constraint.
   */
  private checkAssignBody(body: AssignBody): void {
    const invalid = (message: string) =>
      new BadRequestException({ error: { code: 'validation_error', message } });
    if (!body || typeof body !== 'object') throw invalid('The request body is missing.');
    if (!isUUID(String(body.course_id ?? ''))) throw invalid('course_id must be a valid course id.');
    const t: unknown = body.targets ?? {};
    if (typeof t !== 'object' || t === null || Array.isArray(t)) throw invalid('targets must be an object.');
    for (const key of ['user_ids', 'department_ids', 'cohort_ids'] as const) {
      const ids = (t as Record<string, unknown>)[key];
      if (ids === undefined) continue;
      if (!Array.isArray(ids)) throw invalid(`targets.${key} must be a list of ids.`);
      if (ids.some((id) => typeof id !== 'string' || !isUUID(id)))
        throw invalid(`Every id in targets.${key} must be a valid id.`);
    }
  }

  private async resolveTargets(m: EntityManager, body: AssignBody): Promise<ResolvedTarget[]> {
    const t = body.targets ?? {};
    const userIds = t.user_ids ?? [], deptIds = t.department_ids ?? [], cohortIds = t.cohort_ids ?? [];
    if (!userIds.length && !deptIds.length && !cohortIds.length)
      throw new BadRequestException({ error: { code: 'validation_error', message: 'At least one target must be supplied.' } });

    const map = new Map<string, ResolvedTarget>();
    // Priority: department (lowest) → cohort → individual (highest); later wins.
    for (const deptId of deptIds) {
      const users = await m.query(`SELECT id FROM users WHERE department_id = $1 AND deleted_at IS NULL`, [deptId]);
      for (const u of users) map.set(u.id, { userId: u.id, sourceType: 'department', sourceDepartmentId: deptId, sourceCohortId: null });
    }
    for (const cohortId of cohortIds) {
      const members = await m.query(`SELECT user_id FROM cohort_members WHERE cohort_id = $1`, [cohortId]);
      for (const mem of members) map.set(mem.user_id, { userId: mem.user_id, sourceType: 'cohort', sourceDepartmentId: null, sourceCohortId: cohortId });
    }
    for (const uid of userIds) map.set(uid, { userId: uid, sourceType: 'individual', sourceDepartmentId: null, sourceCohortId: null });
    return [...map.values()];
  }

  private async loadUsers(m: EntityManager, ids: string[]) {
    type UserRow = { id: string; name: string; email: string; status: string; deleted_at: string | null };
    const map = new Map<string, UserRow>();
    if (!ids.length) return map;
    const rows: Array<Omit<UserRow, 'email'> & { email_enc: string }> = await m.query(
      `SELECT id, name, email_enc, status, deleted_at FROM users WHERE id = ANY($1)`, [ids],
    );
    for (const { email_enc, ...r } of rows) {
      map.set(r.id, { ...r, email: decryptEmailSafe(email_enc) });
    }
    return map;
  }

  private async loadAssignableCourse(m: EntityManager, courseId: string, allowDraft: boolean): Promise<Course> {
    const course = await m.getRepository(Course).findOne({ where: { id: courseId } });
    if (!course || course.status === 'archived') throw this.notFound();
    if (!allowDraft && course.status !== 'published')
      throw new UnprocessableEntityException({ error: { code: 'course_not_published', message: 'Only published courses can be assigned.' } });
    return course;
  }

  private dueDateDiffers(a: Date | null, b: Date | null): boolean {
    const av = a ? new Date(a).getTime() : null;
    const bv = b ? b.getTime() : null;
    return av !== bv;
  }

  private listItem(r: Record<string, unknown>) {
    const src = r.source_type as string;
    const source = src === 'cohort' && r.source_cohort_name ? { id: r.source_cohort_id, name: r.source_cohort_name }
      : src === 'department' && r.source_dept_name ? { id: r.source_department_id, name: r.source_dept_name } : null;
    const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
    return {
      id: r.id,
      user: {
        id: r.user_id, name: r.u_name, email: decryptEmailSafe(r.u_email_enc as string), designation: r.u_designation ?? null,
        department: r.u_dept_id ? { id: r.u_dept_id, name: r.u_dept_name } : null,
        is_active: r.u_status === 'active',
      },
      source_type: src,
      source,
      enrolled_by: r.enrolled_by ? { id: r.enrolled_by, name: r.enrolled_by_name } : null,
      enrolled_at: iso(r.enrolled_at), started_at: iso(r.started_at), completed_at: iso(r.completed_at),
      expires_at: iso(r.expires_at), due_date: iso(r.due_date), is_overdue: r.is_overdue,
      status: r.status, progress_percent: Number(r.progress_percent),
      lessons_completed_count: r.lessons_completed_count, total_required_lessons: r.total_required_lessons,
      last_accessed_at: iso(r.last_accessed_at),
      last_reminded_at: iso(r.last_reminded_at),
    };
  }

  /**
   * LF17: "Send reminder". An in-app "Course reminder" notice to the learner, at most once per
   * enrolment per 24 hours (saved on the enrolment, so it holds across admins and reloads).
   * Refused when the enrolment is not active or the workspace switched the notice type off.
   */
  async remind(enrolmentId: string, actor: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      const e = await m.getRepository(Enrolment).findOne({ where: { id: enrolmentId } });
      if (!e) throw this.notFound();
      await this.assertCourseVisible(m, e.courseId, actor);
      if (e.status !== 'active') throw this.enrolmentNotActive();
      const course = await m.getRepository(Course).findOne({ where: { id: e.courseId } });
      if (!course) throw this.notFound();

      const prev: { last_reminded_at: Date | null; last_reminded_by: string | null } = (
        await m.query(`SELECT last_reminded_at, last_reminded_by FROM enrolments WHERE id = $1`, [enrolmentId])
      )[0];
      // One atomic claim: a double click or a second admin cannot both pass.
      const claimed = await m.query(
        `UPDATE enrolments SET last_reminded_at = now(), last_reminded_by = $2
         WHERE id = $1 AND status = 'active' AND (last_reminded_at IS NULL OR last_reminded_at <= now() - interval '24 hours')
         RETURNING last_reminded_at`,
        [enrolmentId, actor.sub],
      );
      const row = (Array.isArray(claimed[0]) ? claimed[0] : claimed)[0] as { last_reminded_at: Date } | undefined;
      if (!row) {
        const next = prev.last_reminded_at ? new Date(new Date(prev.last_reminded_at).getTime() + 86_400_000) : null;
        throw new ConflictException({
          error: {
            code: 'reminder_too_soon',
            message: 'A reminder was already sent in the last 24 hours. You can send the next one later.',
            next_allowed_at: next ? next.toISOString() : null,
          },
        });
      }

      const due = e.dueDate
        ? ` It is due on ${new Date(e.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: await workspaceTimeZone(m) })}.` // OP224
        : '';
      const sent = await this.notifications.create(m, {
        userId: e.userId,
        eventKey: 'enrolment_reminder',
        title: `Reminder: ${course.title}`,
        body: `Your admin reminded you to continue this course.${due} You are ${Math.round(Number(e.progressPercent ?? 0))}% done.`,
        icon: 'book-open',
        actionUrl: `/courses/${e.id}`,
        actionLabel: 'Continue course',
        metadata: { course_id: e.courseId, enrolment_id: e.id, reminded_by: actor.sub },
      });
      if (!sent) {
        // Switched off for the workspace: nothing was sent, so give the slot back.
        await m.query(`UPDATE enrolments SET last_reminded_at = $2, last_reminded_by = $3 WHERE id = $1`, [
          enrolmentId,
          prev.last_reminded_at,
          prev.last_reminded_by,
        ]);
        throw new ConflictException({
          error: {
            code: 'reminder_off',
            message: 'Course reminders are switched off for this workspace in Notification settings.',
          },
        });
      }
      await this.audit.logWith(m, {
        action: 'enrolment.reminder_sent',
        category: 'enrolment',
        entityType: 'enrolment',
        entityId: e.id,
        entityLabel: await this.enrolmentLabel(m, e),
      });
      return { id: e.id, last_reminded_at: new Date(row.last_reminded_at).toISOString() };
    });
  }

  // ---- OP160 (user 3a): "Give one more attempt" ------------------------------

  /** Per quiz in the course: attempts used, the limit, extra attempts given, and whether one more can be given. */
  private async quizAttemptStates(m: EntityManager, e: Enrolment) {
    const rows: Array<{ quiz_id: string; lesson_title: string | null; max_attempts: number | null; used: number; passed: boolean; grants: number }> =
      await m.query(
        `SELECT q.id AS quiz_id, l.title AS lesson_title, q.max_attempts,
                (SELECT count(*)::int FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.enrolment_id = $2 AND a.status IN ('submitted','timed_out')) AS used,
                EXISTS (SELECT 1 FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.enrolment_id = $2 AND a.passed) AS passed,
                (SELECT count(*)::int FROM quiz_attempt_grants g WHERE g.quiz_id = q.id AND g.enrolment_id = $2) AS grants
         FROM quizzes q JOIN lessons l ON l.id = q.lesson_id AND l.deleted_at IS NULL
         WHERE q.course_id = $1 ORDER BY l.sort_order ASC`,
        [e.courseId, e.id],
      );
    return rows.map((r) => ({
      quiz_id: r.quiz_id,
      lesson_title: r.lesson_title,
      attempts_used: r.used,
      max_attempts: r.max_attempts,
      extra_attempts: r.grants,
      passed: r.passed,
      can_give_attempt: this.canGiveAttempt(e, r.max_attempts, r.used, r.grants, r.passed),
    }));
  }

  /** One more attempt only helps an active enrolment that has used every attempt (given ones too) without passing. */
  private canGiveAttempt(e: Enrolment, maxAttempts: number | null, used: number, grants: number, passed: boolean): boolean {
    const limit = attemptLimit({ maxAttempts }, { count: grants, lastAt: null });
    return e.status === 'active' && !passed && !!limit && used >= limit;
  }

  async giveExtraAttempt(enrolmentId: string, quizId: string, actor: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      const e = await m.getRepository(Enrolment).findOne({ where: { id: enrolmentId } });
      if (!e) throw this.notFound();
      // Same lock as a quiz start (SEC67), so a grant and a start, or two grants, do not cross.
      await m.query(`SELECT id FROM enrolments WHERE id = $1 FOR UPDATE`, [enrolmentId]);
      const [quiz] = await m.query(
        `SELECT q.id, q.max_attempts, q.lesson_id, l.title AS lesson_title FROM quizzes q
         LEFT JOIN lessons l ON l.id = q.lesson_id WHERE q.id = $1 AND q.course_id = $2`,
        [quizId, e.courseId],
      );
      if (!quiz) throw this.notFound();
      if (e.status !== 'active') throw this.enrolmentNotActive();
      const [st] = await m.query(
        `SELECT count(*) FILTER (WHERE status IN ('submitted','timed_out'))::int AS used, coalesce(bool_or(passed), false) AS passed
         FROM quiz_attempts WHERE quiz_id = $1 AND enrolment_id = $2`,
        [quizId, enrolmentId],
      );
      const grants = await loadQuizGrants(m, quizId, enrolmentId);
      if (!this.canGiveAttempt(e, quiz.max_attempts, st.used, grants.count, st.passed))
        throw new ConflictException({
          error: {
            code: 'extra_attempt_not_needed',
            message: 'One more attempt can be given only when the learner has used every attempt and has not passed.',
          },
        });

      await m.query(`INSERT INTO quiz_attempt_grants (quiz_id, enrolment_id, granted_by) VALUES ($1, $2, $3)`, [
        quizId,
        enrolmentId,
        actor.sub,
      ]);
      const title = quiz.lesson_title ?? 'Quiz';
      await this.notifications.create(m, {
        userId: e.userId,
        eventKey: 'quiz_extra_attempt',
        title: `One more attempt: ${title}`,
        body: 'Your admin gave you one more attempt at this quiz. You can take it now.',
        icon: 'rotate-ccw',
        actionUrl: quiz.lesson_id ? `/courses/${e.id}/lessons/${quiz.lesson_id}` : `/courses/${e.id}`,
        actionLabel: 'Open quiz',
        metadata: { course_id: e.courseId, enrolment_id: e.id, quiz_id: quizId, granted_by: actor.sub },
      });
      await this.audit.logWith(m, {
        action: 'quiz.extra_attempt_granted',
        category: 'quiz',
        entityType: 'quiz',
        entityId: quizId,
        entityLabel: `${title} → ${(await m.query(`SELECT name FROM users WHERE id = $1`, [e.userId]))[0]?.name ?? 'Learner'}`,
        courseId: e.courseId,
        details: { enrolment_id: e.id, attempts_used: st.used, max_attempts: quiz.max_attempts, extra_attempts: grants.count + 1 },
      });
      return { quiz_id: quizId, extra_attempts: grants.count + 1, max_attempts: attemptLimit({ maxAttempts: quiz.max_attempts }, { count: grants.count + 1, lastAt: null }) };
    });
  }

  private arr(v: unknown): string[] {
    if (v == null) return [];
    return Array.isArray(v) ? (v as string[]) : [String(v)];
  }

  private async assertCourseVisible(m: EntityManager, courseId: string, actor: AccessTokenPayload) {
    const course = await m.getRepository(Course).findOne({ where: { id: courseId } });
    if (!course) throw this.notFound();
    const roles = actor.roles ?? [];
    if (roles.includes('tenant_admin')) return;
    if (roles.includes('instructor')) {
      if (course.ownerId === actor.sub) return;
      const collab = await m.query(`SELECT 1 FROM course_collaborators WHERE course_id = $1 AND user_id = $2`, [courseId, actor.sub]);
      if (collab.length) return;
    }
    throw new ForbiddenException({ error: { code: 'forbidden', message: 'You do not have access to this course.' } });
  }

  private async assertCourseVisibleAdmin(m: EntityManager, courseId: string, actor: AccessTokenPayload) {
    const course = await m.getRepository(Course).findOne({ where: { id: courseId } });
    if (!course) throw this.notFound();
    if (!(actor.roles ?? []).includes('tenant_admin'))
      throw new ForbiddenException({ error: { code: 'forbidden', message: 'Workspace admin required.' } });
  }

  private notFound() {
    return new NotFoundException({ error: { code: 'not_found', message: 'Not found.' } });
  }
  private enrolmentNotActive() {
    return new ConflictException({ error: { code: 'enrolment_not_active', message: 'This enrolment is not active.' } });
  }
}
