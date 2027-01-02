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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.UsersService = void 0;
const async_context_1 = require("../../common/context/async-context");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const identity_service_1 = require("../../database/identity/identity.service");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const user_entity_1 = require("../../entities/tenant/user.entity");
const user_role_entity_1 = require("../../entities/tenant/user-role.entity");
const department_entity_1 = require("../../entities/tenant/department.entity");
let UsersService = class UsersService {
    tenantDb;
    tenantRepo;
    identities;
    constructor(tenantDb, tenantRepo, identities) {
        this.tenantDb = tenantDb;
        this.tenantRepo = tenantRepo;
        this.identities = identities;
    }
    async me(userId, tenantId) {
        const user = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id: userId } }));
        if (!user) {
            throw new common_1.UnauthorizedException({
                code: 'AUTH_REQUIRED',
                message: 'Authentication required.',
            });
        }
        const roleRows = await this.tenantDb.withRepo(user_role_entity_1.UserRole, (repo) => repo.find({ where: { userId } }));
        const roles = roleRows.map((r) => r.role);
        let departmentName = null;
        if (user.departmentId) {
            const dept = await this.tenantDb.withRepo(department_entity_1.Department, (repo) => repo.findOne({ where: { id: user.departmentId } }));
            departmentName = dept?.name ?? null;
        }
        let managerName = null;
        if (user.managerId) {
            const mgr = await this.tenantDb.withRepo(user_entity_1.User, (repo) => repo.findOne({ where: { id: user.managerId } }));
            managerName = mgr?.name ?? null;
        }
        const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
        const department = user.departmentId
            ? { id: user.departmentId, name: departmentName ?? '' }
            : null;
        const meStatus = user.status === 'locked' ? 'locked' : 'active';
        return {
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                mobile: user.mobile,
                employeeId: user.employeeId,
                designation: user.designation,
                department,
                roles,
                status: meStatus,
                avatarUrl: user.avatarUrl,
                createdAt: new Date(user.createdAt).toISOString(),
            },
            id: user.id,
            email: user.email,
            name: user.name,
            mobile: user.mobile,
            avatarUrl: user.avatarUrl,
            designation: user.designation,
            employeeId: user.employeeId,
            joiningDate: user.joiningDate,
            departmentId: user.departmentId,
            departmentName,
            managerId: user.managerId,
            managerName,
            roles,
            tenantId,
            tenant: {
                id: tenant?.id ?? tenantId,
                name: tenant?.name ?? '',
                subdomain: tenant?.subdomain ?? '',
                logoUrl: tenant?.logoUrl ?? null,
                primaryColor: tenant?.primaryColor ?? '#2563EB',
                kind: tenant?.kind ?? 'paid',
                status: tenant?.status ?? 'active',
            },
            permissions: this.permissionsFor(roles),
            ...(await this.identities.signInRequirements(user.id, roles, (0, async_context_1.getContext)().authMethod)),
            unreadNotificationCount: 0,
        };
    }
    permissionsFor(roles) {
        const isAdmin = roles.some((r) => ['tenant_admin', 'super_admin'].includes(r));
        return {
            canManageUsers: isAdmin,
            canManageCourses: isAdmin || roles.includes('instructor'),
            canManageBilling: isAdmin,
            canViewReports: isAdmin || roles.includes('manager'),
        };
    }
};
exports.UsersService = UsersService;
exports.UsersService = UsersService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        typeorm_2.Repository,
        identity_service_1.IdentityService])
], UsersService);
//# sourceMappingURL=users.service.js.map