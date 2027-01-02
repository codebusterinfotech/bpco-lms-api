import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { AuditService } from '../../../common/services/audit.service';
import { PasswordService } from '../../auth/services/password.service';
import { IdentityService } from '../../../database/identity/identity.service';
import { SignInEventService } from '../../../common/services/sign-in-event.service';
import { UserDto } from '../user-mapper';
import { ChangePasswordDto, UpdateMeDto } from '../dto/profile.dto';
export declare class ProfileService {
    private readonly tenantDb;
    private readonly audit;
    private readonly passwords;
    private readonly identities;
    private readonly signInEvents;
    constructor(tenantDb: TenantDataSourceService, audit: AuditService, passwords: PasswordService, identities: IdentityService, signInEvents: SignInEventService);
    updateMe(dto: UpdateMeDto): Promise<UserDto>;
    changePassword(dto: ChangePasswordDto, currentJti: string): Promise<void>;
}
