"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DatabaseModule = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const tenant_data_source_factory_1 = require("./tenant-data-source.factory");
const tenant_provisioning_service_1 = require("./provisioning/tenant-provisioning.service");
const identity_service_1 = require("./identity/identity.service");
const tenant_entity_1 = require("../entities/public/tenant.entity");
let DatabaseModule = class DatabaseModule {
};
exports.DatabaseModule = DatabaseModule;
exports.DatabaseModule = DatabaseModule = __decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({
        imports: [typeorm_1.TypeOrmModule.forFeature([tenant_entity_1.Tenant], 'default')],
        providers: [tenant_data_source_factory_1.TenantDataSourceService, tenant_provisioning_service_1.TenantProvisioningService, identity_service_1.IdentityService],
        exports: [tenant_data_source_factory_1.TenantDataSourceService, tenant_provisioning_service_1.TenantProvisioningService, identity_service_1.IdentityService, typeorm_1.TypeOrmModule],
    })
], DatabaseModule);
//# sourceMappingURL=database.module.js.map