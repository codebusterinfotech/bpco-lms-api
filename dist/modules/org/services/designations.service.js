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
exports.DesignationsService = void 0;
const common_1 = require("@nestjs/common");
const tenant_data_source_factory_1 = require("../../../database/tenant-data-source.factory");
const designation_entity_1 = require("../../../entities/tenant/designation.entity");
let DesignationsService = class DesignationsService {
    tenantDb;
    constructor(tenantDb) {
        this.tenantDb = tenantDb;
    }
    async list() {
        return this.tenantDb.runInTenant(async (m) => {
            const rows = await m
                .getRepository(designation_entity_1.Designation)
                .createQueryBuilder('d')
                .orderBy('d.hierarchy', 'ASC')
                .addOrderBy('d.id', 'ASC')
                .getMany();
            return {
                items: rows.map((d) => ({
                    id: d.id,
                    name: d.name,
                    g_shortcode: d.gShortcode,
                    dg_name: d.dgName,
                    hierarchy: Number(d.hierarchy),
                })),
            };
        });
    }
};
exports.DesignationsService = DesignationsService;
exports.DesignationsService = DesignationsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService])
], DesignationsService);
//# sourceMappingURL=designations.service.js.map