import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { MailService } from '../../../common/services/mail.service';
import { Repository } from 'typeorm';
import { Tenant } from '../../../entities/public/tenant.entity';
import { IdentityService } from '../../../database/identity/identity.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { RedisService } from '../../../common/services/redis.service';
import { CaptchaService } from './captcha.service';
import { SignInEventService } from '../../../common/services/sign-in-event.service';
export interface ExchangePayload {
    userId: string;
    tenantId: string;
    keep?: boolean;
    method?: 'password' | 'google' | 'sso';
    via?: 'central' | 'workspace' | 'portal' | 'switch' | 'sso';
}
export interface CentralLoginSingle {
    multiTenant: false;
    exchangeToken: string;
    subdomain: string;
    tenantName: string;
    tenantLogoUrl: string | null;
    status: string;
}
export interface CentralLoginMulti {
    multiTenant: true;
    pickerToken: string;
    tenants: Array<{
        tenantId: string;
        subdomain: string;
        tenantName: string;
        tenantLogoUrl: string | null;
        primaryColor: string;
        status: string;
    }>;
}
export declare class CentralAuthService {
    private readonly identities;
    private readonly passwords;
    private readonly tokens;
    private readonly redis;
    private readonly captcha;
    private readonly mail;
    private readonly tenantDb;
    private readonly tenantRepo;
    private readonly signInEvents;
    constructor(identities: IdentityService, passwords: PasswordService, tokens: TokenService, redis: RedisService, captcha: CaptchaService, mail: MailService, tenantDb: TenantDataSourceService, tenantRepo: Repository<Tenant>, signInEvents: SignInEventService);
    centralLogin(email: string, password: string, ip?: string, captchaToken?: string, keepSignedIn?: boolean): Promise<CentralLoginSingle | CentralLoginMulti>;
    openWorkspaces(identityId: string): Promise<{
        matches: Array<{
            tenant: Tenant;
            userId: string;
            status: string;
        }>;
        blocked: 'TENANT_PAUSED' | 'TENANT_SUSPENDED' | null;
    }>;
    enterAfterGoogle(identity: {
        id: string;
        lastTenantId: string | null;
    }, fromSubdomain: string | null, keep: boolean): Promise<{
        subdomain: string;
        exchangeToken: string;
    } | {
        pickerToken: string;
    }>;
    pickerOptions(pickerToken: string): Promise<{
        tenants: Record<string, unknown>[];
    }>;
    myWorkspaces(tenantUserId: string, tenantId: string): Promise<{
        workspaces: {
            tenantId: string;
            subdomain: string;
            tenantName: string;
            tenantLogoUrl: string | null;
            primaryColor: string;
            status: string;
            current: boolean;
        }[];
    }>;
    switchWorkspace(tenantUserId: string, tenantId: string, targetTenantId: string, keep: boolean, method: 'password' | 'google' | 'sso'): Promise<{
        url: string;
        exchangeToken: string;
        subdomain: string;
        tenantName: string;
    }>;
    private identityOfMember;
    workspacePicker(pickerToken: string, tenantId: string): Promise<{
        exchangeToken: string;
        subdomain: string;
    }>;
    private recordFailed;
    private record;
    private recordNoWorkspace;
    private createExchangeToken;
    private createPickerToken;
}
