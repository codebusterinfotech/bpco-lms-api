// src/modules/org/org.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditService } from '../../common/services/audit.service';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UsersAdminController } from './users-admin.controller';
import { UsersAdminService } from './users-admin.service';
import { DepartmentsController } from './departments.controller';
import { DepartmentsService } from './departments.service';
import { CohortsController } from './cohorts.controller';
import { CohortsService } from './cohorts.service';
import { InvitesController } from './invites.controller';
import { InvitesService } from './invites.service';
import { ProfileController } from './profile.controller';
import { ProfileService } from './profile.service';

/**
 * Module 2 — User & Org management (users, departments, cohorts, invites,
 * learner self-service). All tenant-subdomain endpoints.
 */
@Module({
  imports: [AuthModule],
  controllers: [
    UsersAdminController,
    DepartmentsController,
    CohortsController,
    InvitesController,
    ProfileController,
  ],
  providers: [
    UsersAdminService,
    DepartmentsService,
    CohortsService,
    InvitesService,
    ProfileService,
    AuditService,
    RolesGuard,
  ],
})
export class OrgModule {}
