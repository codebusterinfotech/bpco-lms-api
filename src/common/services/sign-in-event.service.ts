// src/common/services/sign-in-event.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { isIP } from 'net';
import { EntityManager } from 'typeorm';
import { requestContext } from '../context/async-context';
import { emailHash, maskEmail } from '../crypto/email-crypto';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
import type {
  SignInEventType,
  SignInFailReason,
  SignInMethod,
  SignInResult,
  SignInSource,
} from '../../entities/tenant/sign-in-event.entity';

export interface SignInEntry {
  event: SignInEventType;
  result: SignInResult;
  reason?: SignInFailReason | null;
  method?: SignInMethod | null;
  source?: SignInSource | null;
  /** The member in this workspace, when known. */
  userId?: string | null;
  /** The address used; saved masked plus its hash, never in full. */
  email?: string | null;
  attemptNo?: number | null;
  sessionId?: string | null;
  details?: Record<string, unknown> | null;
  /** Default: the request's IP and browser. */
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * OP71 (DEC-186): writes the audit log's "Sign-in activity" rows (tenant sign_in_events) and
 * the platform rows for unknown emails at app.elevityhub.com (public.platform_sign_in_events).
 * Fire-and-forget like AuditService: a failed write is logged and never breaks the sign-in.
 */
@Injectable()
export class SignInEventService {
  private readonly logger = new Logger(SignInEventService.name);

  constructor(private readonly tenantDb: TenantDataSourceService) {}

  /** One row in this request's workspace, or in `schema` when given. */
  async record(entry: SignInEntry, schema?: string): Promise<void> {
    try {
      if (schema) await this.tenantDb.runInSchema(schema, (m) => this.insert(m, entry));
      else await this.tenantDb.runInTenant((m) => this.insert(m, entry));
    } catch (err) {
      this.logger.error(`sign-in event write failed: ${(err as Error).message}`);
    }
  }

  /** Inside the caller's transaction (same workspace). */
  async recordWith(manager: EntityManager, entry: SignInEntry): Promise<void> {
    try {
      await this.insert(manager, entry);
    } catch (err) {
      this.logger.error(`sign-in event write failed: ${(err as Error).message}`);
    }
  }

  /**
   * The same event in several workspaces: a known email failing at app.elevityhub.com gets a
   * row in every workspace it belongs to (DEC-186). `userIdBySchema` gives the member in each.
   */
  async recordInEach(entry: SignInEntry, userIdBySchema: Array<{ schema: string; userId: string | null }>): Promise<void> {
    for (const { schema, userId } of userIdBySchema) {
      await this.record({ ...entry, userId }, schema);
    }
  }

  /** Unknown email at app.elevityhub.com: our platform log only (super admin). */
  async recordPlatform(entry: Omit<SignInEntry, 'userId' | 'attemptNo' | 'sessionId'>): Promise<void> {
    try {
      const v = this.values(entry);
      await this.tenantDb.runInSchema('public', (m) =>
        m.query(
          `INSERT INTO public.platform_sign_in_events
             (email_masked, email_hash, event, result, reason, method, source, ip_address, user_agent, details)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [v.emailMasked, v.emailHash, entry.event, entry.result, entry.reason ?? null, entry.method ?? null, entry.source ?? null, v.ip, v.userAgent, v.details],
        ),
      );
    } catch (err) {
      this.logger.error(`platform sign-in event write failed: ${(err as Error).message}`);
    }
  }

  private async insert(m: EntityManager, e: SignInEntry): Promise<void> {
    const v = this.values(e);
    await m.query(
      `INSERT INTO sign_in_events
         (user_id, email_masked, email_hash, event, result, reason, method, source, attempt_no, session_id, ip_address, user_agent, details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        e.userId ?? null,
        v.emailMasked,
        v.emailHash,
        e.event,
        e.result,
        e.reason ?? null,
        e.method ?? null,
        e.source ?? null,
        e.attemptNo ?? null,
        e.sessionId ?? null,
        v.ip,
        v.userAgent,
        v.details,
      ],
    );
  }

  private values(e: Pick<SignInEntry, 'email' | 'ip' | 'userAgent' | 'details'>) {
    const ctx = requestContext.getStore();
    const ip = e.ip ?? ctx?.ip ?? null;
    const email = e.email?.trim().toLowerCase() || null;
    return {
      emailMasked: email ? maskEmail(email) : null,
      emailHash: email ? emailHash(email) : null,
      // The column is INET: a bad value would abort the write, so it is checked here.
      ip: ip && isIP(ip) ? ip : null,
      userAgent: (e.userAgent ?? ctx?.userAgent ?? null)?.slice(0, 500) ?? null,
      details: e.details ? JSON.stringify(e.details) : null,
    };
  }
}
