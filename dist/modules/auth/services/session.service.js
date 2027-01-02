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
exports.SessionService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const session_entity_1 = require("../../../entities/tenant/session.entity");
const user_role_entity_1 = require("../../../entities/tenant/user-role.entity");
const auth_constants_1 = require("../auth.constants");
let SessionService = class SessionService {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async createWithCap(input) {
        return this.tenantDb.runInTenant(async (manager) => {
            await manager.query(`SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':' || $1))`, [input.userId]);
            const repo = manager.getRepository(session_entity_1.Session);
            const now = new Date();
            const active = await repo.find({
                where: { userId: input.userId, revokedAt: (0, typeorm_1.IsNull)() },
                order: { createdAt: 'ASC' },
            });
            const live = active.filter((s) => s.expiresAt > now);
            const overflow = live.length - ((0, auth_constants_1.sessionSettings)().maxDevices - 1);
            for (let i = 0; i < overflow; i++) {
                live[i].revokedAt = now;
                live[i].revokedReason = 'evicted_oldest';
                await repo.save(live[i]);
            }
            const session = repo.create({
                ...(input.id ? { id: input.id } : {}),
                userId: input.userId,
                accessTokenJti: input.accessTokenJti,
                refreshTokenHash: input.refreshTokenHash,
                clientPlatform: input.clientPlatform,
                ipAddress: input.ipAddress,
                userAgent: input.userAgent ?? null,
                expiresAt: input.expiresAt,
                authMethod: input.authMethod,
                persistent: input.persistent,
            });
            return repo.save(session);
        });
    }
    async findActiveByJti(jti) {
        return this.tenantDb.withRepo(session_entity_1.Session, (repo) => repo.findOne({ where: { accessTokenJti: jti, revokedAt: (0, typeorm_1.IsNull)() } }));
    }
    async findActiveWithRoles(jti) {
        return this.tenantDb.withRepo(session_entity_1.Session, async (repo) => {
            const { entities, raw } = await repo
                .createQueryBuilder('s')
                .addSelect((q) => q.select('COALESCE(array_agg(ur.role), ARRAY[]::varchar[])').from(user_role_entity_1.UserRole, 'ur').where('ur.user_id = s.user_id'), 'current_roles')
                .where('s.access_token_jti = :jti AND s.revoked_at IS NULL', { jti })
                .getRawAndEntities();
            return entities[0] ? { session: entities[0], roles: (raw[0]?.current_roles ?? []) } : null;
        });
    }
    async findActiveByRefreshHash(hash) {
        return this.tenantDb.withRepo(session_entity_1.Session, (repo) => repo.findOne({ where: { refreshTokenHash: hash, revokedAt: (0, typeorm_1.IsNull)() } }));
    }
    async activeIdInSchema(schema, jti) {
        const row = await this.tenantDb.runInSchema(schema, (m) => m.getRepository(session_entity_1.Session).findOne({ where: { accessTokenJti: jti, revokedAt: (0, typeorm_1.IsNull)() } }));
        return row && row.expiresAt > new Date() ? row.id : null;
    }
    async isLiveInSchema(schema, id) {
        const row = await this.tenantDb.runInSchema(schema, (m) => m.getRepository(session_entity_1.Session).findOne({ where: { id, revokedAt: (0, typeorm_1.IsNull)() } }));
        return !!row && row.expiresAt > new Date();
    }
    async hasRoleInSchema(schema, userId, roles) {
        const rows = await this.tenantDb.runInSchema(schema, (m) => m.query(`SELECT 1 FROM user_roles WHERE user_id = $1 AND role = ANY($2) LIMIT 1`, [userId, roles]));
        return rows.length > 0;
    }
    async findActiveById(id) {
        return this.tenantDb.withRepo(session_entity_1.Session, (repo) => repo.findOne({ where: { id, revokedAt: (0, typeorm_1.IsNull)() } }));
    }
    async findActiveByPreviousRefreshHash(hash) {
        return this.tenantDb.withRepo(session_entity_1.Session, (repo) => repo.findOne({ where: { previousRefreshHash: hash, revokedAt: (0, typeorm_1.IsNull)() } }));
    }
    async rotate(session, newJti, newRefreshHash, newExpiresAt) {
        const now = new Date();
        await this.tenantDb.withRepo(session_entity_1.Session, (repo) => repo.update(session.id, {
            accessTokenJti: newJti,
            refreshTokenHash: newRefreshHash,
            previousRefreshHash: session.refreshTokenHash,
            rotatedAt: now,
            expiresAt: newExpiresAt,
            lastActiveAt: now,
        }));
    }
    async revokeByJti(jti, reason) {
        await this.tenantDb.withRepo(session_entity_1.Session, (repo) => repo.update({ accessTokenJti: jti, revokedAt: (0, typeorm_1.IsNull)() }, { revokedAt: new Date(), revokedReason: reason }));
    }
    async revokeAllForUser(userId, reason) {
        await this.tenantDb.withRepo(session_entity_1.Session, (repo) => repo.update({ userId, revokedAt: (0, typeorm_1.IsNull)() }, { revokedAt: new Date(), revokedReason: reason }));
    }
    async sweepExpired() {
        await this.tenantDb.withRepo(session_entity_1.Session, (repo) => repo.update({ revokedAt: (0, typeorm_1.IsNull)(), expiresAt: (0, typeorm_1.LessThanOrEqual)(new Date()) }, { revokedAt: new Date(), revokedReason: 'expired' }));
    }
};
exports.SessionService = SessionService;
exports.SessionService = SessionService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], SessionService);
//# sourceMappingURL=session.service.js.map