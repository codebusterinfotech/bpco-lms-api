import { AuthMethod } from '../../../entities/tenant/session.entity';
import { ForbiddenException } from '@nestjs/common';
import { Request, Response } from 'express';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { SignInEventService } from '../../../common/services/sign-in-event.service';
import { SignInVia } from '../sign-in-reason';
import { Identity } from '../../../entities/public/identity.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { SessionService } from './session.service';
import { RedisService } from '../../../common/services/redis.service';
import { MailService } from '../../../common/services/mail.service';
import { CaptchaService } from './captcha.service';
import { TwoFactorService } from './two-factor.service';
export interface TwoFactorRequired {
    twoFactorRequired: true;
    challengeToken: string;
    expiresInSec: number;
}
export interface LoginSuccess {
    user: AuthUser;
    redirectTo: string;
    twoFactorSetupRequired: boolean;
    passwordChangeRequired: boolean;
}
export type LoginResult = LoginSuccess | TwoFactorRequired;
export interface AuthUser {
    id: string;
    email: string;
    name: string;
    avatarUrl: string | null;
    roles: string[];
    tenantId: string;
    subdomain: string;
}
export declare class AuthService {
    private readonly tenantDb;
    private readonly passwords;
    private readonly tokens;
    private readonly sessions;
    private readonly redis;
    private readonly captcha;
    private readonly twoFactor;
    private readonly mail;
    private readonly identities;
    private readonly signInEvents;
    private readonly logger;
    constructor(tenantDb: TenantDataSourceService, passwords: PasswordService, tokens: TokenService, sessions: SessionService, redis: RedisService, captcha: CaptchaService, twoFactor: TwoFactorService, mail: MailService, identities: IdentityService, signInEvents: SignInEventService);
    login(email: string, password: string, req: Request, res: Response, captchaToken?: string, keepSignedIn?: boolean): Promise<LoginResult>;
    refresh(req: Request, res: Response): Promise<{
        user: AuthUser;
    }>;
    private refreshWithReplacedToken;
    logout(req: Request, res: Response): Promise<void>;
    logoutAll(res: Response): Promise<void>;
    exchange(exchangeToken: string, req: Request, res: Response): Promise<LoginResult>;
    private exchangeVia;
    forgotPassword(email: string): Promise<{
        message: string;
    }>;
    resetPassword(token: string, newPassword: string): Promise<{
        message: string;
    }>;
    issueAuthOrChallengeFor(user: User, req: Request, res: Response, authMethod: AuthMethod, keepSignedIn?: boolean, opts?: {
        joiningByInvite?: boolean;
    }): Promise<LoginSuccess | TwoFactorRequired>;
    issueAuthFor(user: User, req: Request, res: Response, authMethod: AuthMethod, keepSignedIn?: boolean, opts?: {
        joiningByInvite?: boolean;
        signIn?: SignInVia;
    }): Promise<LoginSuccess>;
    needsSecondFactor(identity: Identity, req: Request): Promise<boolean>;
    googleRequiredError(): ForbiddenException;
    private rememberWorkspace;
    private requireTenant;
    private cookie;
    private platformOf;
    private findUserByEmail;
    private rolesOf;
    private issueSessionAndCookies;
    private noteDevice;
    private sessionEndsAt;
    private buildAuthUser;
    private recordFailed;
    private refusing;
    private recordEarlyRefusal;
    private recordTokenReuse;
    private recordResetRequest;
    private recordPasswordReset;
    private assertMembershipUsable;
    private lockedError;
    private disabledError;
}
