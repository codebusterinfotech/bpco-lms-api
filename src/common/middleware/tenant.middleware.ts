// src/common/middleware/tenant.middleware.ts
import { SYSTEM_NAMES } from '../workspace-names';
import { effectiveStatus } from '../workspace-status';
import {
  Injectable,
  Logger,
  NestMiddleware,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { Tenant } from '../../entities/public/tenant.entity';
import { tenantAppDomain } from '../tenant-url';
import { singleWorkspace } from '../single-workspace';
import { requestContext } from '../context/async-context';

@Injectable()
export class TenantMiddleware implements NestMiddleware {
  // Addresses that are NOT workspaces: the System group of reserved names
  // (BP-1.9, DEC-14), e.g. app, learn, lmsapi, superadmin.
  private readonly nonTenantSubdomains = new Set(['', ...SYSTEM_NAMES]);
  private readonly logger = new Logger(TenantMiddleware.name);
  /** SW1: the missing-workspace reason is logged once per name, not on every request. */
  private missingSingleLogged: string | null = null;

  constructor(
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const requestId = (req.headers['x-request-id'] as string) || uuidv4();
    res.setHeader('x-request-id', requestId);

    // SW1: in single-workspace mode every request is in the one workspace, whatever the host
    // (the server setup decides which addresses reach the API). No central addresses there.
    const single = singleWorkspace();
    // SEC93 (L3): only our own addresses (TENANT_APP_DOMAIN and below, or localhost); any other domain is not a workspace.
    if (!single && !this.ourHost(req.hostname)) {
      throw new NotFoundException({ code: 'TENANT_NOT_FOUND', message: 'No workspace found at this address.' });
    }
    const subdomain = single ?? this.extractSubdomain(req.hostname);
    // Special case: no tenant context (central endpoints)
    if (!subdomain || (!single && this.nonTenantSubdomains.has(subdomain))) {
      // IP and browser here too: sign-ins at app.elevityhub.com are saved with them (OP71).
      requestContext.run({ requestId, ip: req.ip, userAgent: req.headers['user-agent'] }, () => next());
      return;
    }

    // Resolve tenant from public.tenants
    const tenant = await this.tenantRepo.findOne({
      where: { subdomain },
    });

    if (!tenant || tenant.deletedAt) {
      if (single && this.missingSingleLogged !== single) {
        this.missingSingleLogged = single;
        this.logger.error(
          `SINGLE_WORKSPACE=${single} but no such workspace exists in this database. Create it once: npm run create-tenant:dev -- ${single} <admin email> <password>`,
        );
      }
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'No workspace found at this address.',
      });
    }

    if (tenant.status === 'deleted') {
      throw new NotFoundException({ code: 'TENANT_DELETED' });
    }

    // The middleware only attaches the status; JwtAuthGuard and the sign-in
    // paths decide what it allows (BP-1.7). Old read_only and an expired
    // sandbox / demo count as paused.
    const tenantStatus = effectiveStatus(tenant);

    requestContext.run(
      {
        requestId,
        tenantId: tenant.id,
        tenantSchema: tenant.schemaName,
        subdomain,
        tenantStatus,
        tenantAuthMode: tenant.authMode,
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      },
      () => next(),
    );
  }

  /** SEC93 (L3): localhost, the base domain itself, or any name ending in `.<TENANT_APP_DOMAIN>`. */
  private ourHost(hostname: string): boolean {
    const host = (hostname || '').toLowerCase();
    const base = tenantAppDomain().toLowerCase();
    return host === 'localhost' || host === base || host.endsWith(`.${base}`);
  }

  private extractSubdomain(hostname: string): string | null {
    // Production: 'acme.elevityhub.com' → 'acme'
    // Localtest:  'acme.localtest.me' → 'acme'   (localtest.me resolves anything to 127.0.0.1)
    // Edge case:  'localhost' → null
    if (!hostname || hostname === 'localhost') return null;

    const parts = hostname.split('.');
    if (parts.length < 3) return null; // 'elevityhub.com' has 2 parts → no subdomain

    const candidate = parts[0].toLowerCase();
    return candidate;
  }
}
