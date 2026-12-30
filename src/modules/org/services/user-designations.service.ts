import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AuditService } from '../../../common/services/audit.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { PlaceType } from '../../../entities/tenant/place.entity';
import { AssignDesignationDto, ListAssignmentsDto, ListPlacesDto } from '../dto/user-designations.dto';
import { AudienceSyncService } from '../../enrolments/audience-sync.service';

export interface PlaceDto {
  id: number;
  type: PlaceType;
  /** The company's finer kind, such as BSC Mandal. */
  kind: string;
  name: string;
  nameG: string | null;
  wing: 'male' | 'female';
  /** The places above it, from the nearest up; many mandals share a name. */
  path: string[];
}
export interface UserDesignationDto {
  place: PlaceDto;
  designation: { id: number; name: string; dgName: string };
}
export interface Person { id: string; name: string; employeeId: string | null; gender: 'male' | 'female' | null }
export interface UserDesignationsDto {
  user: Person;
  /** The one shown for the person (users.designation): the highest of the items. */
  designation: string | null;
  items: UserDesignationDto[];
}

/** How many places a search gives; the total tells the screen that there are more. */
const PLACES_LIMIT = 50;

export const PLACE_JSON = `json_build_object('id', p.id, 'type', p.type, 'kind', p.kind, 'name', p.name, 'nameG', p.name_g, 'wing', p.wing,
  'path', to_json(array_remove(ARRAY[
    CASE WHEN a1.type <> 'department' THEN a1.name END,
    CASE WHEN a2.type <> 'department' THEN a2.name END,
    CASE WHEN a3.type <> 'department' THEN a3.name END], NULL)))`;
/** A mandal is in a xetra, in a zone, in a region: three steps up is all there is below a department. */
export const PLACES_ABOVE = `LEFT JOIN place_master a1 ON a1.id = p.parent_id
  LEFT JOIN place_master a2 ON a2.id = a1.parent_id
  LEFT JOIN place_master a3 ON a3.id = a2.parent_id`;

/** Text for ILIKE that finds the words as typed: % and _ are ordinary characters. */
export const containsText = (q: string): string => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * SW48: the designations of people, by place. One person can hold several, in several places
 * (user_places, SW31). `users.designation`, which the other screens show, follows: the highest one
 * by the hierarchy number, the same rule as the import of the company's list.
 */
@Injectable()
export class UserDesignationsService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly audit: AuditService,
    private readonly audience: AudienceSyncService,
  ) {}

  get(userId: string): Promise<UserDesignationsDto> {
    return this.tenantDb.runInTenant((m) => this.read(m, userId));
  }

  assign(userId: string, dto: AssignDesignationDto): Promise<UserDesignationsDto> {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lockPerson(m, userId);
      const [designation] = await m.query(`SELECT id, name FROM designations WHERE id = $1`, [dto.designationId]);
      if (!designation) throw new NotFoundException({ code: 'DESIGNATION_NOT_FOUND', message: 'Designation not found.' });
      const ids = [...new Set(dto.placeIds)];
      const [{ n }] = await m.query(`SELECT count(*)::int AS n FROM place_master WHERE id = ANY($1::int[])`, [ids]);
      if (n !== ids.length) throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'One of the places was not found.' });
      const added: Array<{ name: string }> = await m.query(
        `WITH done AS (
           INSERT INTO user_places (user_id, place_id, designation_id)
           SELECT $1::uuid, x, $3::int FROM unnest($2::int[]) x ON CONFLICT DO NOTHING RETURNING place_id)
         SELECT p.name FROM done JOIN place_master p ON p.id = done.place_id ORDER BY p.name, p.id`,
        [userId, ids, dto.designationId],
      );
      if (added.length) {
        await this.showHighest(m, userId);
        await this.log(m, 'user.designation_assigned', userId, designation.name, added.map((p) => p.name));
      }
      return this.read(m, userId);
    });
  }

  remove(userId: string, placeId: number, designationId: number): Promise<UserDesignationsDto> {
    return this.tenantDb.runInTenant(async (m) => {
      await this.lockPerson(m, userId);
      const [gone]: Array<{ place: string; designation: string }> = await m.query(
        `WITH done AS (
           DELETE FROM user_places WHERE user_id = $1 AND place_id = $2 AND designation_id = $3 RETURNING place_id, designation_id)
         SELECT p.name AS place, d.name AS designation
           FROM done JOIN place_master p ON p.id = done.place_id JOIN designations d ON d.id = done.designation_id`,
        [userId, placeId, designationId],
      );
      if (!gone) throw new NotFoundException({ code: 'USER_DESIGNATION_NOT_FOUND', message: 'This person does not have this designation there.' });
      await this.showHighest(m, userId);
      await this.log(m, 'user.designation_removed', userId, gone.designation, [gone.place]);
      return this.read(m, userId);
    });
  }

  /**
   * SW54: the dropdown on "Edit user". A person with one designation gets the chosen one in the same
   * place. With several nobody can tell which one is meant, and none (null) is a removal: both are done
   * on the Designations tab. A person without designations by place is left alone (free text, as before).
   */
  async changeOnlyOne(m: EntityManager, userId: string, name: string | null): Promise<void> {
    await this.lockPerson(m, userId);
    const held: Array<{ place_id: number; designation_id: number; place: string; designation: string }> = await m.query(
      `SELECT up.place_id, up.designation_id, p.name AS place, d.name AS designation
         FROM user_places up JOIN place_master p ON p.id = up.place_id JOIN designations d ON d.id = up.designation_id
        WHERE up.user_id = $1 LIMIT 2`,
      [userId],
    );
    if (!held.length) return;
    const [chosen]: Array<{ id: number }> = await m.query(`SELECT id FROM designations WHERE name = $1`, [name]);
    if (held.length > 1 || !chosen) {
      throw new ConflictException({ code: 'designation_by_place', message: 'Change the designation of this person on the Designations tab.' });
    }
    const [old] = held;
    if (old.designation_id === chosen.id) return;
    await m.query(`UPDATE user_places SET designation_id = $3 WHERE user_id = $1 AND place_id = $2`, [userId, old.place_id, chosen.id]);
    await this.showHighest(m, userId);
    await this.log(m, 'user.designation_removed', userId, old.designation, [old.place]);
    await this.log(m, 'user.designation_assigned', userId, name!, [old.place]);
  }

  /** Places to choose from. The words may be in the name (either language), the register number or the places above. */
  places(query: ListPlacesDto): Promise<{ items: PlaceDto[]; totalItems: number }> {
    return this.tenantDb.runInTenant(async (m) => {
      const q = query.q?.trim();
      const params = [query.type ?? null, query.wing ?? null, q ? containsText(q) : null];
      const from = `FROM place_master p ${PLACES_ABOVE}
        WHERE ($1::text IS NULL OR p.type = $1) AND ($2::text IS NULL OR p.wing = $2)
          AND ($3::text IS NULL OR p.name ILIKE $3 OR p.name_g ILIKE $3 OR p.reg_no ILIKE $3
               OR a1.name ILIKE $3 OR a2.name ILIKE $3 OR a3.name ILIKE $3)`;
      const [{ n }] = await m.query(`SELECT count(*)::int AS n ${from}`, params);
      // A place whose own name has the words comes before one that is only inside such a place.
      const rows: Array<{ place: PlaceDto }> = await m.query(
        `SELECT ${PLACE_JSON} AS place ${from}
          ORDER BY ($3::text IS NOT NULL AND NOT (p.name ILIKE $3 OR COALESCE(p.name_g ILIKE $3, false))), lower(p.name), p.id
          LIMIT ${PLACES_LIMIT}`,
        params,
      );
      return { items: rows.map((r) => r.place), totalItems: n };
    });
  }

  /** People with all their designations. Deactivated people are left out, as on the Users page. */
  overview(query: ListAssignmentsDto): Promise<{ items: Array<{ user: Person; items: UserDesignationDto[] }>; page: number; pageSize: number; totalItems: number }> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const having = { any: 'true', with: 'c.n > 0', several: 'c.n > 1', none: 'c.n = 0' }[query.show ?? 'any'];
    return this.tenantDb.runInTenant(async (m) => {
      const q = query.q?.trim();
      const params = [q ? containsText(q) : null, query.designationId ?? null];
      const from = `FROM users u
        CROSS JOIN LATERAL (SELECT count(*)::int AS n FROM user_places up WHERE up.user_id = u.id) c
        WHERE u.deleted_at IS NULL AND u.status IN ('active','locked','pending_invite') AND ${having}
          AND ($1::text IS NULL OR u.name ILIKE $1 OR u.employee_id ILIKE $1
               OR EXISTS (SELECT 1 FROM user_places up JOIN place_master p ON p.id = up.place_id
                           WHERE up.user_id = u.id AND (p.name ILIKE $1 OR p.name_g ILIKE $1)))
          AND ($2::int IS NULL OR EXISTS (SELECT 1 FROM user_places up WHERE up.user_id = u.id AND up.designation_id = $2))`;
      const [{ n }] = await m.query(`SELECT count(*)::int AS n ${from}`, params);
      const people: Person[] = await m.query(
        `SELECT u.id, u.name, u.employee_id AS "employeeId", u.gender ${from} ORDER BY lower(u.name), u.id LIMIT $3 OFFSET $4`,
        [...params, pageSize, (page - 1) * pageSize],
      );
      const held = await this.itemsOf(m, people.map((p) => p.id));
      return { items: people.map((user) => ({ user, items: held.get(user.id) ?? [] })), page, pageSize, totalItems: n };
    });
  }

  private async read(m: EntityManager, userId: string): Promise<UserDesignationsDto> {
    const [row]: Array<Person & { designation: string | null }> = await m.query(
      `SELECT id, name, employee_id AS "employeeId", gender, designation FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [userId],
    );
    if (!row) throw this.personNotFound();
    const { designation, ...user } = row;
    return { user, designation, items: (await this.itemsOf(m, [userId])).get(userId) ?? [] };
  }

  private async itemsOf(m: EntityManager, userIds: string[]): Promise<Map<string, UserDesignationDto[]>> {
    const rows: Array<UserDesignationDto & { user_id: string }> = await m.query(
      `SELECT up.user_id, ${PLACE_JSON} AS place, json_build_object('id', d.id, 'name', d.name, 'dgName', d.dg_name) AS designation
         FROM user_places up
         JOIN place_master p ON p.id = up.place_id
         JOIN designations d ON d.id = up.designation_id ${PLACES_ABOVE}
        WHERE up.user_id = ANY($1::uuid[])
        ORDER BY d.hierarchy, d.id, lower(p.name), p.id`,
      [userIds],
    );
    const out = new Map<string, UserDesignationDto[]>();
    for (const { user_id, ...item } of rows) out.set(user_id, [...(out.get(user_id) ?? []), item]);
    return out;
  }

  /** Two changes for the same person at once wait for each other, so the shown designation is right. */
  private async lockPerson(m: EntityManager, userId: string): Promise<void> {
    const rows = await m.query(`SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [userId]);
    if (!rows.length) throw this.personNotFound();
  }

  private async showHighest(m: EntityManager, userId: string): Promise<void> {
    await m.query(
      `UPDATE users SET updated_at = now(), designation =
         (SELECT d.name FROM user_places up JOIN designations d ON d.id = up.designation_id
           WHERE up.user_id = $1 ORDER BY d.hierarchy, d.id LIMIT 1)
        WHERE id = $1`,
      [userId],
    );
    await this.audience.sync(m, { userId }); // SW61: the courses of the new designation, and of the old one
  }

  private log(m: EntityManager, action: string, userId: string, designation: string, places: string[]): Promise<void> {
    return this.audit.logWith(m, { action, category: 'user', entityType: 'user', entityId: userId, details: { designation, places } });
  }

  private personNotFound(): NotFoundException {
    return new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
  }
}
