// src/modules/workspace/workspace.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../../entities/public/tenant.entity';
import { AuthModule } from '../auth/auth.module';
import { WorkspaceStatusController } from './workspace-status.controller';

/** Workspace status for banners and the paused page (BP-1.7). */
@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([Tenant], 'default')],
  controllers: [WorkspaceStatusController],
})
export class WorkspaceModule {}
