// src/database/database.module.ts
import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenantDataSourceService } from './tenant-data-source.factory';
import { TenantProvisioningService } from './provisioning/tenant-provisioning.service';
import { Tenant } from '../entities/public/tenant.entity';

/**
 * Shared data-access providers: the tenant-scoped query helper and the tenant
 * provisioning service. Global so any feature module can inject them.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Tenant], 'default')],
  providers: [TenantDataSourceService, TenantProvisioningService],
  exports: [TenantDataSourceService, TenantProvisioningService, TypeOrmModule],
})
export class DatabaseModule {}
