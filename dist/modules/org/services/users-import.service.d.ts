import { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';
import { AuditService } from '../../../common/services/audit.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { IdentityService } from '../../../database/identity/identity.service';
import { PasswordService } from '../../auth/services/password.service';
import { AssignableRole } from '../dto/users.dto';
import { ImportUsersDto } from '../dto/users-import.dto';
import { UsersAdminService } from './users-admin.service';
export type ImportRowResult = 'added_with_password' | 'invite_sent' | 'existing_login_invited' | 'skipped' | 'error';
export interface ImportRowReport {
    index: number;
    email: string;
    name: string;
    result: ImportRowResult;
    message?: string;
    roles?: AssignableRole[];
    department?: string | null;
    newDepartment?: boolean;
}
export interface ImportReport {
    dryRun: boolean;
    rows: ImportRowReport[];
    counts: Record<ImportRowResult, number>;
    newDepartments: Array<{
        name: string;
        rows: number;
    }>;
}
export declare class UsersImportService {
    private readonly tenantDb;
    private readonly users;
    private readonly identities;
    private readonly passwords;
    private readonly audit;
    private readonly limits;
    private readonly logger;
    constructor(tenantDb: TenantDataSourceService, users: UsersAdminService, identities: IdentityService, passwords: PasswordService, audit: AuditService, limits: WorkspaceLimitsService);
    import(dto: ImportUsersDto): Promise<ImportReport>;
    private checkRow;
    private preview;
    private outcome;
    private base;
    private error;
    private finish;
    private existingMembers;
    private departmentsByName;
    private createDepartment;
    private sendWelcomes;
}
