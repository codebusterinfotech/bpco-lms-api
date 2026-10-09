// src/database/database.module.ts
import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenantDataSourceService } from './tenant-data-source.factory';
import { TenantProvisioningService } from './provisioning/tenant-provisioning.service';
import { IdentityService } from './identity/identity.service';
import { Tenant } from '../entities/public/tenant.entity';

/**
 * Shared data-access providers: the tenant-scoped query helper, tenant
 * provisioning and person-level identities. Global so any feature module can
 * inject them.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Tenant], 'default')],
  providers: [TenantDataSourceService, TenantProvisioningService, IdentityService],
  exports: [TenantDataSourceService, TenantProvisioningService, IdentityService, TypeOrmModule],
})
export class DatabaseModule {}
