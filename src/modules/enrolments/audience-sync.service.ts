// src/modules/enrolments/audience-sync.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { requestContext } from '../../common/context/async-context';
import { AuditService } from '../../common/services/audit.service';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { Tenant } from '../../entities/public/tenant.entity';
import { NotificationService } from '../notifications/notification.service';

export interface AudienceChange {
  /** People who got the course now. */
  added: number;
  /** People it was taken back from: they no longer fit the ticks. */
  removed: number;
}

/** SW62: what somebody changed in the Audience card, as names, for the history on that card. */
export interface AudienceTicks {
  ticked: string[];
  unticked: string[];
}

export interface AudienceHistoryItem {
  id: string;
  at: string;
  /** Null: the hourly run did it. */
  by: string | null;
  /** The names ticked or unticked, as they were then; both null when no tick was changed. */
  ticked: string | null;
  unticked: string | null;
  given: number;
  given_to: string | null;
  taken_back: number;
  taken_back_from: string | null;
}

const HISTORY_ACTION = 'enrolment.audience_changed';
const HISTORY_MAX = 100;

/** Learner names saved on one audit row; the counts always cover everyone. */
const NAMES_ON_ROW = 50;

/**
 * Who the ticks of a course mean (SW24): people with a ticked designation, in any place, and of the
 * ticked gender (both ticked = everyone). SW64: no gender ticked = nobody, as no designation ticked = nobody.
 */
const TICKED = `course_designations cd
  JOIN user_places up ON up.designation_id = cd.designation_id
  JOIN users tu ON tu.id = up.user_id
  JOIN courses tc ON tc.id = cd.course_id AND (cardinality(tc.audience_genders) = 2 OR tu.gender = tc.audience_genders[1])`;

/** SW67: an enrolment (alias e) the ticks took back. The learner does not see it anywhere, also not by an old link. */
export const TAKEN_BACK_SQL = `(e.status = 'cancelled' AND e.source_type = 'audience' AND e.cancelled_by IS NULL)`;
export const isTakenBack = (e: { status: string; sourceType: string; cancelledBy: string | null }): boolean =>
  e.status === 'cancelled' && e.sourceType === 'audience' && !e.cancelledBy;

/**
 * SW61: a tick on a designation gives the course to everybody with that designation. This makes the
 * enrolments follow the ticks (source_type 'audience'):
 *   - who fits and never had the course gets it (published courses only). Somebody who had it in any
 *     way, also finished or cancelled by an admin, is left alone;
 *   - who no longer fits loses it (SW67, the client 2026-12-30: also when it was started or finished).
 *     Never opened: the enrolment is deleted. Opened: it is cancelled with no cancelled_by (an admin's
 *     cancel always has one), so the progress is kept and comes back when the person fits again.
 * Called when the ticks, the course status or a person's designation or gender change; the hourly run
 * brings in what changed another way (the import of the company's list).
 */
@Injectable()
export class AudienceSyncService {
  private readonly logger = new Logger(AudienceSyncService.name);
  private running = false;

  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  /**
   * Inside the caller's transaction: one course, one person, or (neither given) everything.
   * `ticks` goes with one course: the change is then logged also when nobody got or lost the course.
   */
  async sync(m: EntityManager, scope: { courseId?: string; userId?: string } = {}, ticks?: AudienceTicks): Promise<AudienceChange> {
    const only = [scope.courseId ?? null, scope.userId ?? null];

    const removed = this.rowsOf(
      await m.query(
        `DELETE FROM enrolments e USING courses c
          WHERE c.id = e.course_id AND c.status = 'published'
            AND e.source_type = 'audience' AND e.status = 'active' AND e.started_at IS NULL AND e.last_accessed_at IS NULL
            AND ($1::uuid IS NULL OR e.course_id = $1) AND ($2::uuid IS NULL OR e.user_id = $2)
            AND NOT EXISTS (SELECT 1 FROM ${TICKED} WHERE cd.course_id = e.course_id AND up.user_id = e.user_id)
          RETURNING e.id, e.course_id, e.user_id`,
        only,
      ),
    );
    removed.push(
      ...this.rowsOf(
        await m.query(
          `UPDATE enrolments e SET status = 'cancelled', cancelled_at = now(), cancelled_by = NULL, is_overdue = false, overdue_flagged_at = NULL
             FROM courses c
            WHERE c.id = e.course_id AND c.status = 'published' AND e.source_type = 'audience' AND e.status <> 'cancelled'
              AND ($1::uuid IS NULL OR e.course_id = $1) AND ($2::uuid IS NULL OR e.user_id = $2)
              AND NOT EXISTS (SELECT 1 FROM ${TICKED} WHERE cd.course_id = e.course_id AND up.user_id = e.user_id)
            RETURNING e.id, e.course_id, e.user_id`,
          only,
        ),
      ),
    );
    if (removed.length)
      await m.query(`DELETE FROM notifications WHERE event_key = 'enrolment_created' AND read_at IS NULL AND metadata->>'enrolment_id' = ANY($1::text[])`, [
        removed.map((r) => r.id),
      ]);

    // SW67: who fits again gets the taken back course with the progress it had.
    const back = this.rowsOf(
      await m.query(
        `UPDATE enrolments e SET status = CASE WHEN e.completed_at IS NULL THEN 'active' ELSE 'completed' END, cancelled_at = NULL
           FROM courses c, users u
          WHERE c.id = e.course_id AND c.status = 'published' AND c.deleted_at IS NULL
            AND u.id = e.user_id AND u.deleted_at IS NULL AND u.status IN ('active','locked','pending_invite')
            AND ${TAKEN_BACK_SQL}
            AND ($1::uuid IS NULL OR e.course_id = $1) AND ($2::uuid IS NULL OR e.user_id = $2)
            AND EXISTS (SELECT 1 FROM ${TICKED} WHERE cd.course_id = e.course_id AND up.user_id = e.user_id)
            AND NOT EXISTS (SELECT 1 FROM enrolments o WHERE o.course_id = e.course_id AND o.user_id = e.user_id AND o.id <> e.id)
          RETURNING e.id, e.course_id, e.user_id`,
        only,
      ),
    );

    // The unique index on active enrolments keeps two runs at the same moment from giving it twice.
    const added = this.rowsOf(
      await m.query(
        `INSERT INTO enrolments (course_id, user_id, source_type, enrolled_by, status, due_date, total_required_lessons)
         SELECT c.id, u.id, 'audience', $3::uuid, 'active', now() + make_interval(days => c.default_due_date_offset_days),
                (SELECT count(*) FROM lessons l WHERE l.course_id = c.id AND l.is_required AND l.deleted_at IS NULL)::int
           FROM courses c CROSS JOIN users u
          WHERE c.status = 'published' AND c.deleted_at IS NULL
            AND u.deleted_at IS NULL AND u.status IN ('active','locked','pending_invite')
            AND ($1::uuid IS NULL OR c.id = $1) AND ($2::uuid IS NULL OR u.id = $2)
            AND EXISTS (SELECT 1 FROM ${TICKED} WHERE cd.course_id = c.id AND up.user_id = u.id)
            AND NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.course_id = c.id AND e.user_id = u.id)
         ON CONFLICT DO NOTHING
         RETURNING id, course_id, user_id`,
        [...only, requestContext.getStore()?.userId ?? null],
      ),
    );

    added.push(...back);

    const changed = new Set([...added, ...removed].map((r) => r.course_id));
    const ticksChanged = !!scope.courseId && !!ticks && ticks.ticked.length + ticks.unticked.length > 0;
    if (ticksChanged) changed.add(scope.courseId!);
    for (const courseId of changed) {
      const mine = added.filter((r) => r.course_id === courseId);
      const gone = removed.filter((r) => r.course_id === courseId);
      const [course]: Array<{ title: string }> = await m.query(`SELECT title FROM courses WHERE id = $1`, [courseId]);
      await m.query(`UPDATE courses SET enrolment_count = GREATEST(0, enrolment_count + $2) WHERE id = $1`, [courseId, mine.length - gone.length]);
      for (const e of mine)
        await this.notifications.create(m, {
          userId: e.user_id,
          eventKey: 'enrolment_created',
          title: 'New course assigned',
          body: `You've been enrolled in ${course.title}.`,
          icon: 'book-open',
          actionUrl: `/courses/${e.id}`,
          actionLabel: 'Start course',
          metadata: { course_id: courseId, enrolment_id: e.id },
        });
      await this.audit.logWith(m, {
        action: HISTORY_ACTION,
        category: 'enrolment',
        entityType: 'course',
        entityId: courseId,
        entityLabel: course.title,
        details: {
          ...(ticksChanged && ticks!.ticked.length ? { ticked: ticks!.ticked.join(', ') } : {}),
          ...(ticksChanged && ticks!.unticked.length ? { unticked: ticks!.unticked.join(', ') } : {}),
          enrolled: mine.length,
          taken_back: gone.length,
          ...(mine.length ? { learners: await this.names(m, mine) } : {}),
          ...(gone.length ? { taken_back_from: await this.names(m, gone) } : {}),
        },
      });
    }
    return { added: added.length, removed: removed.length };
  }

  /** SW62: the changes of the ticks of a course and what they did, newest first. Read from the audit log, so it is kept as long as that. */
  history(courseId: string): Promise<{ items: AudienceHistoryItem[] }> {
    return this.tenantDb.runInTenant(async (m) => {
      const rows: Array<{ id: string; created_at: Date; by: string | null; details: Record<string, unknown> | null }> = await m.query(
        `SELECT a.id, a.created_at, u.name AS by, a.details
           FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
          WHERE a.entity_type = 'course' AND a.entity_id = $1 AND a.action = $2
          ORDER BY a.created_at DESC, a.id LIMIT ${HISTORY_MAX}`,
        [courseId, HISTORY_ACTION],
      );
      const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
      return {
        items: rows.map((r) => ({
          id: r.id,
          at: new Date(r.created_at).toISOString(),
          by: r.by,
          ticked: text(r.details?.ticked),
          unticked: text(r.details?.unticked),
          given: Number(r.details?.enrolled ?? 0),
          given_to: text(r.details?.learners),
          taken_back: Number(r.details?.taken_back ?? 0),
          taken_back_from: text(r.details?.taken_back_from),
        })),
      };
    });
  }

  @Cron('20 * * * *', { name: 'course-audience-sync' })
  async syncAll(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const tenants = await this.tenantRepo.find({ select: { id: true, schemaName: true, subdomain: true } });
      for (const tenant of tenants) {
        if (!tenant.schemaName) continue;
        try {
          const r = await this.syncTenant(tenant.schemaName);
          if (r.added || r.removed) this.logger.log(`[${tenant.subdomain}] audience: ${r.added} enrolled, ${r.removed} taken back`);
        } catch (err) {
          // One broken tenant schema must not stop the rest.
          this.logger.error(`[${tenant.subdomain}] audience run failed: ${(err as Error).message}`);
        }
      }
    } finally {
      this.running = false;
    }
  }

  /** Everything in one tenant schema. */
  syncTenant(schema: string): Promise<AudienceChange> {
    return this.tenantDb.runInSchema(schema, (m) => this.sync(m));
  }

  private async names(m: EntityManager, rows: Array<{ user_id: string }>): Promise<string> {
    const some = rows.slice(0, NAMES_ON_ROW).map((r) => r.user_id);
    const found: Array<{ name: string }> = await m.query(`SELECT name FROM users WHERE id = ANY($1::uuid[]) ORDER BY lower(name)`, [some]);
    return found.map((r) => r.name).join(', ') + (rows.length > NAMES_ON_ROW ? ` and ${rows.length - NAMES_ON_ROW} more` : '');
  }

  /** `m.query` gives plain rows for INSERT and [rows, count] for UPDATE and DELETE ... RETURNING on Postgres. */
  private rowsOf(result: unknown): Array<{ id: string; course_id: string; user_id: string }> {
    if (!Array.isArray(result)) return [];
    return (Array.isArray(result[0]) ? result[0] : result) as Array<{ id: string; course_id: string; user_id: string }>;
  }
}
