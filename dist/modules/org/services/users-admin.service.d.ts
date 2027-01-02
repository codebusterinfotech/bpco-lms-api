import { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';
import { EntityManager } from 'typeorm';
import { MailService } from '../../../common/services/mail.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { IdentityService } from '../../../database/identity/identity.service';
import { TwoFactorService } from '../../auth/services/two-factor.service';
import { UserDesignationsService } from './user-designations.service';
import { AuditService } from '../../../common/services/audit.service';
import { TokenService } from '../../auth/services/token.service';
import { PasswordService } from '../../auth/services/password.service';
import { CreateUserDto, Gender, UpdateUserDto, AssignableRole, SetUserPasswordDto } from '../dto/users.dto';
import { UserDto } from '../user-mapper';
import { AccessTokenPayload } from '../../auth/auth.constants';
import { AdminEnrolmentsService } from '../../enrolments/admin-enrolments.service';
import { PasswordResetService } from '../../auth/services/password-reset.service';
import { AudienceSyncService } from '../../enrolments/audience-sync.service';
export interface UserDetailDto extends UserDto {
    lastLoginAt: string | null;
    lastLoginCountry: string | null;
    invitedBy: {
        id: string;
        name: string;
    } | null;
    joiningDate: string | null;
    inviteExpired: boolean;
    inviteResentCount: number;
    twoFactor: {
        enabled: boolean;
        adminCanDisable: boolean;
    };
}
export declare class UsersAdminService {
    private readonly tenantDb;
    private readonly audit;
    private readonly tokens;
    private readonly passwords;
    private readonly enrolments;
    private readonly passwordReset;
    private readonly mail;
    private readonly identities;
    private readonly twoFactorService;
    private readonly limits;
    private readonly userDesignations;
    private readonly audience;
    private readonly logger;
    constructor(tenantDb: TenantDataSourceService, audit: AuditService, tokens: TokenService, passwords: PasswordService, enrolments: AdminEnrolmentsService, passwordReset: PasswordResetService, mail: MailService, identities: IdentityService, twoFactorService: TwoFactorService, limits: WorkspaceLimitsService, userDesignations: UserDesignationsService, audience: AudienceSyncService);
    bulkAction(body: {
        user_ids?: string[];
        action?: string;
        params?: Record<string, unknown>;
    }, actor: AccessTokenPayload, idempotencyKey: string): Promise<unknown>;
    create(dto: CreateUserDto): Promise<UserDto & {
        existingAccount: boolean;
        passwordSet: boolean;
    }>;
    insertMember(m: EntityManager, input: NewMemberInput, adminId: string, source: 'manual' | 'import'): Promise<AddedMember>;
    sendWelcome(added: AddedMember): Promise<boolean>;
    setPassword(id: string, dto: SetUserPasswordDto): Promise<{
        passwordSet: true;
        mustChangePassword: boolean;
        activated: boolean;
    }>;
    list(query: {
        page?: number;
        pageSize?: number;
        sort?: string;
        q?: string;
        status?: string;
        role?: string;
        departmentId?: string;
        managerId?: string;
        enrolmentStatus?: string;
        enrolledInCourseId?: string;
        progressMin?: number;
        progressMax?: number;
        includeColumns?: string[];
    }): Promise<{
        items: (UserDto & {
            inviteExpired?: boolean;
        })[];
        page: number;
        pageSize: number;
        totalItems: number;
        totalPages: number;
    }>;
    private userAggregates;
    getDetail(id: string): Promise<UserDetailDto>;
    update(id: string, dto: UpdateUserDto): Promise<UserDto>;
    triggerPasswordReset(id: string): Promise<{
        sentTo: string;
        expiresInMin: number;
    }>;
    disableTwoFactor(id: string): Promise<{
        disabled: true;
    }>;
    private twoFactorInfo;
    resendInvite(id: string): Promise<{
        invitedAt: string;
        expiresAt: string;
        emailSent: boolean;
    }>;
    deactivate(id: string): Promise<UserDto>;
    private deactivateIn;
    reactivate(id: string): Promise<UserDto>;
    private reactivateIn;
    private fetch;
    private insertRoles;
    private activeInviteExpiry;
    private issueInviteToken;
    private sendInvite;
    private userNameMap;
    private assertManagerRole;
    private assertEmailFree;
    private isLastAdmin;
    private assertNotLastAdmin;
    private otherActiveAdmins;
    private parseSort;
    private userNotFound;
}
export interface NewMemberInput {
    email: string;
    name: string;
    roles: AssignableRole[];
    departmentId: string | null;
    setAsDepartmentHead: boolean;
    designation: string | null;
    employeeId: string | null;
    mobile: string | null;
    gender: Gender | null;
    managerId: string | null;
    passwordHash: string | null;
    mustChangePassword: boolean;
}
export interface AddedMember {
    userId: string;
    email: string;
    rawToken: string | null;
    existingAccount: boolean;
    passwordSet: boolean;
}
