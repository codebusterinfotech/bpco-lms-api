// src/common/middleware/tenant.middleware.ts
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
  // Subdomains that are NOT tenant subdomains
  private readonly nonTenantSubdomains = new Set(['','www', 'api', 'admin']);

  constructor(
    @InjectRepository(Tenant, 'default')
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const requestId = (req.headers['x-request-id'] as string) || uuidv4();
    res.setHeader('x-request-id', requestId);

    const subdomain = this.extractSubdomain(req.hostname);
    console.log("subdomainsubdomainsubdomainsubdomainsubdomain");
    console.log(subdomain);
    console.log((!subdomain || this.nonTenantSubdomains.has(subdomain)) ? "true" : "false");
    // Special case: no tenant context (central endpoints)
    if (!subdomain || this.nonTenantSubdomains.has(subdomain)) {
      requestContext.run({ requestId }, () => next());
      return;
    }

    // Resolve tenant from public.tenants
    const tenant = await this.tenantRepo.findOne({
      where: { subdomain },
    });

    if (!tenant || tenant.deletedAt) {
      console.log("TENANT_NOT_FOUNDTENANT_NOT_FOUNDTENANT_NOT_FOUND");
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'No workspace found at this address.',
      });
    }

    // Read-only tenants are allowed for the Tenant Admin paying the bill, but
    // the route handler decides — middleware only attaches status. Final check
    // sits in TenantActiveGuard for non-billing endpoints.
    if (tenant.status === 'deleted') {
      throw new NotFoundException({ code: 'TENANT_DELETED' });
    }

    // Sandbox / demo expiry check
    if (
      tenant.expiresAt &&
      tenant.expiresAt < new Date() &&
      tenant.status === 'active'
    ) {
      // Stale flag — cleanup job hasn't run. Treat as read-only.
      tenant.status = 'read_only';
    }

    requestContext.run(
      {
        requestId,
        tenantId: tenant.id,
        tenantSchema: tenant.schemaName,
        subdomain,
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
