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
exports.UserDesignationsController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../../auth/jwt-auth.guard");
const roles_guard_1 = require("../../../common/guards/roles.guard");
const roles_decorator_1 = require("../../../common/decorators/roles.decorator");
const user_designations_dto_1 = require("../dto/user-designations.dto");
const user_designations_service_1 = require("../services/user-designations.service");
let UserDesignationsController = class UserDesignationsController {
    svc;
    constructor(svc) {
        this.svc = svc;
    }
    overview(query) {
        return this.svc.overview(query);
    }
    places(query) {
        return this.svc.places(query);
    }
    get(id) {
        return this.svc.get(id);
    }
    assign(id, dto) {
        return this.svc.assign(id, dto);
    }
    remove(id, placeId, designationId) {
        return this.svc.remove(id, placeId, designationId);
    }
};
exports.UserDesignationsController = UserDesignationsController;
__decorate([
    (0, common_1.Get)('designation-assignments'),
    (0, swagger_1.ApiOperation)({ summary: 'People with all their designations (search, filter, paginate)' }),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [user_designations_dto_1.ListAssignmentsDto]),
    __metadata("design:returntype", void 0)
], UserDesignationsController.prototype, "overview", null);
__decorate([
    (0, common_1.Get)('places'),
    (0, swagger_1.ApiOperation)({ summary: "Find places of the company's list, 50 at most" }),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [user_designations_dto_1.ListPlacesDto]),
    __metadata("design:returntype", void 0)
], UserDesignationsController.prototype, "places", null);
__decorate([
    (0, common_1.Get)('users/:id/designations'),
    (0, swagger_1.ApiOperation)({ summary: 'The designations of a person, the highest first' }),
    __param(0, (0, common_1.Param)('id', common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], UserDesignationsController.prototype, "get", null);
__decorate([
    (0, common_1.Post)('users/:id/designations'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Give a person a designation in one or more places' }),
    __param(0, (0, common_1.Param)('id', common_1.ParseUUIDPipe)),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, user_designations_dto_1.AssignDesignationDto]),
    __metadata("design:returntype", void 0)
], UserDesignationsController.prototype, "assign", null);
__decorate([
    (0, common_1.Delete)('users/:id/designations/:placeId/:designationId'),
    (0, common_1.HttpCode)(200),
    (0, swagger_1.ApiOperation)({ summary: 'Take a designation in a place away from a person' }),
    __param(0, (0, common_1.Param)('id', common_1.ParseUUIDPipe)),
    __param(1, (0, common_1.Param)('placeId', common_1.ParseIntPipe)),
    __param(2, (0, common_1.Param)('designationId', common_1.ParseIntPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Number, Number]),
    __metadata("design:returntype", void 0)
], UserDesignationsController.prototype, "remove", null);
exports.UserDesignationsController = UserDesignationsController = __decorate([
    (0, swagger_1.ApiTags)('designations'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)(),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('tenant_admin'),
    __metadata("design:paramtypes", [user_designations_service_1.UserDesignationsService])
], UserDesignationsController);
//# sourceMappingURL=user-designations.controller.js.map