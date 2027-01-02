import { Injectable, NotFoundException } from '@nestjs/common';
import { csvCell } from '../../common/csv';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { containsText, PLACE_JSON, PLACES_ABOVE, UserDesignationDto } from '../org/services/user-designations.service';
import { ListTeamDto } from './dto/team.dto';

/** SW58: how far a person is with one course. */
export interface TeamProgressDto {
  state: 'completed' | 'in_progress' | 'not_started' | 'ended';
  /** Still open and past its due date. */
  late: boolean;
  percent: number;
  /** When a lesson was first opened; null = never. */
  startedAt: string | null;
  lastSeenAt: string | null;
  completedAt: string | null;
  dueDate: string | null;
}
export interface TeamCourseDto {
  id: string;
  title: string;
  /** People below me who have the course; the four numbers after it add up to it (late ones are counted in them too). */
  people: number;
  completed: number;
  inProgress: number;
  notStarted: number;
  ended: number;
  late: number;
  averagePercent: number;
  /** SW63: the ticked designations of the course that are lower than mine; also the reason a course with 0 people is here. */
  tickedFor: string[];
}
/** SW75: the people below me who have a course, each counted once. */
export interface TeamPeopleDto {
  all: number;
  /** All their courses are completed. */
  completed: number;
}
export interface TeamMemberDto {
  id: string;
  name: string;
  employeeId: string | null;
  /** Only the designations inside my part, the highest first. */
  posts: UserDesignationDto[];
  /** SW71: completed, inProgress, notStarted and ended add up to assigned; overdue ones are counted in them too. */
  courses: { assigned: number; completed: number; inProgress: number; notStarted: number; ended: number; overdue: number };
  /** SW58: only when the list is asked for one course. */
  course?: TeamProgressDto;
}
export interface TeamDto {
  /** My own designations: what the list is made from. */
  mine: UserDesignationDto[];
  /** The designations below me with their number of people, for the filter. */
  designations: Array<{ id: number; name: string; dgName: string; count: number }>;
  items: TeamMemberDto[];
  page: number;
  pageSize: number;
  /** People that match the search and the filter. */
  totalItems: number;
  /** Everybody below me. */
  total: number;
}

/**
 * The people below $1 (SW52): a lower designation (a higher hierarchy number) in the same place, or in
 * a place inside it. lft and rgt are the company's own numbers of the tree: a place inside another has
 * its lft between the two. Someone with the same or a higher designation is not below.
 */
const BELOW = `mine AS (
    SELECT p.lft, p.rgt, d.hierarchy FROM user_places up
      JOIN place_master p ON p.id = up.place_id JOIN designations d ON d.id = up.designation_id
     WHERE up.user_id = $1),
  below AS (
    SELECT up.user_id, up.place_id, up.designation_id, d.hierarchy FROM user_places up
      JOIN place_master p ON p.id = up.place_id
      JOIN designations d ON d.id = up.designation_id
      JOIN users u ON u.id = up.user_id AND u.deleted_at IS NULL AND u.status IN ('active','locked','pending_invite')
     WHERE up.user_id <> $1
       AND EXISTS (SELECT 1 FROM mine WHERE p.lft BETWEEN mine.lft AND mine.rgt AND d.hierarchy > mine.hierarchy))`;

/** SW58: the newest enrolment of each course of everybody below, without cancelled ones. */
const LATEST = `latest AS (
    SELECT DISTINCT ON (en.user_id, en.course_id) en.*, c.title,
           CASE en.status WHEN 'completed' THEN 'completed' WHEN 'active' THEN CASE WHEN en.started_at IS NULL THEN 'not_started' ELSE 'in_progress' END ELSE 'ended' END AS state,
           (en.status = 'active' AND en.is_overdue) AS late,
           CASE WHEN en.status = 'completed' THEN 100 ELSE floor(en.progress_percent)::int END AS percent
      FROM enrolments en JOIN courses c ON c.id = en.course_id AND c.deleted_at IS NULL
     WHERE en.status <> 'cancelled' AND en.user_id IN (SELECT user_id FROM below)
     ORDER BY en.user_id, en.course_id, en.enrolled_at DESC, en.created_at DESC)`;

/**
 * SW63: the published courses with a ticked designation (Audience, SW61) lower than one of mine. A person
 * sees them also when nobody in the own part has that designation: then with 0 people. SW64: a course
 * shows only when the own gender is ticked, as the ticks give it (both = everyone, none = nobody).
 */
const TICKED = `ticked AS (
    SELECT c.id AS course_id, c.title, json_agg(d.name ORDER BY d.hierarchy, d.id) AS names
      FROM courses c JOIN course_designations cd ON cd.course_id = c.id JOIN designations d ON d.id = cd.designation_id
     WHERE c.status = 'published' AND c.deleted_at IS NULL AND d.hierarchy > (SELECT min(hierarchy) FROM mine)
       AND (cardinality(c.audience_genders) = 2 OR c.audience_genders[1] = (SELECT gender FROM users WHERE id = $1))
     GROUP BY c.id)`;

const PROGRESS_JSON = `json_build_object('state', e.state, 'late', e.late, 'percent', e.percent, 'startedAt', e.started_at,
  'lastSeenAt', e.last_accessed_at, 'completedAt', e.completed_at, 'dueDate', e.due_date)`;

const POST_JSON = `json_build_object('place', ${PLACE_JSON}, 'designation', json_build_object('id', d.id, 'name', d.name, 'dgName', d.dg_name))`;

/** SW52: who of the people below match the search ($2), the designation ($3) and the course with its state ($4, $5). */
const PEOPLE = `people AS (
    SELECT b.user_id, min(b.hierarchy) AS top FROM below b
      JOIN users u ON u.id = b.user_id JOIN place_master p ON p.id = b.place_id
     WHERE ($3::int IS NULL OR b.designation_id = $3)
       AND ($2::text IS NULL OR u.name ILIKE $2 OR u.employee_id ILIKE $2 OR p.name ILIKE $2 OR p.name_g ILIKE $2)
       AND ($4::uuid IS NULL OR b.user_id IN (SELECT user_id FROM latest WHERE course_id = $4
            AND ($5::text IS NULL OR state = $5 OR ($5 = 'late' AND late) OR ($5 = 'pending' AND state <> 'completed'))))
     GROUP BY b.user_id)`;

/** SW71: a file that Excel opens with Gujarati names right (the mark at the start says UTF-8). */
const csvFile = (rows: unknown[][]): string => '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

/** SW52: "My team" in the learner app. The part is always worked out from the signed-in person. */
@Injectable()
export class TeamService {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /** For the menu: is there anybody below this person, or a course for a lower designation (SW63)? */
  hasTeam(userId: string): Promise<boolean> {
    return this.tenantDb.runInTenant(async (m) => {
      const [r] = await m.query(`WITH ${BELOW}, ${TICKED} SELECT EXISTS (SELECT 1 FROM below) OR EXISTS (SELECT 1 FROM ticked) AS yes`, [userId]);
      return !!r.yes;
    });
  }

  /** SW58: the courses of the people below, the one most people have first; SW63: and those ticked for a lower designation. */
  courses(userId: string): Promise<{ items: TeamCourseDto[]; people: TeamPeopleDto }> {
    return this.tenantDb.runInTenant(async (m) => ({
      people: (
        await m.query(
          `WITH ${BELOW}, ${LATEST}
           SELECT count(*)::int AS "all", (count(*) FILTER (WHERE done))::int AS completed
             FROM (SELECT bool_and(state = 'completed') AS done FROM latest GROUP BY user_id) x`,
          [userId],
        )
      )[0],
      items: await m.query(
        `WITH ${BELOW}, ${LATEST}, ${TICKED},
              known AS (SELECT course_id, title FROM latest UNION SELECT course_id, title FROM ticked)
         SELECT k.course_id AS id, k.title, count(e.id)::int AS people,
                (count(*) FILTER (WHERE e.state = 'completed'))::int AS completed,
                (count(*) FILTER (WHERE e.state = 'in_progress'))::int AS "inProgress",
                (count(*) FILTER (WHERE e.state = 'not_started'))::int AS "notStarted",
                (count(*) FILTER (WHERE e.state = 'ended'))::int AS ended,
                (count(*) FILTER (WHERE e.late))::int AS late,
                coalesce(floor(avg(e.percent)), 0)::int AS "averagePercent",
                coalesce((SELECT t.names FROM ticked t WHERE t.course_id = k.course_id), '[]'::json) AS "tickedFor"
           FROM known k LEFT JOIN latest e ON e.course_id = k.course_id
          GROUP BY k.course_id, k.title ORDER BY count(e.id) DESC, lower(k.title), k.course_id`,
        [userId],
      ),
    }));
  }

  /** SW58: the courses of one person. Somebody who is not below is "not found", whoever it is. */
  memberCourses(userId: string, memberId: string): Promise<{ items: Array<TeamProgressDto & { id: string; title: string }> }> {
    return this.tenantDb.runInTenant(async (m) => {
      const [r] = await m.query(`WITH ${BELOW} SELECT EXISTS (SELECT 1 FROM below WHERE user_id = $2) AS yes`, [userId, memberId]);
      if (!r.yes) throw new NotFoundException({ error: { code: 'not_found', message: 'This person is not in your team.' } });
      const rows: Array<{ id: string; title: string; progress: TeamProgressDto }> = await m.query(
        `WITH ${BELOW}, ${LATEST} SELECT e.course_id AS id, e.title, ${PROGRESS_JSON} AS progress
           FROM latest e WHERE e.user_id = $2 ORDER BY lower(e.title), e.course_id`,
        [userId, memberId],
      );
      return { items: rows.map(({ id, title, progress }) => ({ id, title, ...progress })) };
    });
  }

  /** SW71: the course report as a file: one line for each course, the numbers of courses(). */
  async coursesCsv(userId: string): Promise<string> {
    const { items } = await this.courses(userId);
    return csvFile([
      ['Course', 'People', 'Completed', 'In progress', 'Not opened', 'Access ended', 'Overdue', 'Average progress %'],
      ...items.map((c) => [c.title, c.people, c.completed, c.inProgress, c.notStarted, c.ended, c.late, c.averagePercent]),
    ]);
  }

  /** SW71: the karyakar report as a file: everybody of list() with the same search and filter, without pages. */
  peopleCsv(userId: string, query: ListTeamDto): Promise<string> {
    return this.tenantDb.runInTenant(async (m) => {
      const rows: unknown[][] = (
        await m.query(
          `WITH ${BELOW}, ${LATEST}, ${PEOPLE},
                post AS (SELECT user_id, string_agg(name, '; ' ORDER BY hierarchy, id) AS designations
                           FROM (SELECT DISTINCT b.user_id, d.id, d.name, d.hierarchy FROM below b JOIN designations d ON d.id = b.designation_id) x GROUP BY user_id),
                spot AS (SELECT user_id, string_agg(name || ' (' || kind || ')', '; ' ORDER BY lower(name), id) AS places
                           FROM (SELECT DISTINCT b.user_id, p.id, p.name, p.kind FROM below b JOIN place_master p ON p.id = b.place_id) x GROUP BY user_id),
                done AS (SELECT user_id, count(*)::int AS n, (count(*) FILTER (WHERE state = 'completed'))::int AS completed,
                                (count(*) FILTER (WHERE state = 'in_progress'))::int AS busy, (count(*) FILTER (WHERE state = 'not_started'))::int AS unopened,
                                (count(*) FILTER (WHERE state = 'ended'))::int AS ended, (count(*) FILTER (WHERE late))::int AS late
                           FROM latest GROUP BY user_id)
           SELECT json_build_array(u.name, u.employee_id, post.designations, spot.places, coalesce(done.n, 0), coalesce(done.completed, 0), coalesce(done.busy, 0),
                  coalesce(done.unopened, 0), coalesce(done.ended, 0), coalesce(done.late, 0), round(100.0 * done.completed / done.n)) AS line
             FROM people JOIN users u ON u.id = people.user_id JOIN post ON post.user_id = u.id JOIN spot ON spot.user_id = u.id LEFT JOIN done ON done.user_id = u.id
            ORDER BY people.top, lower(u.name), u.id`,
          this.params(userId, query),
        )
      ).map((r: { line: unknown[] }) => r.line);
      return csvFile([
        ['Name', 'Karyakar number', 'Designation', 'Place', 'Courses', 'Completed', 'In progress', 'Not opened', 'Access ended', 'Overdue', 'Completed %'],
        ...rows,
      ]);
    });
  }

  private params(userId: string, query: ListTeamDto): unknown[] {
    const q = query.q?.trim();
    return [userId, q ? containsText(q) : null, query.designationId ?? null, query.courseId ?? null, query.state ?? null];
  }

  list(userId: string, query: ListTeamDto): Promise<TeamDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    return this.tenantDb.runInTenant(async (m) => {
      const mine: Array<{ post: UserDesignationDto }> = await m.query(
        `SELECT ${POST_JSON} AS post FROM user_places up JOIN place_master p ON p.id = up.place_id
           JOIN designations d ON d.id = up.designation_id ${PLACES_ABOVE}
          WHERE up.user_id = $1 ORDER BY d.hierarchy, d.id, lower(p.name), p.id`,
        [userId],
      );
      const designations: TeamDto['designations'] = await m.query(
        `WITH ${BELOW}, ${LATEST} SELECT d.id, d.name, d.dg_name AS "dgName", count(DISTINCT b.user_id)::int AS count
           FROM below b JOIN designations d ON d.id = b.designation_id
          WHERE $2::uuid IS NULL OR b.user_id IN (SELECT user_id FROM latest WHERE course_id = $2) GROUP BY d.id ORDER BY d.hierarchy, d.id`,
        [userId, query.courseId ?? null],
      );
      const params = this.params(userId, query);
      const [counts] = await m.query(
        `WITH ${BELOW}, ${LATEST}, ${PEOPLE} SELECT (SELECT count(*) FROM people)::int AS n,
                (SELECT count(DISTINCT user_id) FROM below WHERE $4::uuid IS NULL OR user_id IN (SELECT user_id FROM latest WHERE course_id = $4))::int AS total`,
        params,
      );
      const items: TeamMemberDto[] = await m.query(
        `WITH ${BELOW}, ${LATEST}, ${PEOPLE}
         SELECT u.id, u.name, u.employee_id AS "employeeId",
                (SELECT json_agg(${POST_JSON} ORDER BY d.hierarchy, d.id, lower(p.name), p.id)
                   FROM below b JOIN place_master p ON p.id = b.place_id JOIN designations d ON d.id = b.designation_id ${PLACES_ABOVE}
                  WHERE b.user_id = u.id) AS posts,
                (SELECT json_build_object('assigned', count(*), 'completed', count(*) FILTER (WHERE e.state = 'completed'),
                        'inProgress', count(*) FILTER (WHERE e.state = 'in_progress'), 'notStarted', count(*) FILTER (WHERE e.state = 'not_started'),
                        'ended', count(*) FILTER (WHERE e.state = 'ended'), 'overdue', count(*) FILTER (WHERE e.late))
                   FROM latest e WHERE e.user_id = u.id) AS courses,
                (SELECT ${PROGRESS_JSON} FROM latest e WHERE e.user_id = u.id AND e.course_id = $4) AS course
           FROM people JOIN users u ON u.id = people.user_id
          ORDER BY people.top, lower(u.name), u.id LIMIT $6 OFFSET $7`,
        [...params, pageSize, (page - 1) * pageSize],
      );
      return { mine: mine.map((r) => r.post), designations, items: items.map(({ course, ...i }) => (query.courseId ? { ...i, course } : i)), page, pageSize, totalItems: counts.n, total: counts.total };
    });
  }
}
