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
exports.InternalWorkspacesController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const workspace_control_service_1 = require("../workspace/workspace-control.service");
const internal_auth_1 = require("./internal-auth");
const internal_workspaces_service_1 = require("./internal-workspaces.service");
const audit_logs_dto_1 = require("../audit/audit-logs.dto");
const audit_logs_service_1 = require("../audit/audit-logs.service");
class AdminDto {
    email;
    name;
    passwordHash;
}
__decorate([
    (0, class_validator_1.IsEmail)(),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], AdminDto.prototype, "email", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], AdminDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.Matches)(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/, { message: 'passwordHash must be a bcrypt hash' }),
    __metadata("design:type", String)
], AdminDto.prototype, "passwordHash", void 0);
class LimitsDto {
    maxUsers;
    storageGb;
    features;
}
__decorate([
    (0, class_validator_1.ValidateIf)((o) => o.maxUsers !== null),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    __metadata("design:type", Object)
], LimitsDto.prototype, "maxUsers", void 0);
__decorate([
    (0, class_validator_1.ValidateIf)((o) => o.storageGb !== null),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    __metadata("design:type", Object)
], LimitsDto.prototype, "storageGb", void 0);
__decorate([
    (0, class_validator_1.IsObject)(),
    __metadata("design:type", Object)
], LimitsDto.prototype, "features", void 0);
class CreateWorkspaceDto {
    orderId;
    name;
    displayName;
    kind;
    admin;
    limits;
    trialEndsAt;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], CreateWorkspaceDto.prototype, "orderId", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], CreateWorkspaceDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], CreateWorkspaceDto.prototype, "displayName", void 0);
__decorate([
    (0, class_validator_1.IsIn)(['trial', 'paid']),
    __metadata("design:type", String)
], CreateWorkspaceDto.prototype, "kind", void 0);
__decorate([
    (0, class_validator_1.IsDefined)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => AdminDto),
    __metadata("design:type", AdminDto)
], CreateWorkspaceDto.prototype, "admin", void 0);
__decorate([
    (0, class_validator_1.IsDefined)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => LimitsDto),
    __metadata("design:type", LimitsDto)
], CreateWorkspaceDto.prototype, "limits", void 0);
__decorate([
    (0, class_validator_1.ValidateIf)((o) => o.kind === 'trial'),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], CreateWorkspaceDto.prototype, "trialEndsAt", void 0);
class SetStatusDto {
    status;
    reason;
    endsAt;
}
__decorate([
    (0, class_validator_1.IsIn)(workspace_control_service_1.SETTABLE_STATUSES),
    __metadata("design:type", String)
], SetStatusDto.prototype, "status", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], SetStatusDto.prototype, "reason", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], SetStatusDto.prototype, "endsAt", void 0);
class SetLimitsDto {
    maxUsers;
    storageGb;
    features;
}
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateIf)((o) => o.maxUsers !== null),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    __metadata("design:type", Object)
], SetLimitsDto.prototype, "maxUsers", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateIf)((o) => o.storageGb !== null),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    __metadata("design:type", Object)
], SetLimitsDto.prototype, "storageGb", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsObject)(),
    __metadata("design:type", Object)
], SetLimitsDto.prototype, "features", void 0);
class LoginTokenDto {
    email;
}
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsEmail)(),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], LoginTokenDto.prototype, "email", void 0);
const by = (req) => `internal:${req.internalAuth?.keyId ?? 'unknown'}`;
let InternalWorkspacesController = class InternalWorkspacesController {
    svc;
    auditLogs;
    constructor(svc, auditLogs) {
        this.svc = svc;
        this.auditLogs = auditLogs;
    }
    nameCheck(name) {
        return this.svc.checkName(name ?? '');
    }
    async create(dto, req, res) {
        const { created, ...out } = await this.svc.create(dto, by(req));
        res.status(created ? 201 : 200);
        return out;
    }
    setStatus(id, dto, req) {
        return this.svc.setStatus(id, dto.status, dto.reason, dto.endsAt, by(req));
    }
    setLimits(id, dto, req) {
        return this.svc.setLimits(id, dto, by(req));
    }
    remove(id, req) {
        return this.svc.remove(id, by(req));
    }
    usage(id) {
        return this.svc.usage(id);
    }
    platformSignIns(query) {
        return this.auditLogs.platformSignIns(query);
    }
    async auditChanges(id, query) {
        return this.auditLogs.changes(await this.svc.schemaOf(id), query, null);
    }
    async auditSignIns(id, query) {
        return this.auditLogs.signIns(await this.svc.schemaOf(id), query, null);
    }
    loginToken(id, dto) {
        return this.svc.loginToken(id, dto.email);
    }
};
exports.InternalWorkspacesController = InternalWorkspacesController;
__decorate([
    (0, common_1.Get)('name-check'),
    __param(0, (0, common_1.Query)('name')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], InternalWorkspacesController.prototype, "nameCheck", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreateWorkspaceDto, Object, Object]),
    __metadata("design:returntype", Promise)
], InternalWorkspacesController.prototype, "create", null);
__decorate([
    (0, common_1.Post)(':id/status'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('id', common_1.ParseUUIDPipe)),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, SetStatusDto, Object]),
    __metadata("design:returntype", void 0)
], InternalWorkspacesController.prototype, "setStatus", null);
__decorate([
    (0, common_1.Post)(':id/limits'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('id', common_1.ParseUUIDPipe)),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, SetLimitsDto, Object]),
    __metadata("design:returntype", void 0)
], InternalWorkspacesController.prototype, "setLimits", null);
__decorate([
    (0, common_1.Delete)(':id'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('id', common_1.ParseUUIDPipe)),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], InternalWorkspacesController.prototype, "remove", null);
__decorate([
    (0, common_1.Get)(':id/usage'),
    __param(0, (0, common_1.Param)('id', common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], InternalWorkspacesController.prototype, "usage", null);
__decorate([
    (0, common_1.Get)('platform-sign-ins'),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [audit_logs_dto_1.SignInEventsQueryDto]),
    __metadata("design:returntype", void 0)
], InternalWorkspacesController.prototype, "platformSignIns", null);
__decorate([
    (0, common_1.Get)(':id/audit-logs'),
    __param(0, (0, common_1.Param)('id', common_1.ParseUUIDPipe)),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, audit_logs_dto_1.AuditLogsQueryDto]),
    __metadata("design:returntype", Promise)
], InternalWorkspacesController.prototype, "auditChanges", null);
__decorate([
    (0, common_1.Get)(':id/sign-ins'),
    __param(0, (0, common_1.Param)('id', common_1.ParseUUIDPipe)),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, audit_logs_dto_1.SignInEventsQueryDto]),
    __metadata("design:returntype", Promise)
], InternalWorkspacesController.prototype, "auditSignIns", null);
__decorate([
    (0, common_1.Post)(':id/login-token'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('id', common_1.ParseUUIDPipe)),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, LoginTokenDto]),
    __metadata("design:returntype", void 0)
], InternalWorkspacesController.prototype, "loginToken", null);
exports.InternalWorkspacesController = InternalWorkspacesController = __decorate([
    (0, swagger_1.ApiExcludeController)(),
    (0, common_1.Controller)('internal/workspaces'),
    (0, common_1.UseGuards)(internal_auth_1.InternalAuthGuard),
    (0, common_1.UseInterceptors)(internal_auth_1.InternalAuditInterceptor),
    __metadata("design:paramtypes", [internal_workspaces_service_1.InternalWorkspacesService,
        audit_logs_service_1.AuditLogsService])
], InternalWorkspacesController);
//# sourceMappingURL=internal-workspaces.controller.js.map