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
exports.UserDesignationsService = exports.containsText = exports.PLACES_ABOVE = exports.PLACE_JSON = void 0;
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../../../common/services/audit.service");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const audience_sync_service_1 = require("../../enrolments/audience-sync.service");
const PLACES_LIMIT = 50;
exports.PLACE_JSON = `json_build_object('id', p.id, 'type', p.type, 'kind', p.kind, 'name', p.name, 'nameG', p.name_g, 'wing', p.wing,
  'path', to_json(array_remove(ARRAY[
    CASE WHEN a1.type <> 'department' THEN a1.name END,
    CASE WHEN a2.type <> 'department' THEN a2.name END,
    CASE WHEN a3.type <> 'department' THEN a3.name END], NULL)))`;
exports.PLACES_ABOVE = `LEFT JOIN place_master a1 ON a1.id = p.parent_id
  LEFT JOIN place_master a2 ON a2.id = a1.parent_id
  LEFT JOIN place_master a3 ON a3.id = a2.parent_id`;
const containsText = (q) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;
exports.containsText = containsText;
let UserDesignationsService = class UserDesignationsService {
    tenantDb;
    audit;
    audience;
    constructor(tenantDb, audit, audience) {
        this.tenantDb = tenantDb;
        this.audit = audit;
        this.audience = audience;
    }
    get(userId) {
        return this.tenantDb.runInTenant((m) => this.read(m, userId));
    }
    assign(userId, dto) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lockPerson(m, userId);
            const [designation] = await m.query(`SELECT id, name FROM designations WHERE id = $1`, [dto.designationId]);
            if (!designation)
                throw new common_1.NotFoundException({ code: 'DESIGNATION_NOT_FOUND', message: 'Designation not found.' });
            const ids = [...new Set(dto.placeIds)];
            const [{ n }] = await m.query(`SELECT count(*)::int AS n FROM place_master WHERE id = ANY($1::int[])`, [ids]);
            if (n !== ids.length)
                throw new common_1.NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'One of the places was not found.' });
            const added = await m.query(`WITH done AS (
           INSERT INTO user_places (user_id, place_id, designation_id)
           SELECT $1::uuid, x, $3::int FROM unnest($2::int[]) x ON CONFLICT DO NOTHING RETURNING place_id)
         SELECT p.name FROM done JOIN place_master p ON p.id = done.place_id ORDER BY p.name, p.id`, [userId, ids, dto.designationId]);
            if (added.length) {
                await this.showHighest(m, userId);
                await this.log(m, 'user.designation_assigned', userId, designation.name, added.map((p) => p.name));
            }
            return this.read(m, userId);
        });
    }
    remove(userId, placeId, designationId) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.lockPerson(m, userId);
            const [gone] = await m.query(`WITH done AS (
           DELETE FROM user_places WHERE user_id = $1 AND place_id = $2 AND designation_id = $3 RETURNING place_id, designation_id)
         SELECT p.name AS place, d.name AS designation
           FROM done JOIN place_master p ON p.id = done.place_id JOIN designations d ON d.id = done.designation_id`, [userId, placeId, designationId]);
            if (!gone)
                throw new common_1.NotFoundException({ code: 'USER_DESIGNATION_NOT_FOUND', message: 'This person does not have this designation there.' });
            await this.showHighest(m, userId);
            await this.log(m, 'user.designation_removed', userId, gone.designation, [gone.place]);
            return this.read(m, userId);
        });
    }
    async changeOnlyOne(m, userId, name) {
        await this.lockPerson(m, userId);
        const held = await m.query(`SELECT up.place_id, up.designation_id, p.name AS place, d.name AS designation
         FROM user_places up JOIN place_master p ON p.id = up.place_id JOIN designations d ON d.id = up.designation_id
        WHERE up.user_id = $1 LIMIT 2`, [userId]);
        if (!held.length)
            return;
        const [chosen] = await m.query(`SELECT id FROM designations WHERE name = $1`, [name]);
        if (held.length > 1 || !chosen) {
            throw new common_1.ConflictException({ code: 'designation_by_place', message: 'Change the designation of this person on the Designations tab.' });
        }
        const [old] = held;
        if (old.designation_id === chosen.id)
            return;
        await m.query(`UPDATE user_places SET designation_id = $3 WHERE user_id = $1 AND place_id = $2`, [userId, old.place_id, chosen.id]);
        await this.showHighest(m, userId);
        await this.log(m, 'user.designation_removed', userId, old.designation, [old.place]);
        await this.log(m, 'user.designation_assigned', userId, name, [old.place]);
    }
    places(query) {
        return this.tenantDb.runInTenant(async (m) => {
            const q = query.q?.trim();
            const params = [query.type ?? null, query.wing ?? null, q ? (0, exports.containsText)(q) : null];
            const from = `FROM place_master p ${exports.PLACES_ABOVE}
        WHERE ($1::text IS NULL OR p.type = $1) AND ($2::text IS NULL OR p.wing = $2)
          AND ($3::text IS NULL OR p.name ILIKE $3 OR p.name_g ILIKE $3 OR p.reg_no ILIKE $3
               OR a1.name ILIKE $3 OR a2.name ILIKE $3 OR a3.name ILIKE $3)`;
            const [{ n }] = await m.query(`SELECT count(*)::int AS n ${from}`, params);
            const rows = await m.query(`SELECT ${exports.PLACE_JSON} AS place ${from}
          ORDER BY ($3::text IS NOT NULL AND NOT (p.name ILIKE $3 OR COALESCE(p.name_g ILIKE $3, false))), lower(p.name), p.id
          LIMIT ${PLACES_LIMIT}`, params);
            return { items: rows.map((r) => r.place), totalItems: n };
        });
    }
    overview(query) {
        const page = query.page ?? 1;
        const pageSize = query.pageSize ?? 25;
        const having = { any: 'true', with: 'c.n > 0', several: 'c.n > 1', none: 'c.n = 0' }[query.show ?? 'any'];
        return this.tenantDb.runInTenant(async (m) => {
            const q = query.q?.trim();
            const params = [q ? (0, exports.containsText)(q) : null, query.designationId ?? null];
            const from = `FROM users u
        CROSS JOIN LATERAL (SELECT count(*)::int AS n FROM user_places up WHERE up.user_id = u.id) c
        WHERE u.deleted_at IS NULL AND u.status IN ('active','locked','pending_invite') AND ${having}
          AND ($1::text IS NULL OR u.name ILIKE $1 OR u.employee_id ILIKE $1
               OR EXISTS (SELECT 1 FROM user_places up JOIN place_master p ON p.id = up.place_id
                           WHERE up.user_id = u.id AND (p.name ILIKE $1 OR p.name_g ILIKE $1)))
          AND ($2::int IS NULL OR EXISTS (SELECT 1 FROM user_places up WHERE up.user_id = u.id AND up.designation_id = $2))`;
            const [{ n }] = await m.query(`SELECT count(*)::int AS n ${from}`, params);
            const people = await m.query(`SELECT u.id, u.name, u.employee_id AS "employeeId", u.gender ${from} ORDER BY lower(u.name), u.id LIMIT $3 OFFSET $4`, [...params, pageSize, (page - 1) * pageSize]);
            const held = await this.itemsOf(m, people.map((p) => p.id));
            return { items: people.map((user) => ({ user, items: held.get(user.id) ?? [] })), page, pageSize, totalItems: n };
        });
    }
    async read(m, userId) {
        const [row] = await m.query(`SELECT id, name, employee_id AS "employeeId", gender, designation FROM users WHERE id = $1 AND deleted_at IS NULL`, [userId]);
        if (!row)
            throw this.personNotFound();
        const { designation, ...user } = row;
        return { user, designation, items: (await this.itemsOf(m, [userId])).get(userId) ?? [] };
    }
    async itemsOf(m, userIds) {
        const rows = await m.query(`SELECT up.user_id, ${exports.PLACE_JSON} AS place, json_build_object('id', d.id, 'name', d.name, 'dgName', d.dg_name) AS designation
         FROM user_places up
         JOIN place_master p ON p.id = up.place_id
         JOIN designations d ON d.id = up.designation_id ${exports.PLACES_ABOVE}
        WHERE up.user_id = ANY($1::uuid[])
        ORDER BY d.hierarchy, d.id, lower(p.name), p.id`, [userIds]);
        const out = new Map();
        for (const { user_id, ...item } of rows)
            out.set(user_id, [...(out.get(user_id) ?? []), item]);
        return out;
    }
    async lockPerson(m, userId) {
        const rows = await m.query(`SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [userId]);
        if (!rows.length)
            throw this.personNotFound();
    }
    async showHighest(m, userId) {
        await m.query(`UPDATE users SET updated_at = now(), designation =
         (SELECT d.name FROM user_places up JOIN designations d ON d.id = up.designation_id
           WHERE up.user_id = $1 ORDER BY d.hierarchy, d.id LIMIT 1)
        WHERE id = $1`, [userId]);
        await this.audience.sync(m, { userId });
    }
    log(m, action, userId, designation, places) {
        return this.audit.logWith(m, { action, category: 'user', entityType: 'user', entityId: userId, details: { designation, places } });
    }
    personNotFound() {
        return new common_1.NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }
};
exports.UserDesignationsService = UserDesignationsService;
exports.UserDesignationsService = UserDesignationsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        audit_service_1.AuditService,
        audience_sync_service_1.AudienceSyncService])
], UserDesignationsService);
//# sourceMappingURL=user-designations.service.js.map