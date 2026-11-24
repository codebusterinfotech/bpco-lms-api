// src/modules/reports/report-export.service.ts
import { Injectable, NotFoundException, BadRequestException, GoneException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ReportsService } from './reports.service';
import { NotificationService } from '../notifications/notification.service';
import { csvCell } from '../../common/csv';
import { AuditService } from '../../common/services/audit.service';

type ReportType = 'learner-progress' | 'department-summary' | 'overdue-at-risk' | 'quiz-performance';

/** Hard cap on rows written to a single export file (§5 truncation rule). */
const ROW_CAP = 100_000;
const EXPORT_DIR = join(tmpdir(), 'elevity-exports');

/** Human-friendly column order per report type; falls back to row keys. */
const COLUMNS: Record<ReportType, string[]> = {
  'learner-progress': ['learner_name', 'designation', 'department_name', 'course_title', 'enrolment_source', 'enrolled_date', 'due_date', 'progress_percent', 'status', 'is_overdue', 'last_activity', 'time_spent_seconds'],
  'department-summary': ['department_name', 'total_learners', 'active_enrolments', 'completed_count', 'completed_percent', 'overdue_count', 'overdue_percent', 'avg_completion_days'],
  'overdue-at-risk': ['learner_name', 'learner_email', 'designation', 'department_name', 'manager_name', 'course_title', 'enrolled_date', 'due_date', 'days_overdue', 'days_until_due', 'progress_percent'],
  'quiz-performance': [],
};

const VALID: ReportType[] = ['learner-progress', 'department-summary', 'overdue-at-risk', 'quiz-performance'];

/** The filters the four reports read (reports.service.ts). Anything else in the body is dropped (SEC72). */
const EXPORT_FILTER_KEYS = [
  'department_id', 'course_id', 'cohort_id', 'manager_id', 'quiz_id', 'status', 'source_type', 'sort', 'view',
  'risk_type', 'result', 'progress_min', 'progress_max', 'date_from', 'date_to', 'include_departments_with_zero_enrolments',
];
const MAX_FILTER_TEXT = 200;
const MAX_FILTER_LIST = 50;

/** SEC72: known keys only; strings, numbers, booleans or short lists of them; long text cut. */
export function cleanExportFilters(raw: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const plain = (v: unknown): string | number | boolean | undefined => {
    if (typeof v === 'string') return v.slice(0, MAX_FILTER_TEXT);
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'boolean') return v;
    return undefined;
  };
  for (const key of EXPORT_FILTER_KEYS) {
    const v = (raw as Record<string, unknown>)[key];
    if (Array.isArray(v)) {
      const list = v.slice(0, MAX_FILTER_LIST).map(plain).filter((x) => x !== undefined);
      if (list.length) out[key] = list;
    } else {
      const p = plain(v);
      if (p !== undefined) out[key] = p;
    }
  }
  return out;
}

@Injectable()
export class ReportExportService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly reports: ReportsService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  private iso(v: unknown): string | null {
    if (v == null) return null;
    const d = v instanceof Date ? v : new Date(v as string);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }

  private serialize(row: Record<string, unknown>): { id: string; report_type: string; status: string; row_count: number | null; file_size_bytes: number | null; truncated: boolean; requested_at: string | null; completed_at: string | null; expires_at: string | null; filename: string | null; error_code: string | null; error_message: string | null } {
    return {
      id: row.id as string,
      report_type: row.report_type as string,
      status: row.status as string,
      row_count: row.row_count != null ? Number(row.row_count) : null,
      file_size_bytes: row.file_size_bytes != null ? Number(row.file_size_bytes) : null,
      truncated: !!row.truncated,
      filename: (row.filename as string) ?? null,
      requested_at: this.iso(row.requested_at),
      completed_at: this.iso(row.completed_at),
      expires_at: this.iso(row.expires_at),
      error_code: (row.error_code as string) ?? null,
      error_message: (row.error_message as string) ?? null,
    };
  }

  /** Enqueue + synchronously generate a CSV export. Returns the export record. */
  async create(user: AccessTokenPayload, reportType: string, rawFilters: Record<string, unknown>) {
    if (!VALID.includes(reportType as ReportType)) throw new BadRequestException({ code: 'invalid_report_type', message: `Unknown report type ${reportType}` });
    const type = reportType as ReportType;
    const filters = cleanExportFilters(rawFilters); // SEC72: only known filters reach the export row, the CSV and the audit log

    return this.tenantDb.runInTenant(async (m) => {
      const stamp = new Date().toISOString().slice(0, 10);
      const filename = `${type}-${stamp}.csv`;
      const id = randomUUID();
      await m.query(
        `INSERT INTO report_exports (id, report_type, status, filters, filename, requested_by)
         VALUES ($1, $2, 'pending', $3::jsonb, $4, $5)`,
        [id, type, JSON.stringify(filters ?? {}), filename, user.sub],
      );

      try {
        const { csv, rowCount, truncated } = await this.generate(user, type, filters);
        await fs.mkdir(EXPORT_DIR, { recursive: true });
        const filePath = join(EXPORT_DIR, `${id}.csv`);
        await fs.writeFile(filePath, csv, 'utf8');
        const size = Buffer.byteLength(csv, 'utf8');
        await m.query(
          `UPDATE report_exports SET status='ready', row_count=$2, file_size_bytes=$3, truncated=$4,
             file_path=$5, completed_at=now(), expires_at=now() + interval '7 days'
           WHERE id=$1`,
          [id, rowCount, size, truncated, filePath],
        );
        // OP71: data left the workspace, so it is a "Changes" row (who exported what).
        await this.audit.logWith(m, {
          action: 'export.created',
          category: 'export',
          entityType: 'report_export',
          entityId: id,
          entityLabel: filename,
          details: { report: type, rows: rowCount, truncated, filters: filters ?? {} },
        });
        // §8: emit a report_export_ready event (topbar bell + SSE stream).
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
      } catch (err) {
        const message = (err as Error)?.message ?? 'Export generation failed';
        await m.query(
          `UPDATE report_exports SET status='failed', error_code='worker_error', error_message=$2, completed_at=now()
           WHERE id=$1`,
          [id, message],
        );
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

  /** Run the underlying report query (up to ROW_CAP+1 to detect truncation) and build CSV text. */
  private async generate(user: AccessTokenPayload, type: ReportType, filters: Record<string, unknown>): Promise<{ csv: string; rowCount: number; truncated: boolean }> {
    const q: Record<string, unknown> = { ...filters, page: 1, page_size: ROW_CAP + 1, __unbounded: true };
    let res: { data: unknown[] };
    switch (type) {
      case 'learner-progress': res = await this.reports.learnerProgress(user, q); break;
      case 'department-summary': res = await this.reports.departmentSummary(user, q); break;
      case 'overdue-at-risk': res = await this.reports.overdueAtRisk(user, q); break;
      case 'quiz-performance': res = await this.reports.quizPerformance(user, q); break;
    }
    let rows = res.data as Record<string, unknown>[];
    const truncated = rows.length > ROW_CAP;
    if (truncated) rows = rows.slice(0, ROW_CAP);

    const headers = (COLUMNS[type].length ? COLUMNS[type] : Object.keys(rows[0] ?? {}))
      .filter((h) => rows.length === 0 || h in rows[0]);
    const lines = [headers.map((h) => csvCell(h)).join(',')];
    for (const r of rows) lines.push(headers.map((h) => csvCell(r[h])).join(','));
    return { csv: '﻿' + lines.join('\r\n') + '\r\n', rowCount: rows.length, truncated };
  }

  /** Caller's recent exports for the Reports Hub panel. */
  async list(user: AccessTokenPayload) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.expireStale(m);
      const rows = await m.query(
        `SELECT * FROM report_exports WHERE requested_by=$1 ORDER BY requested_at DESC LIMIT 20`,
        [user.sub],
      );
      return { data: rows.map((r: Record<string, unknown>) => this.serialize(r)) };
    });
  }

  /**
   * One export, only for the person who asked for it (SEC42): it holds other people's
   * data, scoped to what the requester may see, so nobody else may open it. Anyone
   * else gets the same "not found" as a missing export.
   */
  private async ownExport(m: EntityManager, user: AccessTokenPayload, id: string): Promise<Record<string, unknown> | undefined> {
    return (await m.query(`SELECT * FROM report_exports WHERE id=$1 AND requested_by=$2`, [id, user.sub]))[0];
  }

  async get(user: AccessTokenPayload, id: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.expireStale(m);
      const row = await this.ownExport(m, user, id);
      if (!row) throw new NotFoundException({ code: 'export_not_found', message: 'Export not found' });
      return this.serialize(row);
    });
  }

  /** Returns a relative API download URL for a ready export. */
  async download(user: AccessTokenPayload, id: string) {
    return this.tenantDb.runInTenant(async (m) => {
      await this.expireStale(m);
      const row = await this.ownExport(m, user, id);
      if (!row) throw new NotFoundException({ code: 'export_not_found', message: 'Export not found' });
      if (row.status === 'expired') throw new GoneException({ code: 'export_expired', message: 'This export has expired; regenerate it.', regenerate_url: `/admin/reports/${row.report_type}/exports` });
      if (row.status !== 'ready') throw new BadRequestException({ code: 'export_not_ready', message: 'Export is not ready to download' });
      return { download_url: `/api/v1/admin/reports/exports/${id}/file`, filename: row.filename };
    });
  }

  /** Reads the stored CSV file for streaming. */
  async file(user: AccessTokenPayload, id: string): Promise<{ buffer: Buffer; filename: string }> {
    return this.tenantDb.runInTenant(async (m) => {
      await this.expireStale(m); // an expired file is never served, even if the cleanup has not run yet
      const row = await this.ownExport(m, user, id);
      if (!row || row.status !== 'ready' || !row.file_path) throw new NotFoundException({ code: 'export_not_found', message: 'Export file not available' });
      try {
        const buffer = await fs.readFile(row.file_path as string);
        return { buffer, filename: (row.filename as string) ?? 'export.csv' };
      } catch {
        throw new GoneException({ code: 'export_expired', message: 'Export file no longer available' });
      }
    });
  }

  /** Flip past-expiry ready rows to expired so the UI reflects it. */
  private async expireStale(m: EntityManager): Promise<void> {
    await m.query(`UPDATE report_exports SET status='expired' WHERE status='ready' AND expires_at < now()`);
  }
}
