// src/modules/auth/auth.module.ts
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../../entities/public/tenant.entity';
import { UserDirectory } from '../../entities/public/user-directory.entity';
import { AuthController } from './controllers/auth.controller';
import { CentralAuthController } from './controllers/central-auth.controller';
import { GoogleAuthController } from './controllers/google-auth.controller';
import { TwoFactorController } from './controllers/two-factor.controller';
import { WorkspaceSwitchController } from './controllers/workspace-switch.controller';
import { AuthService } from './services/auth.service';
import { CentralAuthService } from './services/central-auth.service';
import { GoogleAuthService } from './services/google-auth.service';
import { PasswordService } from './services/password.service';
import { TokenService } from './services/token.service';
import { SessionService } from './services/session.service';
import { TotpService } from './services/totp.service';
import { TwoFactorService } from './services/two-factor.service';
import { TwoFactorCleanupService } from './services/two-factor-cleanup.service';
import { SessionRetentionService } from './services/session-retention.service';
import { CaptchaService } from './services/captcha.service';
import { PasswordResetService } from './services/password-reset.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RedisService } from '../../common/services/redis.service';
import { MailService } from '../../common/services/mail.service';
import { SignInEventService } from '../../common/services/sign-in-event.service';

@Module({
  imports: [
    JwtModule.register({}),
    // public.tenants + public.user_directory repos for central login.
    TypeOrmModule.forFeature([Tenant, UserDirectory], 'default'),
  ],
  controllers: [
    AuthController,
    CentralAuthController,
    GoogleAuthController,
    TwoFactorController,
    WorkspaceSwitchController,
  ],
  providers: [
    AuthService,
    CentralAuthService,
    GoogleAuthService,
    PasswordService,
    TokenService,
    SessionService,
    TotpService,
    TwoFactorService,
    TwoFactorCleanupService,
    SessionRetentionService,
    CaptchaService,
    PasswordResetService,
    JwtAuthGuard,
    RedisService,
    MailService,
    SignInEventService,
  ],
  // Exported so protected modules (e.g. /me, org) can reuse the guard + deps.
  exports: [
    TokenService,
    SessionService,
    JwtAuthGuard,
    AuthService,
    PasswordService,
    TwoFactorService,
    PasswordResetService,
  ],
})
export class AuthModule {}
