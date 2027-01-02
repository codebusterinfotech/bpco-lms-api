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
exports.AdminEnrolmentsService = void 0;
const common_1 = require("@nestjs/common");
const workspace_time_zone_1 = require("../../common/workspace-time-zone");
const typeorm_1 = require("typeorm");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const course_entity_1 = require("../../entities/tenant/course.entity");
const enrolment_entity_1 = require("../../entities/tenant/enrolment.entity");
const enrolment_intent_entity_1 = require("../../entities/tenant/enrolment-intent.entity");
const lesson_entity_1 = require("../../entities/tenant/lesson.entity");
const lesson_progress_entity_1 = require("../../entities/tenant/lesson-progress.entity");
const course_module_entity_1 = require("../../entities/tenant/course-module.entity");
const notification_service_1 = require("../notifications/notification.service");
const enrolment_rollup_service_1 = require("./enrolment-rollup.service");
const email_crypto_1 = require("../../common/crypto/email-crypto");
const class_validator_1 = require("class-validator");
const audit_service_1 = require("../../common/services/audit.service");
const quiz_attempt_limits_1 = require("../learner/quiz-attempt-limits");
const NAMES_ON_ROW = 50;
const ENDED_STATUSES = ['completed', 'expired', 'cancelled'];
const IDEMPOTENCY = new Map();
const IDEMPOTENCY_TTL_MS = 24 * 3600 * 1000;
let AdminEnrolmentsService = class AdminEnrolmentsService {
    tenantDb;
    notifications;
    rollup;
    audit;
    constructor(tenantDb, notifications, rollup, audit) {
        this.tenantDb = tenantDb;
        this.notifications = notifications;
        this.rollup = rollup;
        this.audit = audit;
    }
    async enrolmentLabel(m, e) {
        const [r] = await m.query(`SELECT c.title, u.name FROM courses c, users u WHERE c.id = $1 AND u.id = $2`, [e.courseId, e.userId]);
        return `${r?.title ?? 'Course'} → ${r?.name ?? 'Learner'}`;
    }
    async assign(body, actor, idempotencyKey) {
        if (idempotencyKey) {
            const cached = IDEMPOTENCY.get(`${actor.tenant_id}:${idempotencyKey}`);
            if (cached && Date.now() - cached.at < IDEMPOTENCY_TTL_MS)
                return cached.body;
        }
        this.checkAssignBody(body);
        const result = await this.tenantDb.runInTenant(async (m) => {
            const course = await this.loadAssignableCourse(m, body.course_id, false);
            const resolved = this.applySourceOverride(await this.resolveTargets(m, body), body);
            if (resolved.length === 0)
                throw new common_1.UnprocessableEntityException({
                    error: { code: 'no_valid_targets', message: 'No valid users resolved from the supplied targets.' },
                });
            const users = await this.loadUsers(m, resolved.map((r) => r.userId));
            const summary = { created: 0, updated_due_date: 0, skipped_duplicate: 0, skipped_ended: 0, skipped_deactivated_user: 0, intent_count: 0 };
            const createdIds = [];
            const outcomes = [];
            const enrolRepo = m.getRepository(enrolment_entity_1.Enrolment);
            const intentRepo = m.getRepository(enrolment_intent_entity_1.EnrolmentIntent);
            for (const t of resolved) {
                const u = users.get(t.userId);
                const dueDate = enrolment_rollup_service_1.EnrolmentRollupService.resolveDueDate(body.due_date_mode, body.due_date_value, course);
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
                    }
                    else {
                        summary.skipped_duplicate += 1;
                        await intentRepo.save(this.intentRow(t, body.course_id, actor.sub, dueDate, 'skipped_duplicate', existing.id));
                        outcomes.push({ user_id: t.userId, user_name: u.name, outcome: 'skipped_duplicate', enrolment_id: existing.id, due_date: existing.dueDate ? existing.dueDate.toISOString() : null });
                    }
                    continue;
                }
                const ended = await enrolRepo.findOne({
                    where: { userId: t.userId, courseId: body.course_id, status: (0, typeorm_1.In)(ENDED_STATUSES) },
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
                if (body.notify_in_app === false)
                    continue;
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
                const names = (o) => outcomes.filter((x) => x.outcome === o).map((x) => x.user_name ?? 'Unnamed');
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
        if (idempotencyKey)
            IDEMPOTENCY.set(`${actor.tenant_id}:${idempotencyKey}`, { at: Date.now(), body: result });
        return result;
    }
    async dryRun(body) {
        this.checkAssignBody(body);
        return this.tenantDb.runInTenant(async (m) => {
            const course = await this.loadAssignableCourse(m, body.course_id, true);
            const resolved = this.applySourceOverride(await this.resolveTargets(m, body), body);
            const users = await this.loadUsers(m, resolved.map((r) => r.userId));
            const preview = { created: 0, updated_due_date: 0, skipped_duplicate: 0, skipped_ended: 0, skipped_deactivated_user: 0, intent_count: 0 };
            const sampleConflicts = [];
            const enrolRepo = m.getRepository(enrolment_entity_1.Enrolment);
            for (const t of resolved) {
                const u = users.get(t.userId);
                const dueDate = enrolment_rollup_service_1.EnrolmentRollupService.resolveDueDate(body.due_date_mode, body.due_date_value, course);
                preview.intent_count += 1;
                if (!u || u.status === 'deactivated' || u.deleted_at) {
                    preview.skipped_deactivated_user += 1;
                    if (sampleConflicts.length < 10)
                        sampleConflicts.push({ user_id: t.userId, user_name: u?.name ?? null, user_email: u?.email ?? null, reason: 'deactivated_user', existing_status: null, existing_due_date: null });
                    continue;
                }
                const existing = await enrolRepo.findOne({ where: { userId: t.userId, courseId: body.course_id, status: 'active' } });
                if (existing) {
                    if (!body.leave_enrolled_as_is && this.dueDateDiffers(existing.dueDate, dueDate))
                        preview.updated_due_date += 1;
                    else
                        preview.skipped_duplicate += 1;
                    if (sampleConflicts.length < 10)
                        sampleConflicts.push({
                            user_id: t.userId, user_name: u.name, user_email: u.email, reason: 'already_enrolled',
                            existing_status: existing.status, existing_due_date: existing.dueDate ? existing.dueDate.toISOString() : null,
                        });
                    continue;
                }
                const ended = await enrolRepo.findOne({ where: { userId: t.userId, courseId: body.course_id, status: (0, typeorm_1.In)(ENDED_STATUSES) }, order: { enrolledAt: 'DESC' } });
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
            const resp = { preview, sample_conflicts: sampleConflicts, resolved_target_size: resolved.length };
            if (course.status !== 'published')
                resp.warnings = [{ code: 'course_not_published', message: 'This course is in Draft. Publish it before assigning.' }];
            return resp;
        });
    }
    async listForCourse(courseId, q, actor) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertCourseVisible(m, courseId, actor);
            const page = Math.max(1, Number(q.page) || 1);
            const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 25));
            const params = [courseId];
            const where = ['e.course_id = $1'];
            const add = (clause, val) => { params.push(val); where.push(clause.replace('?', `$${params.length}`)); };
            const statuses = this.arr(q.status);
            if (statuses.length)
                add('e.status = ANY(?)', statuses);
            const sources = this.arr(q.source_type);
            if (sources.length)
                add('e.source_type = ANY(?)', sources);
            if (q.department_id)
                add('u.department_id = ?', q.department_id);
            if (q.cohort_id)
                add('EXISTS (SELECT 1 FROM cohort_members cm WHERE cm.cohort_id = ? AND cm.user_id = e.user_id)', q.cohort_id);
            if (q.is_overdue === 'true')
                add('e.is_overdue = ?', true);
            if (q.is_overdue === 'false')
                add('e.is_overdue = ?', false);
            if (q.progress_min != null)
                add('e.progress_percent >= ?', Number(q.progress_min));
            if (q.progress_max != null)
                add('e.progress_percent <= ?', Number(q.progress_max));
            if (q.due_before)
                add('e.due_date < ?', q.due_before);
            if (q.due_after)
                add('e.due_date > ?', q.due_after);
            let whereSql = where.join(' AND ');
            if (q.search) {
                whereSql += ` AND ${(0, email_crypto_1.nameOrEmailSearchSql)('u', String(q.search), params)}`;
            }
            const sortMap = {
                enrolled_at: 'e.enrolled_at', due_date: 'e.due_date', progress_percent: 'e.progress_percent', last_accessed_at: 'e.last_accessed_at',
            };
            const sortCol = sortMap[String(q.sort_by)] ?? 'e.enrolled_at';
            const sortDir = String(q.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
            const baseFrom = `FROM enrolments e JOIN users u ON u.id = e.user_id LEFT JOIN departments d ON d.id = u.department_id`;
            const total = Number((await m.query(`SELECT COUNT(*)::int AS c ${baseFrom} WHERE ${whereSql}`, params))[0].c);
            params.push(pageSize);
            params.push((page - 1) * pageSize);
            const rows = await m.query(`SELECT e.*, u.name AS u_name, u.email_enc AS u_email_enc, u.designation AS u_designation,
                u.status AS u_status, u.department_id AS u_dept_id, d.name AS u_dept_name,
                eb.name AS enrolled_by_name,
                CASE WHEN sd.deleted_at IS NOT NULL THEN sd.name || ' (deleted)' ELSE sd.name END AS source_dept_name, sc.name AS source_cohort_name
         ${baseFrom}
         LEFT JOIN users eb ON eb.id = e.enrolled_by
         LEFT JOIN departments sd ON sd.id = e.source_department_id
         LEFT JOIN cohorts sc ON sc.id = e.source_cohort_id
         WHERE ${whereSql}
         ORDER BY ${sortCol} ${sortDir} NULLS LAST
         LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
            const agg = await m.query(`SELECT status, COUNT(*)::int AS c,
                COUNT(*) FILTER (WHERE is_overdue AND status='active')::int AS overdue,
                COUNT(*) FILTER (WHERE started_at IS NULL AND status='active')::int AS not_started
         FROM enrolments WHERE course_id = $1 GROUP BY status`, [courseId]);
            const byStatus = { active: 0, completed: 0, expired: 0, cancelled: 0 };
            let overdueCount = 0, notStarted = 0, aggTotal = 0;
            for (const r of agg) {
                byStatus[r.status] = r.c;
                overdueCount += r.overdue;
                notStarted += r.not_started;
                aggTotal += r.c;
            }
            return {
                data: rows.map((r) => this.listItem(r)),
                aggregates: { total: aggTotal, by_status: byStatus, overdue_count: overdueCount, not_started_count: notStarted },
                pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
            };
        });
    }
    async detail(enrolmentId, actor) {
        return this.tenantDb.runInTenant(async (m) => {
            const e = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: enrolmentId } });
            if (!e)
                throw this.notFound();
            const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: e.courseId } });
            if (!course)
                throw this.notFound();
            const isSelf = e.userId === actor.sub;
            if (!isSelf)
                await this.assertCourseVisible(m, e.courseId, actor);
            const listRow = (await m.query(`SELECT e.*, u.name AS u_name, u.email_enc AS u_email_enc, u.designation AS u_designation, u.status AS u_status,
                u.department_id AS u_dept_id, d.name AS u_dept_name, eb.name AS enrolled_by_name,
                CASE WHEN sd.deleted_at IS NOT NULL THEN sd.name || ' (deleted)' ELSE sd.name END AS source_dept_name, sc.name AS source_cohort_name
         FROM enrolments e JOIN users u ON u.id = e.user_id LEFT JOIN departments d ON d.id = u.department_id
         LEFT JOIN users eb ON eb.id = e.enrolled_by LEFT JOIN departments sd ON sd.id = e.source_department_id
         LEFT JOIN cohorts sc ON sc.id = e.source_cohort_id WHERE e.id = $1`, [enrolmentId]))[0];
            const modules = await m.getRepository(course_module_entity_1.CourseModule).find({ where: { courseId: e.courseId }, order: { sortOrder: 'ASC' } });
            const lessons = await m.getRepository(lesson_entity_1.Lesson).find({ where: { courseId: e.courseId }, order: { sortOrder: 'ASC' } });
            const lp = await m.getRepository(lesson_progress_entity_1.LessonProgress).find({ where: { enrolmentId } });
            const lpByLesson = new Map(lp.map((p) => [p.lessonId, p]));
            const mp = await m.query(`SELECT * FROM module_progress WHERE enrolment_id = $1`, [enrolmentId]);
            const mpByModule = new Map(mp.map((r) => [String(r.module_id), r]));
            const moduleDtos = modules.map((mod, i) => {
                const modLessons = lessons.filter((l) => l.moduleId === mod.id);
                const mpr = mpByModule.get(mod.id);
                return {
                    id: mod.id, title: mod.title, position: i + 1,
                    status: mpr?.status ?? 'not_started',
                    lessons_completed: Number(mpr?.lessons_completed ?? 0),
                    total_required_lessons: Number(mpr?.total_required_lessons ?? modLessons.filter((l) => l.isRequired).length),
                    completed_at: mpr?.completed_at ? new Date(mpr.completed_at).toISOString() : null,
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
            const attempts = await m.query(`SELECT qa.id, qa.quiz_id, q.lesson_id, l.title AS lesson_title, qa.attempt_number, qa.status,
                qa.started_at, qa.submitted_at, qa.score_percent, qa.passed
         FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id LEFT JOIN lessons l ON l.id = q.lesson_id
         WHERE qa.enrolment_id = $1 ORDER BY qa.started_at ASC`, [enrolmentId]);
            const otherActive = e.status === 'active' ? null : await m.getRepository(enrolment_entity_1.Enrolment).findOne({
                where: { userId: e.userId, courseId: e.courseId, status: 'active' }, select: { id: true },
            });
            return {
                enrolment: this.listItem(listRow),
                active_enrolment_id: otherActive?.id ?? null,
                course: {
                    id: course.id, title: course.title, slug: course.slug, drip_mode: course.dripMode,
                    status: course.status,
                    validity_period_days: course.validityPeriodDays, re_enrolment_policy: course.reEnrolmentPolicy,
                    default_due_date_offset_days: course.defaultDueDateOffsetDays,
                },
                modules: moduleDtos,
                quiz_attempts: attempts.map((a) => ({
                    id: a.id, quiz_id: a.quiz_id, lesson_id: a.lesson_id, lesson_title: a.lesson_title,
                    attempt_number: a.attempt_number, status: a.status,
                    started_at: a.started_at ? new Date(a.started_at).toISOString() : null,
                    submitted_at: a.submitted_at ? new Date(a.submitted_at).toISOString() : null,
                    score_percent: a.score_percent != null ? Number(a.score_percent) : null, passed: a.passed,
                })),
                quizzes: await this.quizAttemptStates(m, e),
            };
        });
    }
    async updateDueDate(enrolmentId, body) {
        return this.tenantDb.runInTenant(async (m) => {
            const e = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: enrolmentId } });
            if (!e)
                throw this.notFound();
            if (e.status !== 'active')
                throw this.enrolmentNotActive();
            const due = enrolment_rollup_service_1.EnrolmentRollupService.resolveDueDate(body.due_date_mode, body.due_date_value);
            const was = e.dueDate ? new Date(e.dueDate).toISOString() : null;
            e.dueDate = due;
            e.isOverdue = due ? due.getTime() < Date.now() : false;
            await m.getRepository(enrolment_entity_1.Enrolment).save(e);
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
    async bulkDueDate(body) {
        const ids = body.enrolment_ids ?? [];
        if (ids.length > 500)
            throw new common_1.UnprocessableEntityException({ error: { code: 'too_many_ids', message: 'Maximum 500 enrolment_ids per request.' } });
        return this.tenantDb.runInTenant(async (m) => {
            const due = enrolment_rollup_service_1.EnrolmentRollupService.resolveDueDate(body.due_date_mode, body.due_date_value);
            const repo = m.getRepository(enrolment_entity_1.Enrolment);
            let updated = 0, skipped = 0;
            const errors = [];
            for (const id of ids) {
                const e = await repo.findOne({ where: { id } });
                if (!e) {
                    errors.push({ enrolment_id: id, error: 'not_found' });
                    continue;
                }
                if (e.status !== 'active') {
                    skipped += 1;
                    errors.push({ enrolment_id: id, error: 'enrolment_not_active' });
                    continue;
                }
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
    async cancel(enrolmentId, body, actor) {
        return this.tenantDb.runInTenant(async (m) => {
            const e = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: enrolmentId } });
            if (!e)
                throw this.notFound();
            if (e.status !== 'active')
                throw this.enrolmentNotActive();
            e.status = 'cancelled';
            e.isOverdue = false;
            e.overdueFlaggedAt = null;
            e.cancelledAt = new Date();
            e.cancelledBy = actor.sub;
            await m.getRepository(enrolment_entity_1.Enrolment).save(e);
            const admin = await m.query(`SELECT name FROM users WHERE id = $1`, [actor.sub]);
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
    async reEnrol(enrolmentId, body, actor) {
        return this.tenantDb.runInTenant(async (m) => {
            const prior = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: enrolmentId } });
            if (!prior)
                throw this.notFound();
            const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: prior.courseId } });
            if (!course)
                throw this.notFound();
            if (course.status === 'archived')
                throw new common_1.ConflictException({
                    error: { code: 'course_archived', message: "Archived courses can't be assigned to new learners. Unarchive the course first." },
                });
            if (prior.status === 'completed' && body.preserve_prior_progress)
                throw new common_1.UnprocessableEntityException({
                    error: { code: 'reenrol_completed_starts_fresh', message: 'A completed enrolment is re-enrolled fresh; its lessons are not copied.' },
                });
            const active = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { userId: prior.userId, courseId: prior.courseId, status: 'active' } });
            if (active)
                throw new common_1.ConflictException({ error: { code: 'active_enrolment_exists', message: 'An active enrolment already exists; cancel it first.' } });
            const dueDate = enrolment_rollup_service_1.EnrolmentRollupService.resolveDueDate(body.due_date_mode, body.due_date_value, course);
            const created = await this.createEnrolment(m, {
                courseId: prior.courseId, userId: prior.userId, sourceType: 'individual', sourceDepartmentId: null, sourceCohortId: null,
                enrolledBy: actor.sub, dueDate, course, previousEnrolmentId: prior.id, preservePriorProgress: !!body.preserve_prior_progress,
            });
            if (body.preserve_prior_progress) {
                const priorCompleted = await m.getRepository(lesson_progress_entity_1.LessonProgress).find({ where: { enrolmentId: prior.id, status: 'completed' } });
                const lpRepo = m.getRepository(lesson_progress_entity_1.LessonProgress);
                let copied = 0;
                for (const p of priorCompleted) {
                    const lesson = await m.getRepository(lesson_entity_1.Lesson).findOne({ where: { id: p.lessonId } });
                    if (!lesson || lesson.contentType === 'quiz')
                        continue;
                    await lpRepo.save(lpRepo.create({
                        enrolmentId: created.id, lessonId: p.lessonId, userId: p.userId, courseId: p.courseId,
                        status: 'completed', completionMethod: p.completionMethod ?? 'engagement', completedAt: p.completedAt ?? new Date(),
                    }));
                    copied += 1;
                }
                await this.rollup.recompute(m, created.id);
                if (copied > 0)
                    await m.getRepository(enrolment_entity_1.Enrolment).update({ id: created.id }, { startedAt: prior.startedAt, lastAccessedAt: prior.lastAccessedAt });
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
    async createAutoRenewal(m, prior, course) {
        return this.createEnrolment(m, {
            courseId: prior.courseId, userId: prior.userId, sourceType: 'auto_renew', sourceDepartmentId: null, sourceCohortId: null,
            enrolledBy: null, dueDate: enrolment_rollup_service_1.EnrolmentRollupService.resolveDueDate('course_default', null, course), course,
            previousEnrolmentId: prior.id, preservePriorProgress: false,
        });
    }
    async listIntents(courseId, q, actor) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.assertCourseVisibleAdmin(m, courseId, actor);
            const page = Math.max(1, Number(q.page) || 1);
            const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 25));
            const params = [courseId];
            let where = 'i.course_id = $1';
            const resolutions = this.arr(q.resolution).map((r) => (r === 'skipped_deactivated_user' ? 'skipped_unenrolled_user' : r));
            if (resolutions.length) {
                params.push(resolutions);
                where += ` AND i.resolution = ANY($${params.length})`;
            }
            if (q.requested_by) {
                params.push(q.requested_by);
                where += ` AND i.requested_by = $${params.length}`;
            }
            if (q.from) {
                params.push(q.from);
                where += ` AND i.created_at >= $${params.length}`;
            }
            if (q.to) {
                params.push(q.to);
                where += ` AND i.created_at <= $${params.length}`;
            }
            const dir = String(q.sort_dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
            const total = Number((await m.query(`SELECT COUNT(*)::int c FROM enrolment_intents i WHERE ${where}`, params))[0].c);
            params.push(pageSize);
            params.push((page - 1) * pageSize);
            const rows = await m.query(`SELECT i.*, u.name AS u_name, rb.name AS rb_name, sc.name AS source_cohort_name, CASE WHEN sd.deleted_at IS NOT NULL THEN sd.name || ' (deleted)' ELSE sd.name END AS source_dept_name
         FROM enrolment_intents i JOIN users u ON u.id = i.user_id LEFT JOIN users rb ON rb.id = i.requested_by
         LEFT JOIN cohorts sc ON sc.id = i.source_cohort_id LEFT JOIN departments sd ON sd.id = i.source_department_id
         WHERE ${where} ORDER BY i.created_at ${dir} LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
            return {
                data: rows.map((r) => ({
                    id: r.id,
                    user: { id: r.user_id, name: r.u_name },
                    source_type: r.source_type,
                    source: r.source_cohort_name ? { id: r.source_cohort_id, name: r.source_cohort_name }
                        : r.source_dept_name ? { id: r.source_department_id, name: r.source_dept_name } : null,
                    requested_by: r.requested_by ? { id: r.requested_by, name: r.rb_name } : null,
                    requested_due_date: r.requested_due_date ? new Date(r.requested_due_date).toISOString() : null,
                    resolution: r.resolution === 'skipped_unenrolled_user' ? 'skipped_deactivated_user' : r.resolution,
                    resulting_enrolment_id: r.resulting_enrolment_id,
                    created_at: new Date(r.created_at).toISOString(),
                })),
                pagination: { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) },
            };
        });
    }
    async createEnrolment(m, o) {
        const repo = m.getRepository(enrolment_entity_1.Enrolment);
        const total = await m.getRepository(lesson_entity_1.Lesson).count({ where: { courseId: o.courseId, isRequired: true } });
        const expiresAt = null;
        const e = await repo.save(repo.create({
            courseId: o.courseId, userId: o.userId, sourceType: o.sourceType,
            sourceDepartmentId: o.sourceDepartmentId, sourceCohortId: o.sourceCohortId,
            enrolledBy: o.enrolledBy, status: 'active', dueDate: o.dueDate,
            isOverdue: o.dueDate ? o.dueDate.getTime() < Date.now() : false,
            expiresAt, totalRequiredLessons: total,
            previousEnrolmentId: o.previousEnrolmentId ?? null, preservePriorProgress: !!o.preservePriorProgress,
        }));
        await m.getRepository(course_entity_1.Course).increment({ id: o.courseId }, 'enrolmentCount', 1);
        return e;
    }
    intentRow(t, courseId, requestedBy, dueDate, resolution, resultingId) {
        const intent = new enrolment_intent_entity_1.EnrolmentIntent();
        Object.assign(intent, {
            courseId, userId: t.userId, sourceType: t.sourceType,
            sourceDepartmentId: t.sourceDepartmentId, sourceCohortId: t.sourceCohortId,
            requestedBy, requestedDueDate: dueDate, resolution, resultingEnrolmentId: resultingId,
        });
        return intent;
    }
    applySourceOverride(resolved, body) {
        if (body.source_type_override !== 'manager')
            return resolved;
        return resolved.map((t) => ({ ...t, sourceType: 'manager', sourceDepartmentId: null, sourceCohortId: null }));
    }
    checkAssignBody(body) {
        const invalid = (message) => new common_1.BadRequestException({ error: { code: 'validation_error', message } });
        if (!body || typeof body !== 'object')
            throw invalid('The request body is missing.');
        if (!(0, class_validator_1.isUUID)(String(body.course_id ?? '')))
            throw invalid('course_id must be a valid course id.');
        const t = body.targets ?? {};
        if (typeof t !== 'object' || t === null || Array.isArray(t))
            throw invalid('targets must be an object.');
        for (const key of ['user_ids', 'department_ids', 'cohort_ids']) {
            const ids = t[key];
            if (ids === undefined)
                continue;
            if (!Array.isArray(ids))
                throw invalid(`targets.${key} must be a list of ids.`);
            if (ids.some((id) => typeof id !== 'string' || !(0, class_validator_1.isUUID)(id)))
                throw invalid(`Every id in targets.${key} must be a valid id.`);
        }
    }
    async resolveTargets(m, body) {
        const t = body.targets ?? {};
        const userIds = t.user_ids ?? [], deptIds = t.department_ids ?? [], cohortIds = t.cohort_ids ?? [];
        if (!userIds.length && !deptIds.length && !cohortIds.length)
            throw new common_1.BadRequestException({ error: { code: 'validation_error', message: 'At least one target must be supplied.' } });
        const map = new Map();
        for (const deptId of deptIds) {
            const users = await m.query(`SELECT id FROM users WHERE department_id = $1 AND deleted_at IS NULL`, [deptId]);
            for (const u of users)
                map.set(u.id, { userId: u.id, sourceType: 'department', sourceDepartmentId: deptId, sourceCohortId: null });
        }
        for (const cohortId of cohortIds) {
            const members = await m.query(`SELECT user_id FROM cohort_members WHERE cohort_id = $1`, [cohortId]);
            for (const mem of members)
                map.set(mem.user_id, { userId: mem.user_id, sourceType: 'cohort', sourceDepartmentId: null, sourceCohortId: cohortId });
        }
        for (const uid of userIds)
            map.set(uid, { userId: uid, sourceType: 'individual', sourceDepartmentId: null, sourceCohortId: null });
        return [...map.values()];
    }
    async loadUsers(m, ids) {
        const map = new Map();
        if (!ids.length)
            return map;
        const rows = await m.query(`SELECT id, name, email_enc, status, deleted_at FROM users WHERE id = ANY($1)`, [ids]);
        for (const { email_enc, ...r } of rows) {
            map.set(r.id, { ...r, email: (0, email_crypto_1.decryptEmailSafe)(email_enc) });
        }
        return map;
    }
    async loadAssignableCourse(m, courseId, allowDraft) {
        const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: courseId } });
        if (!course || course.status === 'archived')
            throw this.notFound();
        if (!allowDraft && course.status !== 'published')
            throw new common_1.UnprocessableEntityException({ error: { code: 'course_not_published', message: 'Only published courses can be assigned.' } });
        return course;
    }
    dueDateDiffers(a, b) {
        const av = a ? new Date(a).getTime() : null;
        const bv = b ? b.getTime() : null;
        return av !== bv;
    }
    listItem(r) {
        const src = r.source_type;
        const source = src === 'cohort' && r.source_cohort_name ? { id: r.source_cohort_id, name: r.source_cohort_name }
            : src === 'department' && r.source_dept_name ? { id: r.source_department_id, name: r.source_dept_name } : null;
        const iso = (v) => (v ? new Date(v).toISOString() : null);
        return {
            id: r.id,
            user: {
                id: r.user_id, name: r.u_name, email: (0, email_crypto_1.decryptEmailSafe)(r.u_email_enc), designation: r.u_designation ?? null,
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
    async remind(enrolmentId, actor) {
        return this.tenantDb.runInTenant(async (m) => {
            const e = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: enrolmentId } });
            if (!e)
                throw this.notFound();
            await this.assertCourseVisible(m, e.courseId, actor);
            if (e.status !== 'active')
                throw this.enrolmentNotActive();
            const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: e.courseId } });
            if (!course)
                throw this.notFound();
            const prev = (await m.query(`SELECT last_reminded_at, last_reminded_by FROM enrolments WHERE id = $1`, [enrolmentId]))[0];
            const claimed = await m.query(`UPDATE enrolments SET last_reminded_at = now(), last_reminded_by = $2
         WHERE id = $1 AND status = 'active' AND (last_reminded_at IS NULL OR last_reminded_at <= now() - interval '24 hours')
         RETURNING last_reminded_at`, [enrolmentId, actor.sub]);
            const row = (Array.isArray(claimed[0]) ? claimed[0] : claimed)[0];
            if (!row) {
                const next = prev.last_reminded_at ? new Date(new Date(prev.last_reminded_at).getTime() + 86_400_000) : null;
                throw new common_1.ConflictException({
                    error: {
                        code: 'reminder_too_soon',
                        message: 'A reminder was already sent in the last 24 hours. You can send the next one later.',
                        next_allowed_at: next ? next.toISOString() : null,
                    },
                });
            }
            const due = e.dueDate
                ? ` It is due on ${new Date(e.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: await (0, workspace_time_zone_1.workspaceTimeZone)(m) })}.`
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
                await m.query(`UPDATE enrolments SET last_reminded_at = $2, last_reminded_by = $3 WHERE id = $1`, [
                    enrolmentId,
                    prev.last_reminded_at,
                    prev.last_reminded_by,
                ]);
                throw new common_1.ConflictException({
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
    async quizAttemptStates(m, e) {
        const rows = await m.query(`SELECT q.id AS quiz_id, l.title AS lesson_title, q.max_attempts,
                (SELECT count(*)::int FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.enrolment_id = $2 AND a.status IN ('submitted','timed_out')) AS used,
                EXISTS (SELECT 1 FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.enrolment_id = $2 AND a.passed) AS passed,
                (SELECT count(*)::int FROM quiz_attempt_grants g WHERE g.quiz_id = q.id AND g.enrolment_id = $2) AS grants
         FROM quizzes q JOIN lessons l ON l.id = q.lesson_id AND l.deleted_at IS NULL
         WHERE q.course_id = $1 ORDER BY l.sort_order ASC`, [e.courseId, e.id]);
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
    canGiveAttempt(e, maxAttempts, used, grants, passed) {
        const limit = (0, quiz_attempt_limits_1.attemptLimit)({ maxAttempts }, { count: grants, lastAt: null });
        return e.status === 'active' && !passed && !!limit && used >= limit;
    }
    async giveExtraAttempt(enrolmentId, quizId, actor) {
        return this.tenantDb.runInTenant(async (m) => {
            const e = await m.getRepository(enrolment_entity_1.Enrolment).findOne({ where: { id: enrolmentId } });
            if (!e)
                throw this.notFound();
            await m.query(`SELECT id FROM enrolments WHERE id = $1 FOR UPDATE`, [enrolmentId]);
            const [quiz] = await m.query(`SELECT q.id, q.max_attempts, q.lesson_id, l.title AS lesson_title FROM quizzes q
         LEFT JOIN lessons l ON l.id = q.lesson_id WHERE q.id = $1 AND q.course_id = $2`, [quizId, e.courseId]);
            if (!quiz)
                throw this.notFound();
            if (e.status !== 'active')
                throw this.enrolmentNotActive();
            const [st] = await m.query(`SELECT count(*) FILTER (WHERE status IN ('submitted','timed_out'))::int AS used, coalesce(bool_or(passed), false) AS passed
         FROM quiz_attempts WHERE quiz_id = $1 AND enrolment_id = $2`, [quizId, enrolmentId]);
            const grants = await (0, quiz_attempt_limits_1.loadQuizGrants)(m, quizId, enrolmentId);
            if (!this.canGiveAttempt(e, quiz.max_attempts, st.used, grants.count, st.passed))
                throw new common_1.ConflictException({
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
            return { quiz_id: quizId, extra_attempts: grants.count + 1, max_attempts: (0, quiz_attempt_limits_1.attemptLimit)({ maxAttempts: quiz.max_attempts }, { count: grants.count + 1, lastAt: null }) };
        });
    }
    arr(v) {
        if (v == null)
            return [];
        return Array.isArray(v) ? v : [String(v)];
    }
    async assertCourseVisible(m, courseId, actor) {
        const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: courseId } });
        if (!course)
            throw this.notFound();
        const roles = actor.roles ?? [];
        if (roles.includes('tenant_admin'))
            return;
        if (roles.includes('instructor')) {
            if (course.ownerId === actor.sub)
                return;
            const collab = await m.query(`SELECT 1 FROM course_collaborators WHERE course_id = $1 AND user_id = $2`, [courseId, actor.sub]);
            if (collab.length)
                return;
        }
        throw new common_1.ForbiddenException({ error: { code: 'forbidden', message: 'You do not have access to this course.' } });
    }
    async assertCourseVisibleAdmin(m, courseId, actor) {
        const course = await m.getRepository(course_entity_1.Course).findOne({ where: { id: courseId } });
        if (!course)
            throw this.notFound();
        if (!(actor.roles ?? []).includes('tenant_admin'))
            throw new common_1.ForbiddenException({ error: { code: 'forbidden', message: 'Workspace admin required.' } });
    }
    notFound() {
        return new common_1.NotFoundException({ error: { code: 'not_found', message: 'Not found.' } });
    }
    enrolmentNotActive() {
        return new common_1.ConflictException({ error: { code: 'enrolment_not_active', message: 'This enrolment is not active.' } });
    }
};
exports.AdminEnrolmentsService = AdminEnrolmentsService;
exports.AdminEnrolmentsService = AdminEnrolmentsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        notification_service_1.NotificationService,
        enrolment_rollup_service_1.EnrolmentRollupService,
        audit_service_1.AuditService])
], AdminEnrolmentsService);
//# sourceMappingURL=admin-enrolments.service.js.map