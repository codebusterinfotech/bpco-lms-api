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
exports.WorkspaceSwitchController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const class_validator_1 = require("class-validator");
const current_user_decorator_1 = require("../../../common/decorators/current-user.decorator");
const workspace_status_1 = require("../../../common/workspace-status");
const single_workspace_1 = require("../../../common/single-workspace");
const jwt_auth_guard_1 = require("../jwt-auth.guard");
const central_auth_service_1 = require("../services/central-auth.service");
const session_service_1 = require("../services/session.service");
class SwitchWorkspaceDto {
    tenantId;
}
__decorate([
    (0, swagger_1.ApiProperty)({ description: 'The workspace to open' }),
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], SwitchWorkspaceDto.prototype, "tenantId", void 0);
let WorkspaceSwitchController = class WorkspaceSwitchController {
    central;
    sessions;
    constructor(central, sessions) {
        this.central = central;
        this.sessions = sessions;
    }
    myWorkspaces(user) {
        return this.central.myWorkspaces(user.sub, user.tenant_id);
    }
    async switchWorkspace(user, dto) {
        const session = await this.sessions.findActiveByJti(user.jti);
        return this.central.switchWorkspace(user.sub, user.tenant_id, dto.tenantId, session?.persistent ?? true, session?.authMethod ?? 'password');
    }
};
exports.WorkspaceSwitchController = WorkspaceSwitchController;
__decorate([
    (0, common_1.Get)('my-workspaces'),
    (0, swagger_1.ApiOperation)({ summary: 'Workspaces the signed-in person can open (current one marked)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], WorkspaceSwitchController.prototype, "myWorkspaces", null);
__decorate([
    (0, common_1.Post)('switch-workspace'),
    (0, common_1.UseGuards)(single_workspace_1.MultiWorkspaceOnlyGuard),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'One-time link into another of your workspaces (no new password)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, SwitchWorkspaceDto]),
    __metadata("design:returntype", Promise)
], WorkspaceSwitchController.prototype, "switchWorkspace", null);
exports.WorkspaceSwitchController = WorkspaceSwitchController = __decorate([
    (0, swagger_1.ApiTags)('auth'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('auth'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, workspace_status_1.AllowWhenPaused)(),
    __metadata("design:paramtypes", [central_auth_service_1.CentralAuthService,
        session_service_1.SessionService])
], WorkspaceSwitchController);
//# sourceMappingURL=workspace-switch.controller.js.map