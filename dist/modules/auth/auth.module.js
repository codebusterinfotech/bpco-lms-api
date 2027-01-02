"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthModule = void 0;
const common_1 = require("@nestjs/common");
const jwt_1 = require("@nestjs/jwt");
const typeorm_1 = require("@nestjs/typeorm");
const tenant_entity_1 = require("../../entities/public/tenant.entity");
const user_directory_entity_1 = require("../../entities/public/user-directory.entity");
const auth_controller_1 = require("./controllers/auth.controller");
const central_auth_controller_1 = require("./controllers/central-auth.controller");
const google_auth_controller_1 = require("./controllers/google-auth.controller");
const two_factor_controller_1 = require("./controllers/two-factor.controller");
const workspace_switch_controller_1 = require("./controllers/workspace-switch.controller");
const auth_service_1 = require("./services/auth.service");
const central_auth_service_1 = require("./services/central-auth.service");
const google_auth_service_1 = require("./services/google-auth.service");
const password_service_1 = require("./services/password.service");
const token_service_1 = require("./services/token.service");
const session_service_1 = require("./services/session.service");
const totp_service_1 = require("./services/totp.service");
const two_factor_service_1 = require("./services/two-factor.service");
const two_factor_cleanup_service_1 = require("./services/two-factor-cleanup.service");
const session_retention_service_1 = require("./services/session-retention.service");
const captcha_service_1 = require("./services/captcha.service");
const password_reset_service_1 = require("./services/password-reset.service");
const jwt_auth_guard_1 = require("./jwt-auth.guard");
const redis_service_1 = require("../../common/services/redis.service");
const mail_service_1 = require("../../common/services/mail.service");
const sign_in_event_service_1 = require("../../common/services/sign-in-event.service");
let AuthModule = class AuthModule {
};
exports.AuthModule = AuthModule;
exports.AuthModule = AuthModule = __decorate([
    (0, common_1.Module)({
        imports: [
            jwt_1.JwtModule.register({}),
            typeorm_1.TypeOrmModule.forFeature([tenant_entity_1.Tenant, user_directory_entity_1.UserDirectory], 'default'),
        ],
        controllers: [
            auth_controller_1.AuthController,
            central_auth_controller_1.CentralAuthController,
            google_auth_controller_1.GoogleAuthController,
            two_factor_controller_1.TwoFactorController,
            workspace_switch_controller_1.WorkspaceSwitchController,
        ],
        providers: [
            auth_service_1.AuthService,
            central_auth_service_1.CentralAuthService,
            google_auth_service_1.GoogleAuthService,
            password_service_1.PasswordService,
            token_service_1.TokenService,
            session_service_1.SessionService,
            totp_service_1.TotpService,
            two_factor_service_1.TwoFactorService,
            two_factor_cleanup_service_1.TwoFactorCleanupService,
            session_retention_service_1.SessionRetentionService,
            captcha_service_1.CaptchaService,
            password_reset_service_1.PasswordResetService,
            jwt_auth_guard_1.JwtAuthGuard,
            redis_service_1.RedisService,
            mail_service_1.MailService,
            sign_in_event_service_1.SignInEventService,
        ],
        exports: [
            token_service_1.TokenService,
            session_service_1.SessionService,
            jwt_auth_guard_1.JwtAuthGuard,
            auth_service_1.AuthService,
            password_service_1.PasswordService,
            two_factor_service_1.TwoFactorService,
            password_reset_service_1.PasswordResetService,
        ],
    })
], AuthModule);
//# sourceMappingURL=auth.module.js.map