// src/common/middleware/tenant.middleware.ts
import { SYSTEM_NAMES } from '../workspace-names';
import { effectiveStatus } from '../workspace-status';
import {
  Injectable,
  NestMiddleware,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { Tenant } from '../../entities/public/tenant.entity';
import { requestContext } from '../context/async-context';

@Injectable()
export class TenantMiddleware implements NestMiddleware {
  // Addresses that are NOT workspaces: the System group of reserved names
  // (BP-1.9, DEC-14), e.g. app, learn, lmsapi, superadmin.
  private readonly nonTenantSubdomains = new Set(['', ...SYSTEM_NAMES]);

  constructor(
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const requestId = (req.headers['x-request-id'] as string) || uuidv4();
    res.setHeader('x-request-id', requestId);

    const subdomain = this.extractSubdomain(req.hostname);
    // Special case: no tenant context (central endpoints)
    if (!subdomain || this.nonTenantSubdomains.has(subdomain)) {
      // IP and browser here too: sign-ins at app.elevityhub.com are saved with them (OP71).
      requestContext.run({ requestId, ip: req.ip, userAgent: req.headers['user-agent'] }, () => next());
      return;
    }

    // Resolve tenant from public.tenants
    const tenant = await this.tenantRepo.findOne({
      where: { subdomain },
    });

    if (!tenant || tenant.deletedAt) {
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
