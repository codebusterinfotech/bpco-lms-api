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
exports.UsersAdminController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const common_2 = require("@nestjs/common");
const jwt_auth_guard_1 = require("../../auth/jwt-auth.guard");
const roles_guard_1 = require("../../../common/guards/roles.guard");
const roles_decorator_1 = require("../../../common/decorators/roles.decorator");
const current_user_decorator_1 = require("../../../common/decorators/current-user.decorator");
const users_admin_service_1 = require("../services/users-admin.service");
const users_dto_1 = require("../dto/users.dto");
const users_import_dto_1 = require("../dto/users-import.dto");
const users_import_service_1 = require("../services/users-import.service");
const crypto_1 = require("crypto");
const bulk_action_dto_1 = require("../dto/bulk-action.dto");
let UsersAdminController = class UsersAdminController {
    svc;
    importer;
    constructor(svc, importer) {
        this.svc = svc;
        this.importer = importer;
    }
    create(dto) {
        return this.svc.create(dto);
    }
    importUsers(dto) {
        return this.importer.import(dto);
    }
    list(page, pageSize, sort, q, status, role, departmentId, managerId, enrolmentStatus, enrolledInCourseId, progressMin, progressMax, includeColumns) {
        return this.svc.list({
            page: page ? Number(page) : undefined,
            pageSize: pageSize ? Number(pageSize) : undefined,
            sort,
            q,
            status,
            role,
            departmentId,
            managerId,
            enrolmentStatus,
            enrolledInCourseId,
            progressMin: progressMin != null && progressMin !== '' ? Number(progressMin) : undefined,
            progressMax: progressMax != null && progressMax !== '' ? Number(progressMax) : undefined,
            includeColumns: includeColumns ? includeColumns.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
        });
    }
    bulkAction(body, u, key) {
        return this.svc.bulkAction(body, u, key || (0, crypto_1.randomUUID)());
    }
    get(id) {
        return this.svc.getDetail(id);
    }
    update(id, dto) {
        return this.svc.update(id, dto);
    }
    resetPassword(id) {
        return this.svc.triggerPasswordReset(id);
    }
    setPassword(id, dto) {
        return this.svc.setPassword(id, dto);
    }
    disableTwoFactor(id) {
        return this.svc.disableTwoFactor(id);
    }
    resend(id) {
        return this.svc.resendInvite(id);
    }
    deactivate(id) {
        return this.svc.deactivate(id);
    }
    reactivate(id) {
        return this.svc.reactivate(id);
    }
};
exports.UsersAdminController = UsersAdminController;
__decorate([
    (0, common_1.Post)(),
    (0, common_1.HttpCode)(201),
    (0, swagger_1.ApiOperation)({ summary: 'Add a person: invite email, or set a password now (BP-1.3)' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [users_dto_1.CreateUserDto]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "create", null);
__decorate([
    (0, common_1.Post)('import'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Import people from sheet rows; dryRun reports what would happen (BP-1.3)' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [users_import_dto_1.ImportUsersDto]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "importUsers", null);
__decorate([
    (0, common_1.Get)(),
    (0, swagger_1.ApiOperation)({ summary: 'List users (filter, search, paginate)' }),
    __param(0, (0, common_1.Query)('page')),
    __param(1, (0, common_1.Query)('pageSize')),
    __param(2, (0, common_1.Query)('sort')),
    __param(3, (0, common_1.Query)('q')),
    __param(4, (0, common_1.Query)('status')),
    __param(5, (0, common_1.Query)('role')),
    __param(6, (0, common_1.Query)('departmentId')),
    __param(7, (0, common_1.Query)('managerId')),
    __param(8, (0, common_1.Query)('enrolmentStatus')),
    __param(9, (0, common_1.Query)('enrolledInCourseId')),
    __param(10, (0, common_1.Query)('progressMin')),
    __param(11, (0, common_1.Query)('progressMax')),
    __param(12, (0, common_1.Query)('includeColumns')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, String, String, String, String, String, String, String, String, String, String]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "list", null);
__decorate([
    (0, common_1.Post)('bulk-action'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Bulk user action (transfer_department / change_manager / activate / deactivate / enrol)' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __param(2, (0, common_2.Headers)('idempotency-key')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [bulk_action_dto_1.BulkUserActionDto, Object, String]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "bulkAction", null);
__decorate([
    (0, common_1.Get)(':id'),
    (0, swagger_1.ApiOperation)({ summary: 'User detail' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "get", null);
__decorate([
    (0, common_1.Patch)(':id'),
    (0, swagger_1.ApiOperation)({ summary: 'Edit user fields + roles' }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, users_dto_1.UpdateUserDto]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "update", null);
__decorate([
    (0, common_1.Post)(':id/reset-password'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({
        summary: 'Email this user a password-reset link — they choose the new password',
    }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "resetPassword", null);
__decorate([
    (0, common_1.Post)(':id/set-password'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({
        summary: 'Set this person\'s password (only when they are in this workspace alone)',
    }),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, users_dto_1.SetUserPasswordDto]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "setPassword", null);
__decorate([
    (0, common_1.Post)(':id/2fa/disable'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Turn off two-factor for a person who belongs to this workspace only' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "disableTwoFactor", null);
__decorate([
    (0, common_1.Post)(':id/resend-invite'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Re-issue an invite token' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "resend", null);
__decorate([
    (0, common_1.Post)(':id/deactivate'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Soft-delete (deactivate) a user' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "deactivate", null);
__decorate([
    (0, common_1.Post)(':id/reactivate'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Reactivate a deactivated user' }),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], UsersAdminController.prototype, "reactivate", null);
exports.UsersAdminController = UsersAdminController = __decorate([
    (0, swagger_1.ApiTags)('users (admin)'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('users'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    __metadata("design:paramtypes", [users_admin_service_1.UsersAdminService,
        users_import_service_1.UsersImportService])
], UsersAdminController);
//# sourceMappingURL=users-admin.controller.js.map