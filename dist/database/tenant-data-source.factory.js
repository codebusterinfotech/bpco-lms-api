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
exports.TenantDataSourceService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const typeorm_2 = require("@nestjs/typeorm");
const async_context_1 = require("../common/context/async-context");
let TenantDataSourceService = class TenantDataSourceService {
    dataSource;
    constructor(dataSource) {
        this.dataSource = dataSource;
    }
    async runInTenant(callback) {
        return this.runInSchema((0, async_context_1.getTenantSchemaOrThrow)(), callback);
    }
    async runInSchema(schema, callback) {
        return this.dataSource.transaction(async (manager) => {
            await manager.query(`SET LOCAL search_path TO "${schema}", public`);
            return callback(manager);
        });
    }
    async withRepo(entity, callback) {
        return this.runInTenant(async (manager) => {
            const repo = manager.getRepository(entity);
            return callback(repo);
        });
    }
};
exports.TenantDataSourceService = TenantDataSourceService;
exports.TenantDataSourceService = TenantDataSourceService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_2.InjectDataSource)('default')),
    __metadata("design:paramtypes", [typeorm_1.DataSource])
], TenantDataSourceService);
//# sourceMappingURL=tenant-data-source.factory.js.map