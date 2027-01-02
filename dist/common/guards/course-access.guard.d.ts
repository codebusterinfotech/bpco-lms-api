import { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TenantDataSourceService } from '../../database/tenant-data-source.factory';
export declare class CourseAccessGuard implements CanActivate {
    private readonly reflector;
    private readonly tenantDb;
    constructor(reflector: Reflector, tenantDb: TenantDataSourceService);
    canActivate(ctx: ExecutionContext): Promise<boolean>;
    private resolveAndAuthorize;
}
