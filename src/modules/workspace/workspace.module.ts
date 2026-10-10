// src/modules/workspace/workspace.module.ts
import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../../entities/public/tenant.entity';
import { AuthModule } from '../auth/auth.module';
import { WorkspaceStatusController } from './workspace-status.controller';
import { WorkspaceLimitsService } from './workspace-limits.service';
import { WorkspaceControlService } from './workspace-control.service';
import { MailService } from '../../common/services/mail.service';

/**
 * Workspace status for banners and the paused page (BP-1.7) and limits /
 * feature flags (BP-1.8), and the shared status / limits changes (BP-2.2). Global so users, import and uploads can check limits.
 */
@Global()
@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([Tenant], 'default')],
  controllers: [WorkspaceStatusController],
  providers: [WorkspaceLimitsService, WorkspaceControlService, MailService],
  exports: [WorkspaceLimitsService, WorkspaceControlService],
})
export class WorkspaceModule {}
