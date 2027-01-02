"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OrgModule = void 0;
const common_1 = require("@nestjs/common");
const auth_module_1 = require("../auth/auth.module");
const enrolments_module_1 = require("../enrolments/enrolments.module");
const audit_service_1 = require("../../common/services/audit.service");
const sign_in_event_service_1 = require("../../common/services/sign-in-event.service");
const mail_service_1 = require("../../common/services/mail.service");
const roles_guard_1 = require("../../common/guards/roles.guard");
const users_admin_controller_1 = require("./controllers/users-admin.controller");
const users_admin_service_1 = require("./services/users-admin.service");
const users_import_service_1 = require("./services/users-import.service");
const departments_controller_1 = require("./controllers/departments.controller");
const departments_service_1 = require("./services/departments.service");
const designations_controller_1 = require("./controllers/designations.controller");
const designations_service_1 = require("./services/designations.service");
const user_designations_controller_1 = require("./controllers/user-designations.controller");
const user_designations_service_1 = require("./services/user-designations.service");
const cohorts_controller_1 = require("./controllers/cohorts.controller");
const cohorts_service_1 = require("./services/cohorts.service");
const invites_controller_1 = require("./controllers/invites.controller");
const invites_service_1 = require("./services/invites.service");
const profile_controller_1 = require("./controllers/profile.controller");
const profile_service_1 = require("./services/profile.service");
let OrgModule = class OrgModule {
};
exports.OrgModule = OrgModule;
exports.OrgModule = OrgModule = __decorate([
    (0, common_1.Module)({
        imports: [auth_module_1.AuthModule, enrolments_module_1.EnrolmentsModule],
        controllers: [
            users_admin_controller_1.UsersAdminController,
            departments_controller_1.DepartmentsController,
            designations_controller_1.DesignationsController,
            user_designations_controller_1.UserDesignationsController,
            cohorts_controller_1.CohortsController,
            invites_controller_1.InvitesController,
            profile_controller_1.ProfileController,
        ],
        providers: [
            users_admin_service_1.UsersAdminService,
            users_import_service_1.UsersImportService,
            departments_service_1.DepartmentsService,
            designations_service_1.DesignationsService,
            user_designations_service_1.UserDesignationsService,
            cohorts_service_1.CohortsService,
            invites_service_1.InvitesService,
            profile_service_1.ProfileService,
            audit_service_1.AuditService,
            sign_in_event_service_1.SignInEventService,
            mail_service_1.MailService,
            roles_guard_1.RolesGuard,
        ],
        exports: [users_admin_service_1.UsersAdminService],
    })
], OrgModule);
//# sourceMappingURL=org.module.js.map