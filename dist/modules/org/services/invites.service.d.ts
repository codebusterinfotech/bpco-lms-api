import { Request, Response } from 'express';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { AuditService } from '../../../common/services/audit.service';
import { TokenService } from '../../auth/services/token.service';
import { PasswordService } from '../../auth/services/password.service';
import { AuthService, AuthUser, TwoFactorRequired } from '../../auth/services/auth.service';
import { IdentityService } from '../../../database/identity/identity.service';
import { AcceptInviteDto } from '../dto/profile.dto';
export declare class InvitesService {
    private readonly tenantDb;
    private readonly tokens;
    private readonly passwords;
    private readonly audit;
    private readonly auth;
    private readonly identities;
    constructor(tenantDb: TenantDataSourceService, tokens: TokenService, passwords: PasswordService, audit: AuditService, auth: AuthService, identities: IdentityService);
    validate(token: string): Promise<{
        invite: {
            email: string;
            userName: string;
            expiresAt: string;
            invitedBy: {
                name: string;
            };
            rolesToAssign: string[];
            existingAccount: boolean;
        };
        tenant: {
            name: string;
            subdomain: string;
            primaryColor: string | null;
        };
    }>;
    accept(token: string, dto: AcceptInviteDto, req: Request, res: Response): Promise<{
        user: AuthUser;
        redirectTo: string;
    } | TwoFactorRequired>;
    private resolveToken;
}
