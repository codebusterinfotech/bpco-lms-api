// src/modules/auth/central-auth.service.ts
import { EntityManager } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { effectiveStatus, workspaceBlock } from '../../../common/workspace-status';
import { MailService } from '../../../common/services/mail.service';
import { sendLockoutNotice } from '../lockout-notice';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../../../entities/public/tenant.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { RedisService } from '../../../common/services/redis.service';
import { CaptchaService } from './captcha.service';
import {
  EXCHANGE_KEY_PREFIX,
  EXCHANGE_TTL_SEC,
  PICKER_KEY_PREFIX,
  PICKER_TTL_SEC,
} from '../auth.constants';

interface ExchangePayload {
  userId: string;
  tenantId: string;
  /** "Keep me signed in" from the central page (BP-1.4); missing = true. */
  keep?: boolean;
}

export interface CentralLoginSingle {
  multiTenant: false;
  exchangeToken: string;
  subdomain: string;
  tenantName: string;
  tenantLogoUrl: string | null;
  /** Workspace status; 'paused' only reaches its admins (BP-1.7). */
  status: string;
}

export interface CentralLoginMulti {
  multiTenant: true;
  pickerToken: string;
  tenants: Array<{
    tenantId: string;
    subdomain: string;
    tenantName: string;
    tenantLogoUrl: string | null;
    primaryColor: string;
    status: string;
  }>;
}

/**
 * Central authentication (served from the root / learn host — no tenant
 * context). Verifies the password ONCE against the person's identity
 * (public.identities, DEC-23), lists the workspaces they can enter, and hands
 * off to the tenant subdomain via a short-lived exchange token (api-spec §7).
 */
@Injectable()
export class CentralAuthService {
  constructor(
    private readonly identities: IdentityService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly redis: RedisService,
    private readonly captcha: CaptchaService,
    private readonly mail: MailService,
    private readonly tenantDb: TenantDataSourceService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  // ---- POST /auth/central-login --------------------------------------------
  async centralLogin(
    email: string,
    password: string,
    ip = '127.0.0.1',
    captchaToken?: string,
    keepSignedIn = true,
  ): Promise<CentralLoginSingle | CentralLoginMulti> {
    const normEmail = email.toLowerCase();
    const generic = new UnauthorizedException({
      code: 'AUTH_INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
    });

    // Same captcha counters as /auth/login, so failures on either surface hold
    // against both.
    await this.captcha.assertPassed(normEmail, ip, captchaToken);

    const identity = await this.identities.findByEmail(normEmail);
    if (!identity || !identity.passwordHash) {
      await this.captcha.recordFailure(normEmail, ip);
      throw generic;
    }
    if (identity.status === 'disabled') {
      throw new ForbiddenException({
        code: 'AUTH_ACCOUNT_DISABLED',
        message: 'This account has been disabled. Contact support.',
      });
    }
    if (this.identities.isLocked(identity)) {
      throw new ForbiddenException({
        code: 'AUTH_ACCOUNT_LOCKED',
        message: 'Your account is locked. Contact your administrator.',
        details: { lockedUntil: identity.lockedUntil!.toISOString(), lockReason: 'failed_logins' },
      });
    }
    if (!(await this.passwords.compare(password, identity.passwordHash))) {
      if (await this.identities.recordFailedPassword(identity.id)) await sendLockoutNotice(this.mail, identity.email);
      await this.captcha.recordFailure(normEmail, ip);
      throw generic;
    }

    // One password check done. Offer only workspaces the person can enter
    // (BP-1.7, DEC-25 rule 4): suspended ones never; paused ones only to their
    // admins, marked "paused" so they can choose a plan (Q1 a).
    const matches: Array<{ tenant: Tenant; userId: string; status: string }> = [];
    let blocked: 'TENANT_PAUSED' | 'TENANT_SUSPENDED' | null = null;
    for (const mem of await this.identities.memberships(identity.id)) {
      if (mem.membershipStatus !== 'active') continue;
      const tenant = await this.tenantRepo.findOne({ where: { id: mem.tenantId } });
      if (!tenant || tenant.deletedAt) continue;
      const status = effectiveStatus(tenant);
      if (status === 'deleted') continue;
      const roles: Array<{ role: string }> = await this.tenantDb.runInSchema(tenant.schemaName, (m: EntityManager) =>
        m.query(`SELECT role FROM user_roles WHERE user_id = $1`, [mem.tenantUserId]),
      );
      const block = workspaceBlock(status, roles.map((r) => r.role));
      if (block) {
        if (block.code === 'TENANT_PAUSED' || !blocked) blocked = block.code;
        continue;
      }
      matches.push({ tenant, userId: mem.tenantUserId, status });
    }

    if (matches.length === 0) {
      await this.captcha.recordFailure(normEmail, ip);
      // The password was right: say why instead of "invalid email or password".
      if (blocked) throw new ForbiddenException(workspaceBlock(blocked === 'TENANT_PAUSED' ? 'paused' : 'suspended', [])!);
      throw generic;
    }

    // Correct password — stop challenging this address/IP.
    await this.captcha.clearFailures(normEmail, ip);

    if (matches.length === 1) {
      const { tenant, userId } = matches[0];
      return {
        multiTenant: false,
        exchangeToken: await this.createExchangeToken({
          userId,
          tenantId: tenant.id,
          keep: keepSignedIn,
        }),
        subdomain: tenant.subdomain,
        tenantName: tenant.name,
        tenantLogoUrl: tenant.logoUrl,
        status: matches[0].status,
      };
    }

    const pickerToken = await this.createPickerToken(
      matches.map((m) => ({ tenantId: m.tenant.id, userId: m.userId, keep: keepSignedIn })),
    );
    return {
      multiTenant: true,
      pickerToken,
      tenants: matches.map((m) => ({
        tenantId: m.tenant.id,
        subdomain: m.tenant.subdomain,
        tenantName: m.tenant.name,
        tenantLogoUrl: m.tenant.logoUrl,
        primaryColor: m.tenant.primaryColor,
        /** 'paused' = only this admin sees it, to choose a plan (BP-1.7). */
        status: m.status,
      })),
    };
  }

  // ---- POST /auth/workspace-picker -----------------------------------------
  async workspacePicker(
    pickerToken: string,
    tenantId: string,
  ): Promise<{ exchangeToken: string; subdomain: string }> {
    const raw = await this.redis.getDel(PICKER_KEY_PREFIX + pickerToken);
    if (!raw) {
      throw new UnauthorizedException({
        code: 'AUTH_PICKER_TOKEN_INVALID',
        message: 'Your workspace selection expired. Please log in again.',
      });
    }
    const candidates = JSON.parse(raw) as ExchangePayload[];
    const chosen = candidates.find((c) => c.tenantId === tenantId);
    if (!chosen) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'That workspace is not available for this sign-in.',
      });
    }

    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Workspace not found.',
      });
    }

    return {
      exchangeToken: await this.createExchangeToken({
        userId: chosen.userId,
        tenantId,
        keep: chosen.keep,
      }),
      subdomain: tenant.subdomain,
    };
  }

  // ---- token helpers (opaque, Redis-backed, single-use) --------------------
  private async createExchangeToken(payload: ExchangePayload): Promise<string> {
    const token = this.tokens.newRefreshToken();
    await this.redis.setEx(
      EXCHANGE_KEY_PREFIX + token,
      JSON.stringify(payload),
      EXCHANGE_TTL_SEC,
    );
    return token;
  }

  private async createPickerToken(
    candidates: ExchangePayload[],
  ): Promise<string> {
    const token = this.tokens.newRefreshToken();
    await this.redis.setEx(
      PICKER_KEY_PREFIX + token,
      JSON.stringify(candidates),
      PICKER_TTL_SEC,
    );
    return token;
  }
}
