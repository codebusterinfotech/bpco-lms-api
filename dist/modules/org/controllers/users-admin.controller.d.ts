import { AccessTokenPayload } from '../../auth/auth.constants';
import { UsersAdminService } from '../services/users-admin.service';
import { CreateUserDto, SetUserPasswordDto, UpdateUserDto } from '../dto/users.dto';
import { ImportUsersDto } from '../dto/users-import.dto';
import { UsersImportService } from '../services/users-import.service';
import { BulkUserActionDto } from '../dto/bulk-action.dto';
export declare class UsersAdminController {
    private readonly svc;
    private readonly importer;
    constructor(svc: UsersAdminService, importer: UsersImportService);
    create(dto: CreateUserDto): Promise<import("../user-mapper").UserDto & {
        existingAccount: boolean;
        passwordSet: boolean;
    }>;
    importUsers(dto: ImportUsersDto): Promise<import("../services/users-import.service").ImportReport>;
    list(page?: string, pageSize?: string, sort?: string, q?: string, status?: string, role?: string, departmentId?: string, managerId?: string, enrolmentStatus?: string, enrolledInCourseId?: string, progressMin?: string, progressMax?: string, includeColumns?: string): Promise<{
        items: (import("../user-mapper").UserDto & {
            inviteExpired?: boolean;
        })[];
        page: number;
        pageSize: number;
        totalItems: number;
        totalPages: number;
    }>;
    bulkAction(body: BulkUserActionDto, u: AccessTokenPayload, key?: string): Promise<unknown>;
    get(id: string): Promise<import("../services/users-admin.service").UserDetailDto>;
    update(id: string, dto: UpdateUserDto): Promise<import("../user-mapper").UserDto>;
    resetPassword(id: string): Promise<{
        sentTo: string;
        expiresInMin: number;
    }>;
    setPassword(id: string, dto: SetUserPasswordDto): Promise<{
        passwordSet: true;
        mustChangePassword: boolean;
        activated: boolean;
    }>;
    disableTwoFactor(id: string): Promise<{
        disabled: true;
    }>;
    resend(id: string): Promise<{
        invitedAt: string;
        expiresAt: string;
        emailSent: boolean;
    }>;
    deactivate(id: string): Promise<import("../user-mapper").UserDto>;
    reactivate(id: string): Promise<import("../user-mapper").UserDto>;
}
