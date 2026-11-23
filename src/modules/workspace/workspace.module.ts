// src/modules/workspace/workspace.module.ts
import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../../entities/public/tenant.entity';
import { AuthModule } from '../auth/auth.module';
import { WorkspaceStatusController } from './workspace-status.controller';
import { WorkspaceLimitsService } from './workspace-limits.service';
import { WorkspaceControlService } from './workspace-control.service';
import { MailService } from '../../common/services/mail.service';
import { UploadLimitsService } from './upload-limits.service';
import { UploadLimitsController } from './upload-limits.controller';
import { AuditService } from '../../common/services/audit.service';

/**
 * Workspace status for banners and the paused page (BP-1.7) and limits /
 * feature flags (BP-1.8), and the shared status / limits changes (BP-2.2). Global so users, import and uploads can check limits.
 */
@Global()
@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([Tenant], 'default')],
  controllers: [WorkspaceStatusController, UploadLimitsController],
  providers: [WorkspaceLimitsService, WorkspaceControlService, MailService, UploadLimitsService, AuditService],
  exports: [WorkspaceLimitsService, WorkspaceControlService, UploadLimitsService],
})
export class WorkspaceModule {}
