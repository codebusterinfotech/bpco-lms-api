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
exports.ProfileService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const async_context_1 = require("../../../common/context/async-context");
const sso_1 = require("../../../common/sso");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const user_entity_1 = require("../../../entities/tenant/user.entity");
const audit_service_1 = require("../../../common/services/audit.service");
const password_service_1 = require("../../auth/services/password.service");
const current_password_1 = require("../../auth/current-password");
const identity_service_1 = require("../../../database/identity/identity.service");
const sign_in_event_service_1 = require("../../../common/services/sign-in-event.service");
const sign_in_reason_1 = require("../../auth/sign-in-reason");
const user_mapper_1 = require("../user-mapper");
let ProfileService = class ProfileService {
    tenantDb;
    audit;
    passwords;
    identities;
    signInEvents;
    constructor(tenantDb, audit, passwords, identities, signInEvents) {
        this.tenantDb = tenantDb;
        this.audit = audit;
        this.passwords = passwords;
        this.identities = identities;
        this.signInEvents = signInEvents;
    }
    async updateMe(dto) {
        const id = (0, async_context_1.getContext)().userId;
        return this.tenantDb.runInTenant(async (m) => {
            const repo = m.getRepository(user_entity_1.User);
            const user = await repo.findOne({ where: { id, deletedAt: (0, typeorm_1.IsNull)() } });
            if (!user)
                throw new common_1.UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Authentication required.' });
            const patch = {};
            const changed = [];
            if (dto.name !== undefined && dto.name !== user.name) {
                patch.name = dto.name;
                changed.push('name');
            }
            if (dto.designation !== undefined) {
                patch.designation = dto.designation;
                changed.push('designation');
            }
            if (dto.employeeId !== undefined) {
                if ((0, sso_1.ssoTokenEnabled)() && (dto.employeeId?.trim() || null) !== (user.employeeId?.trim() || null)) {
                    throw new common_1.ForbiddenException({
                        code: 'EMPLOYEE_ID_LOCKED',
                        message: "Your Employee ID signs you in from your organisation's app. Ask your LMS admin to change it.",
                    });
                }
                patch.employeeId = dto.employeeId;
                changed.push('employeeId');
            }
            if (dto.mobile !== undefined) {
                patch.mobile = dto.mobile;
                changed.push('mobile');
            }
            if (changed.length > 0) {
                await repo.update(id, patch);
                await this.audit.logWith(m, {
                    action: 'user.profile_updated_self',
                    category: 'user',
                    entityType: 'user',
                    entityId: id,
                    details: { changedFields: changed },
                });
            }
            const dto2 = await (0, user_mapper_1.buildUserDto)(m, id);
            return dto2;
        });
    }
    async changePassword(dto, currentJti) {
        const id = (0, async_context_1.getContext)().userId;
        const identity = await this.identities.findForTenantUser(id);
        const row = { event: 'password_changed', method: 'password', userId: id, email: identity?.email ?? null };
        if (!identity || !identity.passwordHash) {
            await this.signInEvents.record({ ...row, result: 'failed', reason: identity ? 'wrong_auth_method' : 'wrong_password' });
            throw new common_1.UnauthorizedException({ code: 'PASSWORD_CURRENT_WRONG', message: 'Current password is incorrect.' });
        }
        try {
            await (0, current_password_1.assertCurrentPassword)(this.identities, this.passwords, identity, dto.currentPassword);
        }
        catch (err) {
            const locked = err.response?.code === 'AUTH_ACCOUNT_LOCKED';
            await this.signInEvents.record({ ...row, result: 'failed', reason: locked ? 'locked' : 'wrong_password' });
            throw err;
        }
        await this.identities.setPassword(identity.id, await this.passwords.hash(dto.newPassword), 'password_changed_self', currentJti);
        await (0, sign_in_reason_1.recordForPerson)(this.signInEvents, this.identities, identity.id, {
            event: row.event,
            method: row.method,
            email: row.email,
            result: 'success',
        });
    }
};
exports.ProfileService = ProfileService;
exports.ProfileService = ProfileService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        audit_service_1.AuditService,
        password_service_1.PasswordService,
        identity_service_1.IdentityService,
        sign_in_event_service_1.SignInEventService])
], ProfileService);
//# sourceMappingURL=profile.service.js.map