import { CaptchaService } from './captcha.service';
import { AuthMethod } from '../../../entities/tenant/session.entity';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { User } from '../../../entities/tenant/user.entity';
import { Identity } from '../../../entities/public/identity.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { RedisService } from '../../../common/services/redis.service';
import { PasswordService } from './password.service';
import { TotpService } from './totp.service';
import { SessionService } from './session.service';
import { SignInEventService } from '../../../common/services/sign-in-event.service';
import { SignInVia } from '../sign-in-reason';
import { MailService } from '../../../common/services/mail.service';
export interface TwoFactorStatus {
    enabled: boolean;
    enabledAt: string | null;
    pendingSetup: boolean;
    recoveryCodesRemaining: number;
    hasPassword: boolean;
}
export declare class TwoFactorService {
    private readonly tenantDb;
    private readonly redis;
    private readonly totp;
    private readonly passwords;
    private readonly identities;
    private readonly mail;
    private readonly captcha;
    private readonly sessions;
    private readonly signInEvents;
    private readonly logger;
    constructor(tenantDb: TenantDataSourceService, redis: RedisService, totp: TotpService, passwords: PasswordService, identities: IdentityService, mail: MailService, captcha: CaptchaService, sessions: SessionService, signInEvents: SignInEventService);
    status(userId: string): Promise<TwoFactorStatus>;
    setup(userId: string, password: string | undefined, jti: string): Promise<{
        secret: string;
        uri: string;
        qrDataUrl: string;
    }>;
    enable(userId: string, code: string): Promise<{
        recoveryCodes: string[];
    }>;
    disable(userId: string, password: string): Promise<void>;
    regenerateRecoveryCodes(userId: string, password: string): Promise<{
        recoveryCodes: string[];
    }>;
    createChallenge(userId: string, tenantId: string, method: AuthMethod, keepSignedIn?: boolean, joiningByInvite?: boolean, signIn?: SignInVia): Promise<{
        challengeToken: string;
        expiresInSec: number;
    }>;
    verifyChallenge(challengeToken: string, code: string): Promise<{
        user: User;
        method: AuthMethod;
        keepSignedIn: boolean;
        joiningByInvite: boolean;
        signIn: SignInVia;
    }>;
    requestReset(email: string, password: string, ip: string, captchaToken?: string): Promise<{
        message: string;
    }>;
    confirmReset(email: string, code: string): Promise<{
        resetAt: string;
    }>;
    cancelReset(token: string): Promise<{
        cancelled: true;
    }>;
    approvePendingReset(email: string): Promise<Identity>;
    recordResetDone(identityId: string): Promise<void>;
    removeNow(identity: Identity, how: string): Promise<void>;
    notifyAdmins(identity: Identity, build: (workspace: string) => {
        subject: string;
        text: string;
        html?: string;
    }): Promise<void>;
    private resetCandidate;
    private sha;
    private resetCodeInvalid;
    private recordHere;
    private recordPerson;
    private registerFailedAttempt;
    private triesKey;
    private requireIdentity;
    private assertPassword;
    private invalidCode;
    private challengeInvalid;
}
