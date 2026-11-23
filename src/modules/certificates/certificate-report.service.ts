// src/modules/certificates/certificate-report.service.ts
import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { AccessTokenPayload } from '../auth/auth.constants';
import { ScopeService, RequestScope } from '../reports/scope.service';
import { CertificateIssuerService } from './certificate-issuer.service';
import { decryptEmailSafe } from '../../common/crypto/email-crypto';
import { csvCell } from '../../common/csv';
import { AuditService } from '../../common/services/audit.service';

const EXPORT_DIR = join(tmpdir(), 'elevity-exports');

class Params { readonly values: unknown[] = []; add(v: unknown): string { this.values.push(v); return `$${this.values.length}`; } }

/** M6 §4 — certificate-issuance report (5th Reports Hub tile), scope-aware. */
@Injectable()
export class CertificateReportService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly scopeSvc: ScopeService,
    private readonly issuer: CertificateIssuerService,
    private readonly audit: AuditService,
  ) {}

  private scopeSql(scope: RequestScope, p: Params): string {
    if (scope.scope === 'manager_team') return `c.user_id = ANY(${p.add(scope.resolvedUserIds ?? [])}::uuid[])`;
    if (scope.scope === 'instructor_courses') return `c.course_id = ANY(${p.add(scope.resolvedCourseIds ?? [])}::uuid[])`;
    return 'TRUE';
  }

  /** Effective status SQL: revoked > expired > active. */
  private readonly effStatus = `CASE WHEN c.status = 'revoked' THEN 'revoked'
      WHEN c.expires_at IS NOT NULL AND c.expires_at < now() THEN 'expired' ELSE 'active' END`;

  private buildWhere(scope: RequestScope, q: Record<string, unknown>, p: Params): string {
    const where: string[] = [this.scopeSql(scope, p), `c.certificate_id_text IS NOT NULL`];
    if (q.date_from) where.push(`c.issued_at >= ${p.add(q.date_from)}`);
    if (q.date_to) where.push(`c.issued_at <= ${p.add(String(q.date_to) + 'T23:59:59Z')}`);
    if (q.course_id) where.push(`c.course_id = ${p.add(q.course_id)}`);
    if (q.department_id) where.push(`u.department_id = ${p.add(q.department_id)}`);
    if (q.signatory_id) where.push(`c.signatory_id = ${p.add(q.signatory_id)}`);
    if (q.search) { const s = p.add(`%${q.search}%`); where.push(`(u.name ILIKE ${s} OR c.certificate_id_text ILIKE ${s})`); }
    if (q.status) {
      const wanted = String(q.status).split(',').map((s) => s.trim()).filter(Boolean);
      if (wanted.length) {
        const parts = wanted.map((w) => {
          if (w === 'expiring_soon') return `(${this.effStatus} = 'active' AND c.expires_at IS NOT NULL AND c.expires_at <= now() + interval '30 days')`;
          return `${this.effStatus} = ${p.add(w)}`;
        });
        where.push(`(${parts.join(' OR ')})`);
      }
    }
    return where.join(' AND ');
  }

  private sortSql(sort: unknown): string {
    const map: Record<string, string> = {
      'issued_at:desc': 'c.issued_at DESC', 'issued_at:asc': 'c.issued_at ASC',
      'expires_at:asc': 'c.expires_at ASC NULLS LAST', 'learner_name:asc': 'u.name ASC', 'course_title:asc': 'c.course_title_snapshot ASC',
    };
    return map[String(sort ?? '')] ?? 'c.issued_at DESC';
  }

  async list(user: AccessTokenPayload, q: Record<string, unknown>) {
    return this.tenantDb.runInTenant(async (m) => {
      const scope = await this.scopeSvc.resolve(m, user, { allowInstructor: true });
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(200, Math.max(1, Number(q.page_size) || 50));
      const p = new Params();
      const whereSql = this.buildWhere(scope, q, p);
      const from = `FROM certificates c JOIN users u ON u.id = c.user_id`;
      const total = Number((await m.query(`SELECT COUNT(*)::int n ${from} WHERE ${whereSql}`, p.values))[0].n);
      p.add(pageSize); p.add((page - 1) * pageSize);
      const rows = await m.query(
        `SELECT c.id, c.certificate_id_text, c.user_id, u.name learner_name, u.email_enc learner_email_enc,
                d.name department_name, c.course_id, c.course_title_snapshot, c.issued_at, c.expires_at,
                c.status, c.signatory_snapshot, c.reissue_count, c.storage_path, ${this.effStatus} eff_status
         ${from} LEFT JOIN departments d ON d.id = u.department_id
         WHERE ${whereSql} ORDER BY ${this.sortSql(q.sort)} LIMIT $${p.values.length - 1} OFFSET $${p.values.length}`,
        p.values,
      );
      return {
        data: rows.map((r: Record<string, unknown>) => this.rowDto(r)),
        total, page, page_size: pageSize, scope: scope.scope, computed_at: new Date().toISOString(),
      };
    });
  }

  /** All rows (for CSV export) — no pagination, capped by caller. */
  async allRows(user: AccessTokenPayload, q: Record<string, unknown>, cap = 100_000) {
    return this.tenantDb.runInTenant(async (m) => {
      const scope = await this.scopeSvc.resolve(m, user, { allowInstructor: true });
      const p = new Params();
      const whereSql = this.buildWhere(scope, q, p);
      p.add(cap + 1);
      const rows = await m.query(
        `SELECT c.certificate_id_text, u.name learner_name, u.email_enc learner_email_enc, c.course_title_snapshot,
                c.issued_at, c.expires_at, c.signatory_snapshot, c.reissue_count, c.status, ${this.effStatus} eff_status
         FROM certificates c JOIN users u ON u.id = c.user_id
         WHERE ${whereSql} ORDER BY c.issued_at DESC LIMIT $${p.values.length}`,
        p.values,
      );
      const truncated = rows.length > cap;
      return {
        truncated,
        data: (truncated ? rows.slice(0, cap) : rows).map((r: Record<string, unknown>) => ({
          'Certificate ID': r.certificate_id_text,
          'Learner Name': r.learner_name,
          'Learner Email': decryptEmailSafe(r.learner_email_enc as string),
          'Course Title': r.course_title_snapshot,
          'Issued (ISO)': r.issued_at ? new Date(r.issued_at as string).toISOString() : '',
          'Expires (ISO)': r.expires_at ? new Date(r.expires_at as string).toISOString() : '',
          'Status': r.eff_status,
          'Signatory': (r.signatory_snapshot as { full_name?: string })?.full_name ?? '',
          'Reissue Count': r.reissue_count,
          'Verification URL': this.issuer.verificationUrl(r.certificate_id_text as string),
        })),
      };
    });
  }

  /** Async-style CSV export reusing the M5 report_exports pipeline (served by GET /admin/reports/exports/:id). */
  async createExport(user: AccessTokenPayload, filters: Record<string, unknown>) {
    return this.tenantDb.runInTenant(async (m) => {
      const id = randomUUID();
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
      const filename = `certificate-issuance-${stamp}.csv`;
      await m.query(
        `INSERT INTO report_exports (id, report_type, status, filters, filename, requested_by)
         VALUES ($1, 'certificate_issuance', 'pending', $2::jsonb, $3, $4)`,
        [id, JSON.stringify(filters ?? {}), filename, user.sub],
      );
      try {
        const { data, truncated } = await this.allRows(user, filters ?? {});
        const headers = ['Certificate ID', 'Learner Name', 'Learner Email', 'Course Title', 'Issued (ISO)', 'Expires (ISO)', 'Status', 'Signatory', 'Reissue Count', 'Verification URL'];
        const lines = [headers.map(csvCell).join(',')];
        for (const r of data) lines.push(headers.map((h) => csvCell((r as Record<string, unknown>)[h])).join(','));
        const csv = '﻿' + lines.join('\r\n') + '\r\n';
        await fs.mkdir(EXPORT_DIR, { recursive: true });
        const filePath = join(EXPORT_DIR, `${id}.csv`);
        await fs.writeFile(filePath, csv, 'utf8');
        await m.query(
          `UPDATE report_exports SET status='ready', row_count=$2, file_size_bytes=$3, truncated=$4,
             file_path=$5, completed_at=now(), expires_at=now() + interval '7 days' WHERE id=$1`,
          [id, data.length, Buffer.byteLength(csv, 'utf8'), truncated, filePath],
        );
        // OP71: data left the workspace, so it is a "Changes" row (who exported what).
        await this.audit.logWith(m, {
          action: 'export.created',
          category: 'export',
          entityType: 'report_export',
          entityId: id,
          entityLabel: filename,
          details: { report: 'certificate_issuance', rows: data.length, truncated, filters: filters ?? {} },
        });
      } catch (e) {
        await m.query(`UPDATE report_exports SET status='failed', error_code='worker_error', error_message=$2, completed_at=now() WHERE id=$1`,
          [id, (e as Error).message]);
      }
      return { export_id: id, status: 'queued', poll_url: `/admin/reports/exports/${id}` };
    });
  }

  private rowDto(r: Record<string, unknown>) {
    const expSoon = r.eff_status === 'active' && r.expires_at != null && new Date(r.expires_at as string).getTime() <= Date.now() + 30 * 86_400_000;
    return {
      id: r.id, certificate_id_text: r.certificate_id_text,
      learner: { id: r.user_id, full_name: r.learner_name, email: decryptEmailSafe(r.learner_email_enc as string), avatar_url: null },
      department_name: r.department_name ?? null,
      course: { id: r.course_id, title: r.course_title_snapshot },
      issued_at: r.issued_at ? new Date(r.issued_at as string).toISOString() : null,
      expires_at: r.expires_at ? new Date(r.expires_at as string).toISOString() : null,
      expires_soon: expSoon,
      status: r.eff_status,
      signatory_name: (r.signatory_snapshot as { full_name?: string })?.full_name ?? null,
      reissue_count: Number(r.reissue_count ?? 0),
      verification_url: this.issuer.verificationUrl(r.certificate_id_text as string),
      download_available: r.eff_status !== 'revoked' && !!r.storage_path,
    };
  }
}
