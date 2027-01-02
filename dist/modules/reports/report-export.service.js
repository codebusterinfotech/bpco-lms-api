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
exports.ReportExportService = void 0;
exports.cleanExportFilters = cleanExportFilters;
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const fs_1 = require("fs");
const path_1 = require("path");
const os_1 = require("os");
const tenant_data_source_factory_1 = require("../../database/tenant-data-source.factory");
const reports_service_1 = require("./reports.service");
const notification_service_1 = require("../notifications/notification.service");
const csv_1 = require("../../common/csv");
const audit_service_1 = require("../../common/services/audit.service");
const ROW_CAP = 100_000;
const EXPORT_DIR = (0, path_1.join)((0, os_1.tmpdir)(), 'elevity-exports');
const COLUMNS = {
    'learner-progress': ['learner_name', 'designation', 'department_name', 'course_title', 'enrolment_source', 'enrolled_date', 'due_date', 'progress_percent', 'status', 'is_overdue', 'last_activity', 'time_spent_seconds'],
    'department-summary': ['department_name', 'total_learners', 'active_enrolments', 'completed_count', 'completed_percent', 'overdue_count', 'overdue_percent', 'avg_completion_days'],
    'overdue-at-risk': ['learner_name', 'learner_email', 'designation', 'department_name', 'manager_name', 'course_title', 'enrolled_date', 'due_date', 'days_overdue', 'days_until_due', 'progress_percent'],
    'quiz-performance': [],
};
const VALID = ['learner-progress', 'department-summary', 'overdue-at-risk', 'quiz-performance'];
const EXPORT_FILTER_KEYS = [
    'department_id', 'course_id', 'cohort_id', 'manager_id', 'quiz_id', 'status', 'source_type', 'sort', 'view',
    'risk_type', 'result', 'progress_min', 'progress_max', 'date_from', 'date_to', 'include_departments_with_zero_enrolments',
];
const MAX_FILTER_TEXT = 200;
const MAX_FILTER_LIST = 50;
function cleanExportFilters(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return out;
    const plain = (v) => {
        if (typeof v === 'string')
            return v.slice(0, MAX_FILTER_TEXT);
        if (typeof v === 'number' && Number.isFinite(v))
            return v;
        if (typeof v === 'boolean')
            return v;
        return undefined;
    };
    for (const key of EXPORT_FILTER_KEYS) {
        const v = raw[key];
        if (Array.isArray(v)) {
            const list = v.slice(0, MAX_FILTER_LIST).map(plain).filter((x) => x !== undefined);
            if (list.length)
                out[key] = list;
        }
        else {
            const p = plain(v);
            if (p !== undefined)
                out[key] = p;
        }
    }
    return out;
}
let ReportExportService = class ReportExportService {
    tenantDb;
    reports;
    notifications;
    audit;
    constructor(tenantDb, reports, notifications, audit) {
        this.tenantDb = tenantDb;
        this.reports = reports;
        this.notifications = notifications;
        this.audit = audit;
    }
    iso(v) {
        if (v == null)
            return null;
        const d = v instanceof Date ? v : new Date(v);
        return isNaN(d.getTime()) ? null : d.toISOString();
    }
    serialize(row) {
        return {
            id: row.id,
            report_type: row.report_type,
            status: row.status,
            row_count: row.row_count != null ? Number(row.row_count) : null,
            file_size_bytes: row.file_size_bytes != null ? Number(row.file_size_bytes) : null,
            truncated: !!row.truncated,
            filename: row.filename ?? null,
            requested_at: this.iso(row.requested_at),
            completed_at: this.iso(row.completed_at),
            expires_at: this.iso(row.expires_at),
            error_code: row.error_code ?? null,
            error_message: row.error_message ?? null,
        };
    }
    async create(user, reportType, rawFilters) {
        if (!VALID.includes(reportType))
            throw new common_1.BadRequestException({ code: 'invalid_report_type', message: `Unknown report type ${reportType}` });
        const type = reportType;
        const filters = cleanExportFilters(rawFilters);
        return this.tenantDb.runInTenant(async (m) => {
            const stamp = new Date().toISOString().slice(0, 10);
            const filename = `${type}-${stamp}.csv`;
            const id = (0, crypto_1.randomUUID)();
            await m.query(`INSERT INTO report_exports (id, report_type, status, filters, filename, requested_by)
         VALUES ($1, $2, 'pending', $3::jsonb, $4, $5)`, [id, type, JSON.stringify(filters ?? {}), filename, user.sub]);
            try {
                const { csv, rowCount, truncated } = await this.generate(user, type, filters);
                await fs_1.promises.mkdir(EXPORT_DIR, { recursive: true });
                const filePath = (0, path_1.join)(EXPORT_DIR, `${id}.csv`);
                await fs_1.promises.writeFile(filePath, csv, 'utf8');
                const size = Buffer.byteLength(csv, 'utf8');
                await m.query(`UPDATE report_exports SET status='ready', row_count=$2, file_size_bytes=$3, truncated=$4,
             file_path=$5, completed_at=now(), expires_at=now() + interval '7 days'
           WHERE id=$1`, [id, rowCount, size, truncated, filePath]);
                await this.audit.logWith(m, {
                    action: 'export.created',
                    category: 'export',
                    entityType: 'report_export',
                    entityId: id,
                    entityLabel: filename,
                    details: { report: type, rows: rowCount, truncated, filters: filters ?? {} },
                });
                await this.notifications.create(m, {
                    userId: user.sub,
                    eventKey: 'report_export_ready',
                    title: truncated ? 'Export ready (truncated)' : 'Export ready',
                    body: `${filename} · ${rowCount.toLocaleString()} rows${truncated ? ` · row cap ${ROW_CAP.toLocaleString()} hit` : ''}`,
                    icon: 'download',
                    actionUrl: `/reports`,
                    actionLabel: 'Download',
                    metadata: { export_id: id, report_type: type, row_count: rowCount, truncated },
                });
            }
            catch (err) {
                const message = err?.message ?? 'Export generation failed';
                await m.query(`UPDATE report_exports SET status='failed', error_code='worker_error', error_message=$2, completed_at=now()
           WHERE id=$1`, [id, message]);
                await this.notifications.create(m, {
                    userId: user.sub,
                    eventKey: 'report_export_failed',
                    title: 'Export failed',
                    body: `Could not generate ${filename}. Try again or contact support.`,
                    icon: 'alert-triangle',
                    actionUrl: `/reports`,
                    actionLabel: 'Retry',
                    metadata: { export_id: id, report_type: type, error_code: 'worker_error' },
                });
            }
            const row = (await m.query(`SELECT * FROM report_exports WHERE id=$1`, [id]))[0];
            return this.serialize(row);
        });
    }
    async generate(user, type, filters) {
        const q = { ...filters, page: 1, page_size: ROW_CAP + 1, __unbounded: true };
        let res;
        switch (type) {
            case 'learner-progress':
                res = await this.reports.learnerProgress(user, q);
                break;
            case 'department-summary':
                res = await this.reports.departmentSummary(user, q);
                break;
            case 'overdue-at-risk':
                res = await this.reports.overdueAtRisk(user, q);
                break;
            case 'quiz-performance':
                res = await this.reports.quizPerformance(user, q);
                break;
        }
        let rows = res.data;
        const truncated = rows.length > ROW_CAP;
        if (truncated)
            rows = rows.slice(0, ROW_CAP);
        const headers = (COLUMNS[type].length ? COLUMNS[type] : Object.keys(rows[0] ?? {}))
            .filter((h) => rows.length === 0 || h in rows[0]);
        const lines = [headers.map((h) => (0, csv_1.csvCell)(h)).join(',')];
        for (const r of rows)
            lines.push(headers.map((h) => (0, csv_1.csvCell)(r[h])).join(','));
        return { csv: '﻿' + lines.join('\r\n') + '\r\n', rowCount: rows.length, truncated };
    }
    async list(user) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.expireStale(m);
            const rows = await m.query(`SELECT * FROM report_exports WHERE requested_by=$1 ORDER BY requested_at DESC LIMIT 20`, [user.sub]);
            return { data: rows.map((r) => this.serialize(r)) };
        });
    }
    async ownExport(m, user, id) {
        return (await m.query(`SELECT * FROM report_exports WHERE id=$1 AND requested_by=$2`, [id, user.sub]))[0];
    }
    async get(user, id) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.expireStale(m);
            const row = await this.ownExport(m, user, id);
            if (!row)
                throw new common_1.NotFoundException({ code: 'export_not_found', message: 'Export not found' });
            return this.serialize(row);
        });
    }
    async download(user, id) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.expireStale(m);
            const row = await this.ownExport(m, user, id);
            if (!row)
                throw new common_1.NotFoundException({ code: 'export_not_found', message: 'Export not found' });
            if (row.status === 'expired')
                throw new common_1.GoneException({ code: 'export_expired', message: 'This export has expired; regenerate it.', regenerate_url: `/admin/reports/${row.report_type}/exports` });
            if (row.status !== 'ready')
                throw new common_1.BadRequestException({ code: 'export_not_ready', message: 'Export is not ready to download' });
            return { download_url: `/api/v1/admin/reports/exports/${id}/file`, filename: row.filename };
        });
    }
    async file(user, id) {
        return this.tenantDb.runInTenant(async (m) => {
            await this.expireStale(m);
            const row = await this.ownExport(m, user, id);
            if (!row || row.status !== 'ready' || !row.file_path)
                throw new common_1.NotFoundException({ code: 'export_not_found', message: 'Export file not available' });
            try {
                const buffer = await fs_1.promises.readFile(row.file_path);
                return { buffer, filename: row.filename ?? 'export.csv' };
            }
            catch {
                throw new common_1.GoneException({ code: 'export_expired', message: 'Export file no longer available' });
            }
        });
    }
    async expireStale(m) {
        await m.query(`UPDATE report_exports SET status='expired' WHERE status='ready' AND expires_at < now()`);
    }
};
exports.ReportExportService = ReportExportService;
exports.ReportExportService = ReportExportService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [tenant_data_source_factory_1.TenantDataSourceService,
        reports_service_1.ReportsService,
        notification_service_1.NotificationService,
        audit_service_1.AuditService])
], ReportExportService);
//# sourceMappingURL=report-export.service.js.map