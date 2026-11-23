// src/modules/audit/audit-logs.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ScopeService } from '../reports/scope.service';
import { AuditLogsController } from './audit-logs.controller';
import { AuditLogsService } from './audit-logs.service';
import { AuditRetentionService } from './audit-retention.service';

@Module({
  imports: [AuthModule],
  controllers: [AuditLogsController],
  providers: [AuditLogsService, ScopeService, AuditRetentionService],
  // The internal API reads the same tabs for the super admin (OP71).
  exports: [AuditLogsService],
})
export class AuditLogsModule {}
