// src/modules/settings/settings.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RolesGuard } from '../../common/guards/roles.guard';
import { BunnyStorageService } from '../../common/services/bunny-storage.service';
import { TenantSettingsController } from './tenant-settings.controller';
import { TenantSettingsService } from './tenant-settings.service';

/** Tenant master settings surface (tenant_settings singleton). */
@Module({
  imports: [AuthModule],
  controllers: [TenantSettingsController],
  providers: [TenantSettingsService, BunnyStorageService, RolesGuard],
  exports: [TenantSettingsService],
})
export class SettingsModule {}
