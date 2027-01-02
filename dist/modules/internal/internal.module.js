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
exports.InternalModule = exports.InternalController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const redis_service_1 = require("../../common/services/redis.service");
const bunny_storage_service_1 = require("../../common/services/bunny-storage.service");
const bunny_stream_service_1 = require("../../common/services/bunny-stream.service");
const internal_auth_1 = require("./internal-auth");
const auth_module_1 = require("../auth/auth.module");
const internal_identities_controller_1 = require("./internal-identities.controller");
const internal_reserved_names_controller_1 = require("./internal-reserved-names.controller");
const internal_workspaces_controller_1 = require("./internal-workspaces.controller");
const internal_workspaces_service_1 = require("./internal-workspaces.service");
const workspace_purge_service_1 = require("./workspace-purge.service");
const audit_service_1 = require("../../common/services/audit.service");
const audit_logs_module_1 = require("../audit/audit-logs.module");
let InternalController = class InternalController {
    ping(req) {
        return { ok: true, keyId: req.internalAuth?.keyId };
    }
};
exports.InternalController = InternalController;
__decorate([
    (0, common_1.Get)('ping'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], InternalController.prototype, "ping", null);
exports.InternalController = InternalController = __decorate([
    (0, swagger_1.ApiExcludeController)(),
    (0, common_1.Controller)('internal'),
    (0, common_1.UseGuards)(internal_auth_1.InternalAuthGuard),
    (0, common_1.UseInterceptors)(internal_auth_1.InternalAuditInterceptor)
], InternalController);
let InternalModule = class InternalModule {
};
exports.InternalModule = InternalModule;
exports.InternalModule = InternalModule = __decorate([
    (0, common_1.Module)({
        imports: [auth_module_1.AuthModule, audit_logs_module_1.AuditLogsModule],
        controllers: [InternalController, internal_workspaces_controller_1.InternalWorkspacesController, internal_identities_controller_1.InternalIdentitiesController, internal_reserved_names_controller_1.InternalReservedNamesController],
        providers: [
            redis_service_1.RedisService,
            internal_auth_1.InternalAuthGuard,
            internal_auth_1.InternalAuditService,
            internal_auth_1.InternalAuditInterceptor,
            internal_workspaces_service_1.InternalWorkspacesService,
            workspace_purge_service_1.WorkspacePurgeService,
            bunny_storage_service_1.BunnyStorageService,
            bunny_stream_service_1.BunnyStreamService,
            audit_service_1.AuditService,
        ],
        exports: [internal_auth_1.InternalAuthGuard, internal_auth_1.InternalAuditService, internal_auth_1.InternalAuditInterceptor],
    })
], InternalModule);
//# sourceMappingURL=internal.module.js.map