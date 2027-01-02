import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { IdentityService } from '../../../database/identity/identity.service';
import { RedisService } from '../../../common/services/redis.service';
import { MailService } from '../../../common/services/mail.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { SignInEventService } from '../../../common/services/sign-in-event.service';
export type ResetDelivery = 'link' | 'otp';
export interface ResetRequestResult {
    method: ResetDelivery;
    sentTo: string;
    expiresInMin: number;
}
export declare class PasswordResetService {
    private readonly tenantDb;
    private readonly redis;
    private readonly tokens;
    private readonly passwords;
    private readonly mail;
    private readonly identities;
    private readonly signInEvents;
    constructor(tenantDb: TenantDataSourceService, redis: RedisService, tokens: TokenService, passwords: PasswordService, mail: MailService, identities: IdentityService, signInEvents: SignInEventService);
    sendResetLink(userId: string): Promise<ResetRequestResult>;
    sendResetOtp(userId: string): Promise<ResetRequestResult>;
    confirmOtp(userId: string, otp: string, newPassword: string): Promise<void>;
    private recordOwnChange;
    private triesKey;
    private otpKey;
    private hashOtp;
    private requireUser;
    private otpInvalid;
}
