// src/database/identity/identity.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { DataSource, EntityManager, IsNull, LessThanOrEqual, Not } from 'typeorm';
import { decryptEmailSafe, emailHash, normalizeEmail } from '../../common/crypto/email-crypto';
import { Identity } from '../../entities/public/identity.entity';
import { IdentityLogin, IdentityLoginProvider } from '../../entities/public/identity-login.entity';
import { IdentityPasswordResetToken } from '../../entities/public/identity-password-reset-token.entity';
import { IdentityTrustedDevice } from '../../entities/public/identity-trusted-device.entity';
import { RevokedReason } from '../../entities/tenant/session.entity';
import {
  LOCK_DURATION_MIN,
  MAX_FAILED_LOGINS,
  RESET_TOKEN_TTL_MIN,
  TWO_FACTOR_ADMIN_ROLES,
} from '../../modules/auth/auth.constants';
import { TenantDataSourceService } from '../tenant-data-source.factory';

/** One workspace a person belongs to (public.user_directory joined with tenants). */
export interface Membership {
  tenantId: string;
  tenantUserId: string;
  membershipStatus: string;
  subdomain: string;
  schemaName: string;
  tenantName: string;
  tenantStatus: string;
  logoUrl: string | null;
  primaryColor: string;
}

/**
 * Person-level login (DEC-23): one identity per email, shared by every
 * workspace. Tenant `users` rows are memberships linked by `identity_id`.
 * Global (DatabaseModule) so auth, org and provisioning can all use it.
 */
@Injectable()
export class IdentityService {
  private readonly logger = new Logger(IdentityService.name);

  constructor(
    @InjectDataSource('default') private readonly ds: DataSource,
    private readonly tenantDb: TenantDataSourceService,
  ) {}

  private repo(m?: EntityManager) {
    return (m ?? this.ds.manager).getRepository(Identity);
  }

  // ---- lookup / creation ----------------------------------------------------

  findByEmail(email: string, m?: EntityManager): Promise<Identity | null> {
    return this.repo(m).findOne({ where: { emailHash: emailHash(normalizeEmail(email)) } });
  }

  findById(id: string, m?: EntityManager): Promise<Identity | null> {
    return this.repo(m).findOne({ where: { id } });
  }

  /** The identity behind a tenant user (membership) id, in the current tenant. */
  async findForTenantUser(tenantUserId: string): Promise<Identity | null> {
    const rows: Array<{ identity_id: string | null }> = await this.tenantDb.runInTenant((m) =>
      m.query(`SELECT identity_id FROM users WHERE id = $1`, [tenantUserId]),
    );
    const id = rows[0]?.identity_id;
    return id ? this.findById(id) : null;
  }

  /**
   * Returns the person's identity, creating it if the email is new. An
   * existing identity is never modified: a given password hash is only used
   * for a brand-new identity (DEC-11 / DEC-23).
   */
  async findOrCreate(
    m: EntityManager,
    email: string,
    passwordHash: string | null = null,
  ): Promise<{ identity: Identity; created: boolean }> {
    const norm = normalizeEmail(email);
    const existing = await this.findByEmail(norm, m);
    if (existing) return { identity: existing, created: false };
    const repo = this.repo(m);
    const identity = await repo.save(
      repo.create({
        email: norm,
        emailHash: emailHash(norm),
        passwordHash,
        passwordChangedAt: passwordHash ? new Date() : null,
      }),
    );
    return { identity, created: true };
  }

  /**
   * Call before an existing login joins another workspace (SEC38). If its password
   * or email was only ever set by a workspace admin, nobody has proved they own the
   * email, so that password and 2FA must not carry over. The owner sets a new
   * password from their invite email or a reset link.
   */
  async clearUnprovenLogin(m: EntityManager, identity: Identity): Promise<Identity> {
    if (!identity.emailUnproven) return identity;
    const patch: Partial<Identity> = {
      passwordHash: null,
      passwordChangedAt: null,
      mustChangePassword: false,
      emailUnproven: false,
      totpSecretEnc: null,
      totpEnabledAt: null,
      totpRecoveryCodes: null,
      totpLastStep: null,
      totpResetRequestedAt: null,
      totpResetAt: null,
      totpResetCancelHash: null,
    };
    await this.repo(m).update(identity.id, patch);
    await m.getRepository(IdentityTrustedDevice).update({ identityId: identity.id, revokedAt: IsNull() }, { revokedAt: new Date() });
    // SEC81: sessions opened with the admin-set password end too, in the same transaction. A kept one
    // could otherwise switch into the workspace the real owner joins or buys next. The reason stays
    // 'password_set_by_admin' (the password those sessions came from), so no new constraint value.
    for (const mem of await this.memberships(identity.id, m)) {
      await m.query(
        `UPDATE "${mem.schemaName}".sessions SET revoked_at = now(), revoked_reason = 'password_set_by_admin'
          WHERE user_id = $1 AND revoked_at IS NULL`,
        [mem.tenantUserId],
      );
    }
    return Object.assign(identity, patch);
  }

  /**
   * Sets a first password inside the caller's transaction. No sessions to revoke: the login is new,
   * or clearUnprovenLogin just ended the sessions of the admin-set password (SEC81).
   */
  async setPasswordInTransaction(m: EntityManager, identityId: string, passwordHash: string): Promise<void> {
    await this.repo(m).update(identityId, { passwordHash, passwordChangedAt: new Date() });
  }

  // ---- status / lockout -----------------------------------------------------

  isLocked(identity: Identity): boolean {
    return !!identity.lockedUntil && identity.lockedUntil > new Date();
  }

  /**
   * Counts a wrong password; locks the person for LOCK_DURATION_MIN after
   * MAX_FAILED_LOGINS. After a lock has ended the count starts again from zero
   * (BP-1.6). Returns true when THIS attempt caused the lock, so the caller
   * sends the "someone tried to sign in" email once per lock.
   */
  async recordFailedPassword(identityId: string): Promise<boolean> {
    // One locked step (SEC57): failures sent at the same moment each count; a read-then-write let
    // parallel guesses count as one. Same rules as before: after an ended lock the count starts again.
    const result: unknown[] = await this.ds.query(
      `WITH old AS (
         SELECT id, locked_until,
                CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_login_count + 1 END AS next
           FROM public.identities WHERE id = $1 FOR UPDATE
       )
       UPDATE public.identities i SET
         failed_login_count = old.next,
         last_failed_login_at = now(),
         locked_until = CASE
           WHEN old.next >= $2 THEN now() + make_interval(mins => $3)
           WHEN old.locked_until IS NOT NULL AND old.locked_until <= now() THEN NULL
           ELSE old.locked_until END
         FROM old WHERE i.id = old.id
       RETURNING old.next AS count, (old.locked_until IS NOT NULL AND old.locked_until > now()) AS was_locked`,
      [identityId, MAX_FAILED_LOGINS, LOCK_DURATION_MIN],
    );
    // `query` on an UPDATE ... RETURNING gives [rows, count] on Postgres.
    const rows = (Array.isArray(result[0]) ? result[0] : result) as Array<{ count: number; was_locked: boolean }>;
    const row = rows[0];
    return !!row && row.count >= MAX_FAILED_LOGINS && !row.was_locked;
  }

  // ---- devices (new-device sign-in email, BP-1.6) ---------------------------

  /** Marks a known browser as seen again. False when this person never used it. */
  async touchDevice(identityId: string, tokenHash: string): Promise<boolean> {
    const rows: unknown[] = await this.ds.query(
      `UPDATE public.identity_devices SET last_seen_at = now()
        WHERE identity_id = $1 AND token_hash = $2 RETURNING id`,
      [identityId, tokenHash],
    );
    return (Array.isArray(rows[0]) ? rows[0] : rows).length > 0;
  }

  async hasDevices(identityId: string): Promise<boolean> {
    const [row] = await this.ds.query(`SELECT 1 FROM public.identity_devices WHERE identity_id = $1 LIMIT 1`, [identityId]);
    return !!row;
  }

  async addDevice(identityId: string, tokenHash: string, userAgent: string | null): Promise<void> {
    await this.ds.query(
      `INSERT INTO public.identity_devices (identity_id, token_hash, user_agent) VALUES ($1, $2, $3)
       ON CONFLICT (identity_id, token_hash) DO UPDATE SET last_seen_at = now()`,
      [identityId, tokenHash, userAgent],
    );
  }

  async clearFailures(identityId: string): Promise<void> {
    await this.repo().update(identityId, { failedLoginCount: 0, lastFailedLoginAt: null });
  }

  async stampLogin(identityId: string): Promise<void> {
    await this.repo().update(identityId, {
      failedLoginCount: 0,
      lastFailedLoginAt: null,
      lastLoginAt: new Date(),
    });
  }

  async update(identityId: string, patch: Partial<Identity>): Promise<void> {
    await this.repo().update(identityId, patch);
  }

  // ---- password ---------------------------------------------------------------

  /**
   * Sets the person's password (valid in every workspace), clears any lockout
   * and the "must change" flag, then revokes their sessions everywhere.
   */
  async setPassword(
    identityId: string,
    passwordHash: string,
    revokeReason: RevokedReason,
    keepJti?: string,
  ): Promise<void> {
    await this.repo().update(identityId, {
      passwordHash,
      passwordChangedAt: new Date(),
      mustChangePassword: false,
      failedLoginCount: 0,
      lastFailedLoginAt: null,
      lockedUntil: null,
    });
    await this.revokeTrustedDevices(identityId);
    await this.revokeAllSessions(identityId, revokeReason, keepJti);
  }

  /**
   * A workspace admin sets this person's password (BP-1.3). Only called for a
   * person in that workspace alone. Signs them out everywhere and drops trusted
   * devices, like any password change; 2FA is not touched.
   */
  async adminSetPassword(identityId: string, passwordHash: string, mustChange: boolean): Promise<void> {
    await this.repo().update(identityId, {
      passwordHash,
      passwordChangedAt: new Date(),
      mustChangePassword: mustChange,
      emailUnproven: true,
      failedLoginCount: 0,
      lastFailedLoginAt: null,
      lockedUntil: null,
    });
    await this.revokeTrustedDevices(identityId);
    await this.revokeAllSessions(identityId, 'password_set_by_admin');
  }

  // ---- memberships ----------------------------------------------------------

  /** Workspaces this person belongs to (deleted tenants excluded). `m`: read inside the caller's transaction. */
  async memberships(identityId: string, m?: EntityManager): Promise<Membership[]> {
    const rows: Array<Record<string, any>> = await (m ?? this.ds.manager).query(
      `SELECT d.tenant_id, d.tenant_user_id, d.status AS membership_status,
              t.subdomain, t.schema_name, t.name AS tenant_name, t.status AS tenant_status,
              t.logo_url, t.primary_color
         FROM public.user_directory d
         JOIN public.tenants t ON t.id = d.tenant_id
        WHERE d.identity_id = $1 AND t.deleted_at IS NULL AND t.status <> 'deleted'
        ORDER BY t.name`,
      [identityId],
    );
    return rows.map((r) => ({
      tenantId: r.tenant_id,
      tenantUserId: r.tenant_user_id,
      membershipStatus: r.membership_status,
      subdomain: r.subdomain,
      schemaName: r.schema_name,
      tenantName: r.tenant_name,
      tenantStatus: r.tenant_status,
      logoUrl: r.logo_url ?? null,
      primaryColor: r.primary_color,
    }));
  }

  /**
   * OP71: where a person-level security event is written: each workspace they belong to, with
   * their member id there (SignInEventService.recordInEach).
   */
  async memberSchemas(identityId: string): Promise<Array<{ schema: string; userId: string; tenantId: string }>> {
    return (await this.memberships(identityId)).map((m) => ({ schema: m.schemaName, userId: m.tenantUserId, tenantId: m.tenantId }));
  }

  /**
   * Revokes every active session of this person in every workspace they belong
   * to, optionally keeping one session (the caller's, by access-token jti).
   */
  async revokeAllSessions(identityId: string, reason: RevokedReason, keepJti?: string): Promise<void> {
    for (const mem of await this.memberships(identityId)) {
      await this.tenantDb.runInSchema(mem.schemaName, (m) =>
        m.query(
          `UPDATE sessions SET revoked_at = now(), revoked_reason = $2
            WHERE user_id = $1 AND revoked_at IS NULL
              AND ($3::text IS NULL OR access_token_jti <> $3::text)`,
          [mem.tenantUserId, reason, keepJti ?? null],
        ),
      );
    }
  }

  // ---- linked sign-in methods (Google now, company SSO later) ---------------

  findLogin(
    provider: IdentityLoginProvider,
    subject: string,
    tenantId: string | null = null,
  ): Promise<IdentityLogin | null> {
    return this.ds.getRepository(IdentityLogin).findOne({
      where: { provider, subject, tenantId: tenantId ?? IsNull() },
    });
  }

  loginsFor(identityId: string, provider: IdentityLoginProvider): Promise<IdentityLogin[]> {
    return this.ds.getRepository(IdentityLogin).find({ where: { identityId, provider } });
  }

  async linkLogin(
    identityId: string,
    provider: IdentityLoginProvider,
    subject: string,
    tenantId: string | null = null,
  ): Promise<void> {
    const repo = this.ds.getRepository(IdentityLogin);
    await repo.save(repo.create({ identityId, provider, subject, tenantId, lastUsedAt: new Date() }));
  }

  async touchLogin(loginId: string): Promise<void> {
    await this.ds.getRepository(IdentityLogin).update(loginId, { lastUsedAt: new Date() });
  }

  // ---- password reset tokens (one reset for every workspace) ----------------

  /** Creates a single-use reset token; returns the raw token for the email link. */
  async createResetToken(identityId: string): Promise<{ rawToken: string; expiresInMin: number }> {
    const rawToken = randomBytes(48).toString('hex');
    const repo = this.ds.getRepository(IdentityPasswordResetToken);
    await repo.save(
      repo.create({
        identityId,
        tokenHash: this.hash(rawToken),
        expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MIN * 60 * 1000),
      }),
    );
    return { rawToken, expiresInMin: RESET_TOKEN_TTL_MIN };
  }

  /** Validates and burns a reset token. Returns the identity id, or null if invalid/expired/used. */
  async consumeResetToken(rawToken: string): Promise<string | null> {
    const repo = this.ds.getRepository(IdentityPasswordResetToken);
    const row = await repo.findOne({ where: { tokenHash: this.hash(rawToken), usedAt: IsNull() } });
    if (!row || row.expiresAt < new Date()) return null;
    // SEC55: a link made before the password was last changed (another link, the emailed code, an
    // admin) is over; checked here so every way of changing the password ends the old links.
    const owner = await this.repo().findOne({ where: { id: row.identityId } });
    if (owner?.passwordChangedAt && row.createdAt <= owner.passwordChangedAt) return null;
    const burned = await repo.update({ id: row.id, usedAt: IsNull() }, { usedAt: new Date() });
    if (!burned.affected) return null;
    // The reset link reached the owner's mailbox: the email is now proved, and any
    // 2FA set before that was not theirs to rely on (SEC38).
    const identity = await this.repo().findOne({ where: { id: row.identityId } });
    if (identity?.emailUnproven) {
      await this.clearTwoFactor(row.identityId);
      await this.repo().update(row.identityId, { emailUnproven: false });
    }
    return row.identityId;
  }

  // ---- two-factor: trusted devices (DEC-24) --------------------------------

  /** Stores a new "trust this device" token; returns the raw token for the cookie. */
  async createTrustedDevice(
    identityId: string,
    tenantId: string,
    userAgent: string | null,
    days: number,
  ): Promise<{ rawToken: string; maxAgeMs: number }> {
    const rawToken = randomBytes(32).toString('hex');
    const maxAgeMs = days * 24 * 60 * 60 * 1000;
    const repo = this.ds.getRepository(IdentityTrustedDevice);
    await repo.save(
      repo.create({
        identityId,
        tenantId,
        tokenHash: this.hash(rawToken),
        userAgent: userAgent ? userAgent.slice(0, 500) : null,
        expiresAt: new Date(Date.now() + maxAgeMs),
      }),
    );
    return { rawToken, maxAgeMs };
  }

  /** True when the cookie token is a live trusted device of THIS person for THIS workspace. */
  async isTrustedDevice(identityId: string, tenantId: string, rawToken: string | undefined): Promise<boolean> {
    if (!rawToken) return false;
    const repo = this.ds.getRepository(IdentityTrustedDevice);
    const row = await repo.findOne({
      where: { tokenHash: this.hash(rawToken), identityId, tenantId, revokedAt: IsNull() },
    });
    if (!row || row.expiresAt < new Date()) return false;
    await repo.update(row.id, { lastUsedAt: new Date() });
    return true;
  }

  async revokeTrustedDevices(identityId: string): Promise<void> {
    await this.ds
      .getRepository(IdentityTrustedDevice)
      .update({ identityId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  /**
   * SEC94: records a right 2FA code as used in one conditional step, and says whether THIS request
   * won. An app code: its time step is saved only if newer than the last one. A backup code: the
   * shorter list is saved only if the list is still the one that was read. A request that loses
   * (the same code sent at the same moment) must be treated as a used code.
   */
  async claimTwoFactorUse(
    identityId: string,
    use: { step: string } | { codesBefore: string[]; codesAfter: string[] },
  ): Promise<boolean> {
    const result: unknown[] =
      'step' in use
        ? await this.ds.query(
            `UPDATE public.identities SET totp_last_step = $2
              WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2::bigint) RETURNING id`,
            [identityId, use.step],
          )
        : await this.ds.query(
            `UPDATE public.identities SET totp_recovery_codes = $2::jsonb
              WHERE id = $1 AND totp_recovery_codes = $3::jsonb RETURNING id`,
            [identityId, JSON.stringify(use.codesAfter), JSON.stringify(use.codesBefore)],
          );
    // `query` on an UPDATE ... RETURNING gives [rows, count] on Postgres.
    const rows = (Array.isArray(result[0]) ? result[0] : result) as unknown[];
    return rows.length > 0;
  }

  // ---- two-factor: clear / self-serve reset (DEC-24) ------------------------

  /** Turns 2FA off for the person (every workspace) and ends any pending reset and device trust. */
  async clearTwoFactor(identityId: string): Promise<void> {
    await this.repo().update(identityId, {
      totpSecretEnc: null,
      totpEnabledAt: null,
      totpRecoveryCodes: null,
      totpLastStep: null,
      totpResetRequestedAt: null,
      totpResetAt: null,
      totpResetCancelHash: null,
    });
    await this.revokeTrustedDevices(identityId);
  }

  /** Schedules the self-serve 2FA reset; returns the raw cancel token for the email. */
  async scheduleTwoFactorReset(
    identityId: string,
    waitHours: number,
  ): Promise<{ cancelToken: string; resetAt: Date }> {
    const cancelToken = randomBytes(32).toString('hex');
    const resetAt = new Date(Date.now() + waitHours * 60 * 60 * 1000);
    await this.repo().update(identityId, {
      totpResetRequestedAt: new Date(),
      totpResetAt: resetAt,
      totpResetCancelHash: this.hash(cancelToken),
    });
    return { cancelToken, resetAt };
  }

  /** Cancels a pending reset by its emailed token. Returns the identity, or null if invalid. */
  async cancelTwoFactorReset(cancelToken: string): Promise<Identity | null> {
    const identity = await this.repo().findOne({
      where: { totpResetCancelHash: this.hash(cancelToken), totpResetAt: Not(IsNull()) },
    });
    if (!identity) return null;
    await this.repo().update(identity.id, {
      totpResetRequestedAt: null,
      totpResetAt: null,
      totpResetCancelHash: null,
    });
    return identity;
  }

  /**
   * Completes a reset whose waiting period has passed. Called at login (so it
   * takes effect immediately) and by the daily clean-up. Returns the current
   * identity row either way.
   */
  async finalizeDueReset(identity: Identity): Promise<Identity> {
    if (!identity.totpResetAt || identity.totpResetAt > new Date()) return identity;
    await this.clearTwoFactor(identity.id);
    this.logger.log(`2FA reset completed for identity ${identity.id}`);
    return (await this.findById(identity.id)) ?? identity;
  }

  /** Daily clean-up: completes every reset that is due. Returns how many. `onDone` runs per person (OP71). */
  async finalizeAllDueResets(onDone?: (identityId: string) => Promise<void>): Promise<number> {
    const due = await this.repo().find({
      where: { totpResetAt: LessThanOrEqual(new Date()) },
      select: { id: true },
    });
    for (const row of due) {
      await this.clearTwoFactor(row.id);
      if (onDone) await onDone(row.id);
    }
    return due.length;
  }

  // ---- sign-in requirements: must change password (BP-1.3) + require 2FA ---

  /**
   * What this member must do before using the app, in one query:
   * - passwordChangeRequired: an admin set their password with "must change"
   *   and this session was not signed in with Google (DEC-21, Q3 b);
   * - twoFactorSetupRequired: see twoFactorSetupRequired().
   */
  async signInRequirements(
    tenantUserId: string,
    roles: string[],
    authMethod: string | null | undefined,
  ): Promise<{ passwordChangeRequired: boolean; twoFactorSetupRequired: boolean }> {
    const rows: Array<{ required: boolean; enabled: Date | null; must_change: boolean | null }> =
      await this.tenantDb.runInTenant((m) =>
        m.query(
          `SELECT (SELECT require_admin_2fa FROM tenant_settings LIMIT 1) AS required,
                  i.totp_enabled_at AS enabled,
                  i.must_change_password AS must_change
             FROM users u
             LEFT JOIN public.identities i ON i.id = u.identity_id
            WHERE u.id = $1`,
          [tenantUserId],
        ),
      );
    const row = rows[0];
    const isAdmin = roles.some((r) => TWO_FACTOR_ADMIN_ROLES.includes(r));
    return {
      // SW17: nor after SSO from the client's app, which uses no password.
      passwordChangeRequired: !!row?.must_change && authMethod !== 'google' && authMethod !== 'sso',
      twoFactorSetupRequired: isAdmin && !!row?.required && !row.enabled,
    };
  }

  // ---- two-factor: "Require 2FA for admins" (DEC-24) ------------------------

  /**
   * True when, in the current workspace, this member has an admin role, the
   * workspace requires 2FA for admins, and the person has not enrolled.
   */
  async twoFactorSetupRequired(tenantUserId: string, roles: string[]): Promise<boolean> {
    if (!roles.some((r) => TWO_FACTOR_ADMIN_ROLES.includes(r))) return false;
    const rows: Array<{ required: boolean; enabled: Date | null }> = await this.tenantDb.runInTenant((m) =>
      m.query(
        `SELECT (SELECT require_admin_2fa FROM tenant_settings LIMIT 1) AS required,
                i.totp_enabled_at AS enabled
           FROM users u
           LEFT JOIN public.identities i ON i.id = u.identity_id
          WHERE u.id = $1`,
        [tenantUserId],
      ),
    );
    const row = rows[0];
    return !!row?.required && !row.enabled;
  }

  /** Emails of active tenant admins in a workspace (for security notices). */
  async workspaceAdminEmails(schemaName: string, excludeIdentityId: string): Promise<string[]> {
    const rows: Array<{ email_enc: string }> = await this.tenantDb.runInSchema(schemaName, (m) =>
      m.query(
        `SELECT DISTINCT i.email_enc
           FROM users u
           JOIN user_roles r ON r.user_id = u.id AND r.role = 'tenant_admin'
           JOIN public.identities i ON i.id = u.identity_id
          WHERE u.status = 'active' AND u.deleted_at IS NULL AND i.id <> $1`,
        [excludeIdentityId],
      ),
    );
    return rows.map((r) => decryptEmailSafe(r.email_enc)).filter(Boolean);
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
