// src/modules/superadmin/superadmin.service.ts
import { checkWorkspaceName, NameCheck } from '../../common/workspace-names';
import { SettableStatus, WorkspaceControlService } from '../workspace/workspace-control.service';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import { IdentityService } from '../../database/identity/identity.service';
import { TwoFactorService } from '../auth/services/two-factor.service';

/**
 * Cross-tenant maintenance (M4 §9). Recomputes a quiz's cached analytics from
 * scratch to repair suspected drift. Resolves the target tenant's schema from
 * public.tenants by id, then runs the aggregation inside that schema.
 */
@Injectable()
export class SuperadminService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly identities: IdentityService,
    private readonly twoFactor: TwoFactorService,
    private readonly control: WorkspaceControlService,
  ) {}

  /**
   * Super admin early approval of a pending self-serve 2FA reset (DEC-24 rule
   * 6): completes it now. A reason is required and written to
   * public.platform_audit_logs; the person is emailed.
   */
  async approveTwoFactorReset(email: string, reason: string): Promise<{ approved: true }> {
    const identity = await this.identities.findByEmail(email);
    if (!identity) throw new NotFoundException({ code: 'IDENTITY_NOT_FOUND', message: 'No login with this email.' });
    if (!identity.totpResetAt) {
      throw new ConflictException({ code: 'NO_PENDING_RESET', message: 'This person has no pending two-factor reset.' });
    }
    await this.twoFactor.removeNow(identity, 'approved early by ElevityHub support');
    await this.tenantDb.runInSchema('public', (m) =>
      m.query(
        `INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, details)
         VALUES ('identity.two_factor_reset_approved', 'identity', $1, $2)`,
        [identity.id, JSON.stringify({ reason })],
      ),
    );
    return { approved: true };
  }

  async recomputeQuizStats(tenantId: string, quizId: string) {
    const schema = await this.tenantDb.runInSchema('public', async (m) => {
      const rows = await m.query(`SELECT schema_name FROM public.tenants WHERE id = $1 AND deleted_at IS NULL`, [tenantId]);
      if (!rows.length) throw new NotFoundException({ error: { code: 'not_found', message: 'Tenant not found.' } });
      return rows[0].schema_name as string;
    });

    return this.tenantDb.runInSchema(schema, async (m: EntityManager) => {
      const quiz = (await m.query(`SELECT id FROM quizzes WHERE id = $1`, [quizId]))[0];
      if (!quiz) throw new NotFoundException({ error: { code: 'not_found', message: 'Quiz not found.' } });

      const agg = (await m.query(
        `SELECT COUNT(*)::int AS cnt, AVG(score_percent)::float AS avg_score,
                (COUNT(*) FILTER (WHERE passed))::float / NULLIF(COUNT(*),0) * 100 AS pass_rate
         FROM quiz_attempts WHERE quiz_id = $1 AND status IN ('submitted','timed_out')`,
        [quizId],
      ))[0];

      const missed = (await m.query(
        `SELECT q.id,
                (COUNT(*) FILTER (WHERE aa.is_correct = false))::float / NULLIF(COUNT(aa.id),0) AS rate
         FROM quiz_questions q
         JOIN quiz_attempt_answers aa ON aa.question_id = q.id
         JOIN quiz_attempts a ON a.id = aa.attempt_id AND a.status IN ('submitted','timed_out')
         WHERE q.quiz_id = $1 GROUP BY q.id HAVING COUNT(aa.id) > 0
         ORDER BY rate DESC NULLS LAST LIMIT 1`,
        [quizId],
      ))[0];

      const avg = agg.avg_score != null ? Math.round(agg.avg_score * 100) / 100 : null;
      const passRate = agg.pass_rate != null ? Math.round(agg.pass_rate * 100) / 100 : null;
      const mostMissed = missed?.id ?? null;

      await m.query(
        `UPDATE quizzes SET avg_score_percent = $2, pass_rate_percent = $3, attempt_count = $4,
                cached_most_missed_question_id = $5, cached_stats_last_recomputed_at = now()
         WHERE id = $1`,
        [quizId, avg, passRate, agg.cnt, mostMissed],
      );

      const now = new Date().toISOString();
      return {
        quiz_id: quizId,
        avg_score_percent: avg,
        pass_rate_percent: passRate,
        cached_most_missed_question_id: mostMissed,
        cached_stats_last_recomputed_at: now,
        computed_from_attempt_count: agg.cnt,
      };
    });
  }

  // ---- workspace status (BP-1.7) ------------------------------------------------

  /** Status change (BP-1.7); same code as the internal API (BP-2.2). Audited. */
  setTenantStatus(tenantId: string, status: SettableStatus, reason?: string, endsAt?: string): Promise<{ id: string; status: string }> {
    return this.control.setStatus(tenantId, status, { reason, endsAt, by: 'superadmin' });
  }

  /** Limits and feature flags (BP-1.8); same code as the internal API (BP-2.2). Audited. */
  setTenantLimits(tenantId: string, dto: { maxUsers?: number | null; storageGb?: number | null; features?: Record<string, boolean> }) {
    return this.control.setLimits(tenantId, dto, 'superadmin');
  }

  // ---- workspace names (BP-1.9, DEC-14) -----------------------------------------

  async checkName(name: string): Promise<NameCheck> {
    return this.tenantDb.runInSchema('public', (m) => checkWorkspaceName(m, name));
  }

  async listReservedNames(): Promise<Record<'system' | 'brand' | 'abuse', Array<{ name: string; matchAnywhere: boolean; note: string | null; addedBy: string }>>> {
    const rows: Array<{ name: string; name_group: 'system' | 'brand' | 'abuse'; match_anywhere: boolean; note: string | null; added_by: string }> =
      await this.tenantDb.runInSchema('public', (m) => m.query(`SELECT * FROM public.reserved_names ORDER BY name_group, name`));
    const out = { system: [], brand: [], abuse: [] } as Record<'system' | 'brand' | 'abuse', Array<{ name: string; matchAnywhere: boolean; note: string | null; addedBy: string }>>;
    for (const r of rows) out[r.name_group].push({ name: r.name, matchAnywhere: r.match_anywhere, note: r.note, addedBy: r.added_by });
    return out;
  }

  async addReservedName(dto: { name: string; group: 'brand' | 'abuse'; matchAnywhere?: boolean; note?: string }): Promise<{ name: string; group: string }> {
    const name = dto.name.toLowerCase();
    const anywhere = dto.group === 'abuse' && !!dto.matchAnywhere && name.length >= 4;
    await this.tenantDb.runInSchema('public', async (m) => {
      const [exists] = await m.query(`SELECT 1 FROM public.reserved_names WHERE name = $1`, [name]);
      if (exists) throw new ConflictException({ code: 'RESERVED_NAME_EXISTS', message: 'This name is already reserved.' });
      await m.query(
        `INSERT INTO public.reserved_names (name, name_group, match_anywhere, note, added_by) VALUES ($1, $2, $3, $4, 'superadmin')`,
        [name, dto.group, anywhere, dto.note ?? null],
      );
      await m.query(
        `INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, details)
         VALUES ('reserved_name.added', 'reserved_name', NULL, $1)`,
        [JSON.stringify({ name, group: dto.group, matchAnywhere: anywhere, note: dto.note ?? null })],
      );
    });
    return { name, group: dto.group };
  }

  async removeReservedName(raw: string): Promise<{ removed: string }> {
    const name = raw.toLowerCase();
    await this.tenantDb.runInSchema('public', async (m) => {
      const [row] = await m.query(`SELECT name_group FROM public.reserved_names WHERE name = $1`, [name]);
      if (!row) throw new NotFoundException({ code: 'RESERVED_NAME_NOT_FOUND', message: 'This name is not reserved.' });
      if (row.name_group !== 'abuse') {
        throw new ConflictException({
          code: 'RESERVED_NAME_PROTECTED',
          message: 'System and brand names protect addresses the platform uses and cannot be removed.',
        });
      }
      await m.query(`DELETE FROM public.reserved_names WHERE name = $1`, [name]);
      await m.query(
        `INSERT INTO public.platform_audit_logs (action, entity_type, entity_id, details)
         VALUES ('reserved_name.removed', 'reserved_name', NULL, $1)`,
        [JSON.stringify({ name })],
      );
    });
    return { removed: name };
  }
}
