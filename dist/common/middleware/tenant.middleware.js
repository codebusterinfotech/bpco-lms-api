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
var TenantMiddleware_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.TenantMiddleware = void 0;
const workspace_names_1 = require("../workspace-names");
const workspace_status_1 = require("../workspace-status");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const uuid_1 = require("uuid");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const tenant_url_1 = require("../tenant-url");
const single_workspace_1 = require("../single-workspace");
const async_context_1 = require("../context/async-context");
let TenantMiddleware = TenantMiddleware_1 = class TenantMiddleware {
    tenantRepo;
    nonTenantSubdomains = new Set(['', ...workspace_names_1.SYSTEM_NAMES]);
    logger = new common_1.Logger(TenantMiddleware_1.name);
    missingSingleLogged = null;
    constructor(tenantRepo) {
        this.tenantRepo = tenantRepo;
    }
    async use(req, res, next) {
        const requestId = req.headers['x-request-id'] || (0, uuid_1.v4)();
        res.setHeader('x-request-id', requestId);
        const single = (0, single_workspace_1.singleWorkspace)();
        if (!single && !this.ourHost(req.hostname)) {
            throw new common_1.NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'No workspace found at this address.' });
        }
        const subdomain = single ?? this.extractSubdomain(req.hostname);
        if (!subdomain || (!single && this.nonTenantSubdomains.has(subdomain))) {
            async_context_1.requestContext.run({ requestId, ip: req.ip, userAgent: req.headers['user-agent'] }, () => next());
            return;
        }
        const tenant = await this.tenantRepo.findOne({
            where: { subdomain },
        });
        if (!tenant || tenant.deletedAt) {
            if (single && this.missingSingleLogged !== single) {
                this.missingSingleLogged = single;
                this.logger.error(`SINGLE_WORKSPACE=${single} but no such workspace exists in this database. Create it once: npm run create-tenant:dev -- ${single} <admin email> <password>`);
            }
            throw new common_1.NotFoundException({
                code: 'TENANT_NOT_FOUND',
                message: 'No workspace found at this address.',
            });
        }
        if (tenant.status === 'deleted') {
            throw new common_1.NotFoundException({ code: 'TENANT_DELETED' });
        }
        const tenantStatus = (0, workspace_status_1.effectiveStatus)(tenant);
        async_context_1.requestContext.run({
            requestId,
            tenantId: tenant.id,
            tenantSchema: tenant.schemaName,
            subdomain,
            tenantStatus,
            tenantAuthMode: tenant.authMode,
            ip: req.ip,
            userAgent: req.headers['user-agent'],
        }, () => next());
    }
    ourHost(hostname) {
        const host = (hostname || '').toLowerCase();
        const base = (0, tenant_url_1.tenantAppDomain)().toLowerCase();
        return host === 'localhost' || host === base || host.endsWith(`.${base}`);
    }
    extractSubdomain(hostname) {
        if (!hostname || hostname === 'localhost')
            return null;
        const parts = hostname.split('.');
        if (parts.length < 3)
            return null;
        const candidate = parts[0].toLowerCase();
        return candidate;
    }
};
exports.TenantMiddleware = TenantMiddleware;
exports.TenantMiddleware = TenantMiddleware = TenantMiddleware_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(tenant_entity_1.Tenant, 'default')),
    __metadata("design:paramtypes", [typeorm_2.Repository])
], TenantMiddleware);
//# sourceMappingURL=tenant.middleware.js.map