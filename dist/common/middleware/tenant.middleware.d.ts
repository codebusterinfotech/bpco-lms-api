import { NestMiddleware } from '@nestjs/common';
import { Repository } from 'typeorm';
import { Request, Response, NextFunction } from 'express';
import { Tenant } from '../../entities/public/tenant.entity';
export declare class TenantMiddleware implements NestMiddleware {
    private readonly tenantRepo;
    private readonly nonTenantSubdomains;
    private readonly logger;
    private missingSingleLogged;
    constructor(tenantRepo: Repository<Tenant>);
    use(req: Request, res: Response, next: NextFunction): Promise<void>;
    private ourHost;
    private extractSubdomain;
}
