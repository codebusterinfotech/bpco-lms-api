// src/modules/org/org.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EnrolmentsModule } from '../enrolments/enrolments.module';
import { AuditService } from '../../common/services/audit.service';
import { SignInEventService } from '../../common/services/sign-in-event.service';
import { MailService } from '../../common/services/mail.service';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UsersAdminController } from './controllers/users-admin.controller';
import { UsersAdminService } from './services/users-admin.service';
import { UsersImportService } from './services/users-import.service';
import { DepartmentsController } from './controllers/departments.controller';
import { DepartmentsService } from './services/departments.service';
import { DesignationsController } from './controllers/designations.controller';
import { DesignationsService } from './services/designations.service';
import { UserDesignationsController } from './controllers/user-designations.controller';
import { UserDesignationsService } from './services/user-designations.service';
import { CohortsController } from './controllers/cohorts.controller';
import { CohortsService } from './services/cohorts.service';
import { InvitesController } from './controllers/invites.controller';
import { InvitesService } from './services/invites.service';
import { ProfileController } from './controllers/profile.controller';
import { ProfileService } from './services/profile.service';

/**
 * Module 2 — User & Org management (users, departments, cohorts, invites,
 * learner self-service). All tenant-subdomain endpoints.
 */
@Module({
  imports: [AuthModule, EnrolmentsModule],
  controllers: [
    UsersAdminController,
    DepartmentsController,
    DesignationsController,
    UserDesignationsController,
    CohortsController,
    InvitesController,
    ProfileController,
  ],
  providers: [
    UsersAdminService,
    UsersImportService,
    DepartmentsService,
    DesignationsService,
    UserDesignationsService,
    CohortsService,
    InvitesService,
    ProfileService,
    AuditService,
    SignInEventService,
    MailService,
    RolesGuard,
  ],
  // SW26: the SSO test page makes its test people with the same code as "add person".
  exports: [UsersAdminService],
})
export class OrgModule {}
