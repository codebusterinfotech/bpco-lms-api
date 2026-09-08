// src/modules/auth/central-auth.service.ts
import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { Tenant } from '../../../entities/public/tenant.entity';
import { UserDirectory } from '../../../entities/public/user-directory.entity';
import { User } from '../../../entities/tenant/user.entity';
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
import { emailHash } from '../../../common/crypto/email-crypto';

interface ExchangePayload {
  userId: string;
  tenantId: string;
}

export interface CentralLoginSingle {
  multiTenant: false;
  exchangeToken: string;
  subdomain: string;
  tenantName: string;
  tenantLogoUrl: string | null;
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
  }>;
}

/**
 * Central authentication (served from elevityhub.com — no tenant context).
 * Resolves an email across tenants via public.user_directory, verifies the
 * password against each candidate's schema, and hands off to the tenant
 * subdomain via a short-lived exchange token (api-spec §7).
 */
@Injectable()
export class CentralAuthService {
  constructor(
    private readonly tenantDb: TenantDataSourceService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly redis: RedisService,
    private readonly captcha: CaptchaService,
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(UserDirectory, 'default')
    private readonly directoryRepo: Repository<UserDirectory>,
  ) {}

  // ---- POST /auth/central-login --------------------------------------------
  async centralLogin(
    email: string,
    password: string,
    ip = '127.0.0.1',
    captchaToken?: string,
  ): Promise<CentralLoginSingle | CentralLoginMulti> {
    const normEmail = email.toLowerCase();
    const generic = new UnauthorizedException({
      code: 'AUTH_INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
    });

    // This endpoint checks the password against every tenant the address exists
    // in, so leaving it uncounted made it a cheaper brute-force target than
    // /auth/login — and a way to sidestep that route's captcha entirely. Same
    // counters, so failures on either surface hold against both.
    await this.captcha.assertPassed(normEmail, ip, captchaToken);

    // Look up by the deterministic HMAC — email_enc is non-deterministic and
    // can never be matched in SQL (common/crypto/email-crypto.ts).
    const entries = await this.directoryRepo.find({
      where: { emailHash: emailHash(normEmail), status: 'active' },
    });
    if (entries.length === 0) {
      await this.captcha.recordFailure(normEmail, ip);
      throw generic;
    }

    // Verify the password against each candidate tenant's user row.
    const matches: Array<{ tenant: Tenant; userId: string }> = [];
    for (const entry of entries) {
      const tenant = await this.tenantRepo.findOne({
        where: { id: entry.tenantId },
      });
      if (!tenant || tenant.deletedAt || tenant.status === 'deleted') continue;

      const user = await this.tenantDb.runInSchema(tenant.schemaName, (m) =>
        m.getRepository(User).findOne({
          where: { id: entry.tenantUserId, deletedAt: IsNull() },
        }),
      );
      if (
        user?.passwordHash &&
        (await this.passwords.compare(password, user.passwordHash))
      ) {
        matches.push({ tenant, userId: user.id });
      }
    }

    if (matches.length === 0) {
      await this.captcha.recordFailure(normEmail, ip);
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
        }),
        subdomain: tenant.subdomain,
        tenantName: tenant.name,
        tenantLogoUrl: tenant.logoUrl,
      };
    }

    const pickerToken = await this.createPickerToken(
      matches.map((m) => ({ tenantId: m.tenant.id, userId: m.userId })),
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
