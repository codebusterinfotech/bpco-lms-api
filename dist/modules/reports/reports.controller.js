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
exports.ReportsController = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const jwt_auth_guard_1 = require("../auth/jwt-auth.guard");
const roles_guard_1 = require("../../common/guards/roles.guard");
const roles_decorator_1 = require("../../common/decorators/roles.decorator");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const reports_service_1 = require("./reports.service");
const report_export_service_1 = require("./report-export.service");
let ReportsController = class ReportsController {
    svc;
    exports;
    constructor(svc, exports) {
        this.svc = svc;
        this.exports = exports;
    }
    compliance(u) {
        return this.svc.complianceSnapshot(u);
    }
    learnerProgress(u, q) {
        return this.svc.learnerProgress(u, q);
    }
    departmentSummary(u, q) {
        return this.svc.departmentSummary(u, q);
    }
    overdueAtRisk(u, q) {
        return this.svc.overdueAtRisk(u, q);
    }
    quizPerformance(u, q) {
        return this.svc.quizPerformance(u, q);
    }
    listExports(u) {
        return this.exports.list(u);
    }
    getExport(u, id) {
        return this.exports.get(u, id);
    }
    downloadExport(u, id) {
        return this.exports.download(u, id);
    }
    async fileExport(u, id, res) {
        const { buffer, filename } = await this.exports.file(u, id);
        res.set({
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="${filename}"`,
            'Content-Length': String(buffer.length),
        });
        res.end(buffer);
    }
    createExport(u, reportType, filters) {
        return this.exports.create(u, reportType, filters ?? {});
    }
};
exports.ReportsController = ReportsController;
__decorate([
    (0, common_1.Get)('compliance-snapshot'),
    (0, swagger_1.ApiOperation)({ summary: 'Reports Hub KPI snapshot' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "compliance", null);
__decorate([
    (0, common_1.Get)('learner-progress'),
    (0, swagger_1.ApiOperation)({ summary: 'Learner progress report' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "learnerProgress", null);
__decorate([
    (0, common_1.Get)('department-summary'),
    (0, swagger_1.ApiOperation)({ summary: 'Department summary report (admin only)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "departmentSummary", null);
__decorate([
    (0, common_1.Get)('overdue-at-risk'),
    (0, swagger_1.ApiOperation)({ summary: 'Overdue and at-risk report' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "overdueAtRisk", null);
__decorate([
    (0, common_1.Get)('quiz-performance'),
    (0, swagger_1.ApiOperation)({ summary: 'Quiz performance report (aggregate/attempts)' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "quizPerformance", null);
__decorate([
    (0, common_1.Get)('exports'),
    (0, swagger_1.ApiOperation)({ summary: 'Caller recent CSV exports' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "listExports", null);
__decorate([
    (0, common_1.Get)('exports/:id'),
    (0, swagger_1.ApiOperation)({ summary: 'Poll a CSV export job' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "getExport", null);
__decorate([
    (0, common_1.Get)('exports/:id/download'),
    (0, swagger_1.ApiOperation)({ summary: 'Get a download URL for a ready export' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "downloadExport", null);
__decorate([
    (0, common_1.Get)('exports/:id/file'),
    (0, swagger_1.ApiOperation)({ summary: 'Stream the generated CSV file' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", Promise)
], ReportsController.prototype, "fileExport", null);
__decorate([
    (0, common_1.Post)(':reportType/exports'),
    (0, swagger_1.ApiOperation)({ summary: 'Enqueue a CSV export for a report' }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)('reportType')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], ReportsController.prototype, "createExport", null);
exports.ReportsController = ReportsController = __decorate([
    (0, swagger_1.ApiTags)('reports'),
    (0, swagger_1.ApiCookieAuth)('elevity_auth'),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)('admin/reports'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('tenant_admin', 'manager', 'instructor'),
    __metadata("design:paramtypes", [reports_service_1.ReportsService,
        report_export_service_1.ReportExportService])
], ReportsController);
//# sourceMappingURL=reports.controller.js.map