import { Injectable } from '@nestjs/common';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { containsText, PLACE_JSON, PLACES_ABOVE, UserDesignationDto } from '../org/services/user-designations.service';
import { ListTeamDto } from './dto/team.dto';

export interface TeamMemberDto {
  id: string;
  name: string;
  employeeId: string | null;
  /** Only the designations inside my part, the highest first. */
  posts: UserDesignationDto[];
  courses: { assigned: number; completed: number; overdue: number };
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

const POST_JSON = `json_build_object('place', ${PLACE_JSON}, 'designation', json_build_object('id', d.id, 'name', d.name, 'dgName', d.dg_name))`;

/** SW52: "My team" in the learner app. The part is always worked out from the signed-in person. */
@Injectable()
export class TeamService {
  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /** For the menu: is there anybody below this person? */
  hasTeam(userId: string): Promise<boolean> {
    return this.tenantDb.runInTenant(async (m) => {
      const [r] = await m.query(`WITH ${BELOW} SELECT EXISTS (SELECT 1 FROM below) AS yes`, [userId]);
      return !!r.yes;
    });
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
        `WITH ${BELOW} SELECT d.id, d.name, d.dg_name AS "dgName", count(DISTINCT b.user_id)::int AS count
           FROM below b JOIN designations d ON d.id = b.designation_id GROUP BY d.id ORDER BY d.hierarchy, d.id`,
        [userId],
      );
      const q = query.q?.trim();
      const params = [userId, q ? containsText(q) : null, query.designationId ?? null];
      const people = `people AS (
        SELECT b.user_id, min(b.hierarchy) AS top FROM below b
          JOIN users u ON u.id = b.user_id JOIN place_master p ON p.id = b.place_id
         WHERE ($3::int IS NULL OR b.designation_id = $3)
           AND ($2::text IS NULL OR u.name ILIKE $2 OR u.employee_id ILIKE $2 OR p.name ILIKE $2 OR p.name_g ILIKE $2)
         GROUP BY b.user_id)`;
      const [counts] = await m.query(
        `WITH ${BELOW}, ${people} SELECT (SELECT count(*) FROM people)::int AS n, (SELECT count(DISTINCT user_id) FROM below)::int AS total`,
        params,
      );
      const items: TeamMemberDto[] = await m.query(
        `WITH ${BELOW}, ${people}
         SELECT u.id, u.name, u.employee_id AS "employeeId",
                (SELECT json_agg(${POST_JSON} ORDER BY d.hierarchy, d.id, lower(p.name), p.id)
                   FROM below b JOIN place_master p ON p.id = b.place_id JOIN designations d ON d.id = b.designation_id ${PLACES_ABOVE}
                  WHERE b.user_id = u.id) AS posts,
                (SELECT json_build_object('assigned', count(*), 'completed', count(*) FILTER (WHERE e.status = 'completed'),
                        'overdue', count(*) FILTER (WHERE e.status = 'active' AND e.is_overdue))
                   FROM (SELECT DISTINCT ON (en.course_id) en.status, en.is_overdue
                           FROM enrolments en JOIN courses c ON c.id = en.course_id AND c.deleted_at IS NULL
                          WHERE en.user_id = u.id AND en.status <> 'cancelled'
                          ORDER BY en.course_id, en.enrolled_at DESC, en.created_at DESC) e) AS courses
           FROM people JOIN users u ON u.id = people.user_id
          ORDER BY people.top, lower(u.name), u.id LIMIT $4 OFFSET $5`,
        [...params, pageSize, (page - 1) * pageSize],
      );
      return { mine: mine.map((r) => r.post), designations, items, page, pageSize, totalItems: counts.n, total: counts.total };
    });
  }
}
