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
exports.SsoTestService = void 0;
const common_1 = require("@nestjs/common");
const async_context_1 = require("../../common/context/async-context");
const sso_1 = require("../../common/sso");
const sso_token_1 = require("../../common/sso-token");
const tenant_url_1 = require("../../common/tenant-url");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const user_role_entity_1 = require("../../entities/tenant/user-role.entity");
const user_entity_1 = require("../../entities/tenant/user.entity");
const PAGE_SIZE = 50;
const TOKEN_MIDDLE = 'sso-test-page';
let SsoTestService = class SsoTestService {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async people(q = '', page = 1) {
        const text = q.trim().toLowerCase();
        const [rows, total] = await this.tenantDb.runInTenant((m) => {
            const qb = this.learners(m.getRepository(user_entity_1.User).createQueryBuilder('u'));
            if (text) {
                qb.andWhere(`(position(:text in lower(u.name)) > 0 OR position(:text in lower(u.employee_id)) > 0 OR position(:text in lower(coalesce(u.designation, ''))) > 0)`, { text });
            }
            return qb
                .orderBy('u.name', 'ASC')
                .addOrderBy('u.id', 'ASC')
                .skip((page - 1) * PAGE_SIZE)
                .take(PAGE_SIZE)
                .getManyAndCount();
        });
        return {
            items: rows.map((u) => ({ name: u.name, number: (u.employeeId ?? '').trim(), designation: u.designation || null })),
            total,
            page,
            limit: PAGE_SIZE,
        };
    }
    async token(personNumber) {
        const key = (0, sso_1.ssoEncKey)();
        const { subdomain } = (0, async_context_1.getContext)();
        if (!key || !subdomain)
            throw new common_1.NotFoundException({ code: 'RESOURCE_NOT_FOUND', message: 'Not found.' });
        const number = personNumber.trim();
        const known = await this.tenantDb.runInTenant((m) => this.learners(m.getRepository(user_entity_1.User).createQueryBuilder('u')).andWhere('btrim(u.employee_id) = :number', { number }).getCount());
        if (known === 0) {
            throw new common_1.NotFoundException({ code: 'SSO_TEST_PERSON_NOT_FOUND', message: 'No learner has this number.' });
        }
        const token = (0, sso_token_1.makeSsoToken)(number, key, Math.floor(Date.now() / 1000), TOKEN_MIDDLE);
        return { url: (0, tenant_url_1.tenantUrl)(subdomain, `/sso?t=${encodeURIComponent(token)}`) };
    }
    learners(qb) {
        const otherRole = qb.subQuery().select('1').from(user_role_entity_1.UserRole, 'r').where(`r.user_id = u.id AND r.role <> 'learner'`).getQuery();
        return qb
            .where('u.deleted_at IS NULL')
            .andWhere(`u.status IN ('active', 'pending_invite')`)
            .andWhere(`btrim(coalesce(u.employee_id, '')) <> ''`)
            .andWhere(`NOT EXISTS ${otherRole}`);
    }
};
exports.SsoTestService = SsoTestService;
exports.SsoTestService = SsoTestService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], SsoTestService);
//# sourceMappingURL=sso-test.service.js.map